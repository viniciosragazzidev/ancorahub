import { and, desc, eq, isNull, notInArray } from "drizzle-orm";
import { redirect } from "next/navigation";

import { liteStageLabel } from "@/app/(dashboard)/leads/lite-stage-labels";
import { canCreateRequests } from "@/features/erp/requests/access";
import { NewRequestFlow } from "@/features/erp/requests/ui/new-request-flow";
import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";

function phoneLabel(phone: string | null) {
  const digits = (phone ?? "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return null;
}

/** Nova Solicitação de comissão ou adiantamento (telas 01 a 03). */
export default async function NewRequestPage({ searchParams }: { searchParams: Promise<{ lead?: string }> }) {
  const context = await getRequiredTenantContext();
  if (!canCreateRequests(context)) redirect("/dashboard");
  const { lead } = await searchParams;
  const rows = await getDatabase()
    .select({ id: schema.leads.id, nome: schema.leads.nome, telefone: schema.leads.telefone, status: schema.leads.status })
    .from(schema.leads)
    .where(and(eq(schema.leads.tenantId, context.tenantId), eq(schema.leads.corretorId, context.userId), notInArray(schema.leads.status, ["lost", "new", "distributed"]), isNull(schema.leads.deletedAt)))
    .orderBy(desc(schema.leads.updatedAt))
    .limit(300);
  const leads = rows.map((row) => ({ id: row.id, name: row.nome, detail: [liteStageLabel(row.status), phoneLabel(row.telefone)].filter(Boolean).join(" · ") }));
  const initialLeadId = lead && leads.some((item) => item.id === lead) ? lead : null;
  return (
    <div className="arc-venancor">
      <NewRequestFlow leads={leads} initialLeadId={initialLeadId} />
    </div>
  );
}
