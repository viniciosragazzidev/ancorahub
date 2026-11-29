"use server";

import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { FEATURE_FLAGS } from "@/shared/feature-flags/catalog";
import { getFeatureFlag } from "@/features/system-settings/queries";
import { parseLogoPublicPath } from "@/features/tenant-branding/logo-file";
import { storeTenantLogo } from "@/features/tenant-branding/logo-storage";
import { getRequiredTenantContext, invalidateTenantContextCache } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";
import { R2StorageConfigurationError } from "@/shared/storage/r2-storage";

const ownBranchInput = z.string().uuid();

export async function changeOwnBranchAction(rawBranchId: unknown): Promise<{ success: true; branchName: string } | { success: false; error: string }> {
  try {
    const context = await getRequiredTenantContext();
    if (context.role !== "broker") {
      throw new Error("Somente corretores ativos podem mudar a própria unidade.");
    }
    if ((await getFeatureFlag(FEATURE_FLAGS.BROKER_SELF_UNIT_CHANGE)) !== "true") {
      throw new Error("A mudança de unidade pelo corretor está indisponível.");
    }
    const branchId = ownBranchInput.parse(rawBranchId);
    const db = getDatabase();
    const [target] = await db.select({ id: schema.branches.id, name: schema.branches.name })
      .from(schema.branches)
      .where(and(
        eq(schema.branches.id, branchId),
        eq(schema.branches.tenantId, context.tenantId),
        eq(schema.branches.status, "active"),
      )).limit(1);
    if (!target) throw new Error("Escolha uma unidade ativa desta corretora.");

    const [membership] = await db.select({ id: schema.tenantMemberships.id, branchId: schema.tenantMemberships.branchId, supervisorId: schema.tenantMemberships.supervisorId })
      .from(schema.tenantMemberships)
      .where(and(
        eq(schema.tenantMemberships.tenantId, context.tenantId),
        eq(schema.tenantMemberships.userId, context.userId),
        eq(schema.tenantMemberships.role, "broker"),
        eq(schema.tenantMemberships.status, "active"),
      )).limit(1);
    if (!membership) throw new Error("Seu vínculo ativo de corretor não foi encontrado.");
    if (membership.branchId === target.id) return { success: true, branchName: target.name };
    const fromBranchId = membership.branchId;
    if (!fromBranchId) throw new Error("Seu vínculo não tem uma unidade atual. Peça à gestão para corrigir seu cadastro.");

    const [currentBranch] = membership.branchId
      ? await db.select({ name: schema.branches.name }).from(schema.branches)
        .where(and(eq(schema.branches.id, membership.branchId), eq(schema.branches.tenantId, context.tenantId))).limit(1)
      : [];

    await db.transaction(async (tx) => {
      const [updated] = await tx.update(schema.tenantMemberships).set({
        branchId: target.id,
        supervisorId: null,
        updatedAt: new Date(),
      }).where(and(
        eq(schema.tenantMemberships.id, membership.id),
        eq(schema.tenantMemberships.tenantId, context.tenantId),
        eq(schema.tenantMemberships.userId, context.userId),
        eq(schema.tenantMemberships.branchId, fromBranchId),
        eq(schema.tenantMemberships.role, "broker"),
        eq(schema.tenantMemberships.status, "active"),
      )).returning({ id: schema.tenantMemberships.id });
      if (!updated) throw new Error("Sua unidade mudou em outra sessão. Atualize a página e tente novamente.");

      const [profile] = await tx.update(schema.brokerProfiles).set({ branchId: target.id, updatedAt: new Date() })
        .where(and(eq(schema.brokerProfiles.tenantId, context.tenantId), eq(schema.brokerProfiles.userId, context.userId)))
        .returning({ id: schema.brokerProfiles.id });
      if (!profile) throw new Error("O perfil do corretor não foi encontrado; a unidade não foi alterada.");

      if (membership.supervisorId) {
        await tx.insert(schema.auditLogs).values({
          id: randomUUID(), userId: context.userId, entidade: "supervisor_team", entidadeId: membership.supervisorId,
          acao: "corretor_saiu_da_equipe_ao_mudar_unidade",
          metadata: { brokerMembershipId: membership.id, fromBranchId, toBranchId: target.id },
        });
      }
      await tx.insert(schema.auditLogs).values({
        id: randomUUID(), userId: context.userId, entidade: "tenant_membership", entidadeId: membership.id,
        acao: "alterou_unidade_propria",
        metadata: { fromBranchId, fromBranchName: currentBranch?.name ?? null, toBranchId: target.id, toBranchName: target.name, result: "success" },
      });
    });

    invalidateTenantContextCache(context.userId);
    revalidatePath("/settings");
    return { success: true, branchName: target.name };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Não foi possível mudar sua unidade." };
  }
}

export async function updateTenantBrandingAction(
  _prev: { success: boolean; error?: string },
  formData: FormData,
): Promise<{ success: boolean; error?: string }> {
  try {
    const context = await getRequiredTenantContext();
    if (context.role !== "director") {
      return { success: false, error: "Apenas diretores podem alterar a identidade visual." };
    }

    const brandColor = String(formData.get("brandColor") ?? "").trim() || null;
    let logoUrl = String(formData.get("logoUrl") ?? "").trim() || null;
    // The logo already stored for this company comes back as it is when only the color changes.
    const storedLogo = parseLogoPublicPath(logoUrl);

    if (brandColor && !/^#[0-9a-fA-F]{6}$/.test(brandColor)) {
      return { success: false, error: "Cor inválida. Use o formato #RRGGBB." };
    }

    if (storedLogo && storedLogo.tenantId !== context.tenantId) {
      return { success: false, error: "Logo inválido. Use PNG, JPG, WebP ou uma URL HTTPS." };
    }
    if (logoUrl && !storedLogo && (!/^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(logoUrl) && !/^https:\/\//.test(logoUrl))) {
      return { success: false, error: "Logo inválido. Use PNG, JPG, WebP ou uma URL HTTPS." };
    }
    if (logoUrl?.startsWith("data:") && logoUrl.length > 700_000) {
      return { success: false, error: "O logo deve ter no máximo 512 KB." };
    }

    // A logo vai para o R2 e `tenants.logo_url` guarda só o endereço (o layout lê essa linha em toda recarga).
    if (logoUrl?.startsWith("data:")) {
      try {
        logoUrl = await storeTenantLogo(context.tenantId, logoUrl);
      } catch (error) {
        // Sem R2 configurado (ambiente local), mantém o comportamento anterior em vez de bloquear a troca de logo.
        if (!(error instanceof R2StorageConfigurationError)) {
          console.error("[settings] falha ao salvar a logo no R2", error);
          return { success: false, error: "Não foi possível salvar a logo agora. Tente de novo em instantes." };
        }
      }
    }

    const db = getDatabase();
    await db.transaction(async (tx) => {
      await tx.update(schema.tenants)
        .set({ brandColor, logoUrl, updatedAt: new Date() })
        .where(eq(schema.tenants.id, context.tenantId));
      await tx.insert(schema.auditLogs).values({
        id: randomUUID(), userId: context.userId, entidade: "tenant", entidadeId: context.tenantId, acao: "atualizou_identidade_visual",
      });
    });

    return { success: true };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Erro ao salvar identidade visual.";
    return { success: false, error: message };
  }
}
