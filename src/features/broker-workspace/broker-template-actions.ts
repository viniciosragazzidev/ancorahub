"use server";

import { randomUUID } from "node:crypto";
import { and, eq, inArray, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";
import {
  enqueueMetaTextMessage,
  processMetaOutboundBatch,
} from "@/features/communication-channels/outbound-service";
import { META_CLOUD_PROVIDER } from "@/features/communication-channels/types";
import { inContextUnit } from "@/shared/auth/unit-scope";

const sendBrokerTemplateSchema = z.object({
  brokerProfileIds: z.array(z.string().min(1)).min(1, "Selecione ao menos um corretor."),
  templateType: z.enum(["meta", "free", "custom"]),
  templateId: z.string().optional(),
  templateName: z.string().optional(),
  content: z.string().min(1, "O conteúdo da mensagem não pode estar vazio.").max(4096),
});

export type SendBrokerTemplateInput = z.infer<typeof sendBrokerTemplateSchema>;

export async function sendBrokerTemplateAction(input: SendBrokerTemplateInput) {
  try {
    const context = await getRequiredTenantContext();
    if (context.role !== "director" && context.role !== "manager") {
      return { success: false, error: "Permissão negada. Apenas diretores e gestores podem disparar templates para a equipe." };
    }

    const parsed = sendBrokerTemplateSchema.parse(input);
    const db = getDatabase();

    // 1. Buscar os corretores no banco
    const brokers = await db
      .select({
        id: schema.brokerProfiles.id,
        userId: schema.brokerProfiles.userId,
        name: schema.brokerProfiles.professionalName,
        phone: schema.brokerProfiles.phone,
      })
      .from(schema.brokerProfiles)
      .leftJoin(schema.user, eq(schema.brokerProfiles.userId, schema.user.id))
      .leftJoin(
        schema.tenantMemberships,
        and(
          eq(schema.tenantMemberships.userId, schema.user.id),
          eq(schema.tenantMemberships.tenantId, context.tenantId),
        ),
      )
      .where(
        and(
          eq(schema.brokerProfiles.tenantId, context.tenantId),
          inArray(schema.brokerProfiles.id, parsed.brokerProfileIds),
          or(
            inArray(schema.brokerProfiles.lifecycleStatus, ["DRAFT", "INVITED", "INVITATION_EXPIRED", "ONBOARDING"]),
            and(
              eq(schema.tenantMemberships.role, "broker"),
              eq(schema.tenantMemberships.status, "active"),
              eq(schema.user.active, true),
              eq(schema.user.status, "active"),
            ),
          ),
          context.role === "manager" ? inContextUnit(schema.brokerProfiles.branchId, context) : undefined,
        )
      );

    if (!brokers.length) {
      return { success: false, error: "Nenhum corretor válido foi encontrado para envio." };
    }

    // 2. Buscar canal ativo corporativo Meta (opcional, caso WAHA direto esteja ativo)
    const [channel] = await db
      .select({ id: schema.communicationChannels.id })
      .from(schema.communicationChannels)
      .where(
        and(
          eq(schema.communicationChannels.tenantId, context.tenantId),
          eq(schema.communicationChannels.provider, META_CLOUD_PROVIDER),
          eq(schema.communicationChannels.status, "active")
        )
      )
      .limit(1);

    let sentCount = 0;
    let failCount = 0;

    for (const broker of brokers) {
      if (!broker.phone) {
        failCount++;
        continue;
      }

      // Substituição de variáveis no texto
      const formattedBody = parsed.content
        .replace(/\{\{\s*nome\s*\}\}/gi, broker.name || "Corretor")
        .replace(/\{\{\s*empresa\s*\}\}/gi, "Âncora Corretora")
        .replace(/\{\{\s*telefone\s*\}\}/gi, broker.phone);

      const idempotencyKey = `broker-template:${broker.id}:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`;

      try {
        await enqueueMetaTextMessage({
          tenantId: context.tenantId,
          channelId: channel?.id,
          recipientType: "user",
          recipientId: broker.userId ?? broker.id,
          destinationPhone: broker.phone,
          body: formattedBody,
          requestedBy: context.userId,
          idempotencyKey,
        });
        sentCount++;
      } catch (err) {
        console.error("[sendBrokerTemplateAction] erro ao enfileirar para corretor", broker.id, err);
        failCount++;
      }
    }

    // Processar batch imediatamente
    await processMetaOutboundBatch(10, context.tenantId);

    await db.insert(schema.auditLogs).values({
      id: randomUUID(),
      userId: context.userId,
      entidade: "official_broker_conversations",
      entidadeId: context.tenantId,
      acao: `disparo_template_corretores:${parsed.templateType}:${sentCount}_enviados`,
    });

    try {
      revalidatePath("/conversas");
    } catch {}

    return {
      success: true,
      sentCount,
      failCount,
      message: `${sentCount} mensagem(ns) enviada(s) com sucesso para a equipe.${failCount > 0 ? ` (${failCount} falhou por telefone inválido)` : ""}`,
    };
  } catch (error) {
    console.error("[sendBrokerTemplateAction] error:", error);
    return {
      success: false,
      error: "A mensagem não foi enviada. Toque de novo em alguns segundos.",
    };
  }
}

export async function sendBrokerDirectMessageAction(input: { brokerProfileId: string; body: string }) {
  try {
    const context = await getRequiredTenantContext();
    if (context.role !== "director" && context.role !== "manager") {
      return { success: false, error: "Permissão negada." };
    }

    const body = input.body.trim();
    if (!body) return { success: false, error: "Mensagem vazia." };

    const db = getDatabase();
    const [broker] = await db
      .select({
        id: schema.brokerProfiles.id,
        userId: schema.brokerProfiles.userId,
        name: schema.brokerProfiles.professionalName,
        phone: schema.brokerProfiles.phone,
      })
      .from(schema.brokerProfiles)
      .leftJoin(schema.user, eq(schema.brokerProfiles.userId, schema.user.id))
      .leftJoin(
        schema.tenantMemberships,
        and(
          eq(schema.tenantMemberships.userId, schema.user.id),
          eq(schema.tenantMemberships.tenantId, context.tenantId),
        ),
      )
      .where(
        and(
          eq(schema.brokerProfiles.tenantId, context.tenantId),
          eq(schema.brokerProfiles.id, input.brokerProfileId),
          or(
            inArray(schema.brokerProfiles.lifecycleStatus, ["DRAFT", "INVITED", "INVITATION_EXPIRED", "ONBOARDING"]),
            and(
              eq(schema.tenantMemberships.role, "broker"),
              eq(schema.tenantMemberships.status, "active"),
              eq(schema.user.active, true),
              eq(schema.user.status, "active"),
            ),
          ),
          context.role === "manager" ? inContextUnit(schema.brokerProfiles.branchId, context) : undefined,
        )
      )
      .limit(1);

    if (!broker?.phone) {
      return { success: false, error: "Corretor não possui número de telefone válido cadastrado." };
    }

    const [channel] = await db
      .select({ id: schema.communicationChannels.id })
      .from(schema.communicationChannels)
      .where(
        and(
          eq(schema.communicationChannels.tenantId, context.tenantId),
          eq(schema.communicationChannels.provider, META_CLOUD_PROVIDER),
          eq(schema.communicationChannels.status, "active")
        )
      )
      .limit(1);

    const idempotencyKey = `broker-direct:${broker.id}:${Date.now()}`;

    const queued = await enqueueMetaTextMessage({
      tenantId: context.tenantId,
      channelId: channel?.id,
      recipientType: "user",
      recipientId: broker.userId ?? broker.id,
      destinationPhone: broker.phone,
      body,
      requestedBy: context.userId,
      idempotencyKey,
    });

    // Process precisely the message that was just created; older outbox records
    // must not delay a director's conversation with a broker.
    await processMetaOutboundBatch(1, context.tenantId, queued.id);
    const [delivery] = await db
      .select({
        status: schema.whatsappOutboundMessages.status,
        providerErrorMessage: schema.whatsappOutboundMessages.providerErrorMessage,
      })
      .from(schema.whatsappOutboundMessages)
      .where(and(
        eq(schema.whatsappOutboundMessages.id, queued.id),
        eq(schema.whatsappOutboundMessages.tenantId, context.tenantId),
      ))
      .limit(1);
    if (!delivery || !["sent", "delivered", "read"].includes(delivery.status)) {
      revalidatePath("/conversas");
      return {
        success: false,
        error: delivery?.providerErrorMessage ?? "A mensagem ficou pendente de envio.",
      };
    }

    await db.insert(schema.auditLogs).values({
      id: randomUUID(),
      userId: context.userId,
      entidade: "official_broker_conversations",
      entidadeId: broker.id,
      acao: "mensagem_direta_corretor_enviada",
    });

    try {
      revalidatePath("/conversas");
    } catch {}

    return { success: true };
  } catch (error) {
    console.error("[sendBrokerDirectMessageAction] error:", error);
    return {
      success: false,
      error: "A mensagem não foi enviada. Toque de novo em alguns segundos.",
    };
  }
}
