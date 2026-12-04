"use server";
/**
 * Ações de Taxas e impostos (03/12/2026): ler (quem vê o Financeiro), salvar, ligar/desligar e apagar (diretor e
 * Gerente Financeiro). Guardadas como as regras de adiantamento: uma lista por empresa nas configurações.
 */
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getDatabase } from "@/shared/db";

import { auditActor, auditErp, requireErpAccess } from "../access";
import { ErpError } from "../contracts";
import { companyFeeInputSchema, upsertCompanyFee, type CompanyFee } from "./company-fees";
import { getCompanyFees, saveCompanyFees } from "./company-fees-server";
import { getRuleCatalog } from "./advance-rules-server";

type Fail = { ok: false; message: string };
function fail(error: unknown, fallback: string): Fail {
  if (error instanceof ErpError) return { ok: false, message: error.message };
  if (error instanceof z.ZodError) return { ok: false, message: error.issues[0]?.message ?? "Confira os campos da taxa." };
  console.error("erp.fees.failed", { errorType: error instanceof Error ? error.name : "unknown" });
  return { ok: false, message: fallback };
}

export type CompanyFeesData = { fees: CompanyFee[]; carriers: Array<{ id: string; name: string }>; canEdit: boolean };

/** Diretor (fora do "ver como" e do Plantão) e Gerente Financeiro, que tem perfil de diretor, editam. */
function canEditFees(context: { role: string; jobTitle?: string | null; viewAs?: unknown }) {
  return context.role === "director" && context.jobTitle !== "plantao" && !context.viewAs;
}

export async function loadCompanyFeesAction(): Promise<{ ok: true; data: CompanyFeesData } | Fail> {
  try {
    const auth = await requireErpAccess("finance", "erp_view_finance");
    const [fees, catalog] = await Promise.all([getCompanyFees(auth.context.tenantId), getRuleCatalog(auth.context).catch(() => [])]);
    return { ok: true, data: { fees, carriers: catalog.map((item) => ({ id: item.id, name: item.name })), canEdit: canEditFees(auth.context) } };
  } catch (error) {
    return fail(error, "Não deu para carregar as taxas agora.");
  }
}

async function requireFeeEditor() {
  const auth = await requireErpAccess("finance", "erp_view_finance");
  if (!canEditFees(auth.context)) throw new ErpError("Só o diretor e o Gerente Financeiro mudam as taxas.");
  return auth;
}

function done(fees: CompanyFee[], message: string) {
  revalidatePath("/financeiro/adiantamentos");
  revalidatePath("/financeiro/solicitacoes");
  return { ok: true as const, fees, message };
}

export async function saveCompanyFeeAction(raw: unknown): Promise<{ ok: true; fees: CompanyFee[]; message: string } | Fail> {
  try {
    const auth = await requireFeeEditor();
    const input = companyFeeInputSchema.parse(raw);
    const tenantId = auth.context.tenantId;
    let carrierName: string | null = null;
    if (input.carrierId) {
      const carrier = (await getRuleCatalog(auth.context)).find((item) => item.id === input.carrierId);
      if (!carrier) throw new ErpError("Operadora não encontrada nesta empresa.");
      carrierName = carrier.name;
    }
    const fee: CompanyFee = { id: input.id ?? randomUUID(), name: input.name, kind: input.kind, value: input.value, base: input.base, carrierId: input.carrierId, carrierName, active: input.active, updatedAt: new Date().toISOString(), updatedBy: auth.context.userId };
    const fees = upsertCompanyFee(await getCompanyFees(tenantId), fee);
    await saveCompanyFees(tenantId, fees);
    await auditErp(getDatabase(), { tenantId, actorId: auditActor(auth.context), action: "erp.fees.saved", entityType: "erp_company_fee", entityId: fee.id, metadata: { name: fee.name, kind: fee.kind, value: fee.value, base: fee.base, carrierId: fee.carrierId, active: fee.active } });
    return done(fees, fee.active ? "Taxa salva. Já entra no cálculo do que fica com a empresa." : "Taxa salva, desligada.");
  } catch (error) {
    return fail(error, "Não deu para salvar a taxa agora.");
  }
}

export async function deleteCompanyFeeAction(feeId: string): Promise<{ ok: true; fees: CompanyFee[]; message: string } | Fail> {
  try {
    const auth = await requireFeeEditor();
    const id = z.string().min(1).parse(feeId);
    const tenantId = auth.context.tenantId;
    const current = await getCompanyFees(tenantId);
    const fees = current.filter((fee) => fee.id !== id);
    if (fees.length === current.length) return done(fees, "Esta taxa já não existia.");
    await saveCompanyFees(tenantId, fees);
    await auditErp(getDatabase(), { tenantId, actorId: auditActor(auth.context), action: "erp.fees.deleted", entityType: "erp_company_fee", entityId: id });
    return done(fees, "Taxa apagada.");
  } catch (error) {
    return fail(error, "Não deu para apagar a taxa agora.");
  }
}
