import "server-only";

import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";

import { getDatabase, schema } from "@/shared/db";
import { brokerBranchNames } from "@/features/branches/broker-branch-names";

import { auditErp, erpScopeSql, requireErpAccess } from "./access";
import { ErpError } from "./contracts";
import {
  decodeProductionFile,
  isCompetence,
  matchProductionBroker,
  matchProductionByCode,
  parseProductionRows,
  previousCompetence,
  ProductionImportError,
  type ProductionMatchKind,
} from "./production-import";

/**
 * Financeiro › Produção (02/12/2026): produção mensal por corretor vinda da planilha (código, nome, supervisor,
 * mensalidade, taxas, contratos e vidas), sem lead. Ver: `erp_view_finance` no escopo do perfil (empresa, unidade
 * ou a própria produção). Importar e vincular: `erp_import_data` + `erp_prepare_finance` com escopo da empresa.
 */

const supervisorUser = alias(schema.user, "production_supervisor_user");

const MAX_FILE_BYTES = 2 * 1024 * 1024;

function postgresCode(error: unknown): string | null {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth += 1) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string") return code;
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

/** Tabela ainda não criada: a migração 0251 não rodou. */
export function isProductionSchemaMissing(error: unknown) {
  const code = postgresCode(error);
  if (code !== "42P01" && code !== "42703") return false;
  // Só as tabelas desta tela: outra tabela ou coluna faltando é outro problema e não deve virar "rode a migração".
  return /broker_production_|broker_external_codes/.test(postgresMessage(error));
}

function postgresMessage(error: unknown): string {
  let current: unknown = error;
  const parts: string[] = [];
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth += 1) {
    const message = (current as { message?: unknown }).message;
    if (typeof message === "string") parts.push(message);
    current = (current as { cause?: unknown }).cause;
  }
  return parts.join(" ");
}

/** Leitura complementar (supervisor do cadastro, plantões): se falhar, a tela segue sem ela e o erro real vai para o log. */
async function optional<T>(label: string, fallback: T, work: () => Promise<T>, failures?: string[]): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const code = postgresCode(error);
    console.warn("[erp.production] leitura opcional falhou", { label, code, message: postgresMessage(error).slice(0, 240) });
    failures?.push(`${label}: ${code ?? (error instanceof Error ? error.name : "erro")} ${postgresMessage(error).slice(0, 160)}`.trim());
    return fallback;
  }
}

const MISSING_MESSAGE = "A importação de produção ainda não está instalada. Rode a migração 0251 (npm run db:migrate) e tente de novo.";

async function importAuth() {
  await requireErpAccess("imports", "erp_import_data");
  const auth = await requireErpAccess("finance", "erp_prepare_finance");
  if (auth.scope.mode !== "tenant") throw new ErpError("Importar a produção exige acesso financeiro da empresa toda.");
  return auth;
}

async function canImport() {
  return importAuth().then(() => true, () => false);
}

/** Corretores, supervisores e gestores da empresa (ativos primeiro), para casar e vincular as linhas. */
async function tenantPeople(tenantId: string) {
  const rows = await getDatabase()
    .select({ id: schema.user.id, name: schema.user.name, role: schema.tenantMemberships.role, status: schema.tenantMemberships.status, code: schema.brokerProfiles.internalCode })
    .from(schema.tenantMemberships)
    .innerJoin(schema.user, eq(schema.user.id, schema.tenantMemberships.userId))
    // Código do corretor cadastrado no perfil (a "área de código"); sem ele, vale o número escrito no nome.
    .leftJoin(schema.brokerProfiles, and(eq(schema.brokerProfiles.userId, schema.tenantMemberships.userId), eq(schema.brokerProfiles.tenantId, schema.tenantMemberships.tenantId)))
    .where(and(eq(schema.tenantMemberships.tenantId, tenantId), inArray(schema.tenantMemberships.role, ["broker", "supervisor", "manager"])))
    .orderBy(asc(schema.user.name));
  return rows.filter((row) => row.name?.trim()).map((row) => ({ id: row.id, name: row.name!.trim(), active: row.status === "active", role: row.role, code: row.code?.trim() || null }));
}

async function savedCodes(tenantId: string) {
  const rows = await getDatabase().select({ code: schema.brokerExternalCodes.code, brokerId: schema.brokerExternalCodes.brokerId })
    .from(schema.brokerExternalCodes).where(eq(schema.brokerExternalCodes.tenantId, tenantId));
  return new Map(rows.map((row) => [row.code, row.brokerId]));
}

export type ProductionEntryView = {
  id: string;
  code: string;
  fileName: string;
  supervisorCode: string | null;
  supervisorName: string | null;
  /** Supervisor do cadastro do corretor (vale quando a planilha vem sem supervisor). */
  systemSupervisorId: string | null;
  systemSupervisorName: string | null;
  brokerId: string | null;
  brokerName: string | null;
  monthlyCents: number;
  taxesCents: number;
  contracts: number;
  lives: number;
};

export type ProductionDutyRow = { brokerId: string; brokerName: string; /** Unidade do cadastro do corretor. */ branchName?: string | null; worked: number; scheduled: number; absent: number; leadsReceived: number };

/** Primeiro dia do mês e do mês seguinte ("2026-11" → "2026-11-01", "2026-12-01"). */
function monthBounds(competence: string) {
  const [year, month] = competence.split("-").map(Number);
  const next = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
  return { from: `${competence}-01`, to: `${next}-01` };
}

/**
 * Plantões de cada corretor no mês (02/12/2026): feitos = presença confirmada (um por turno), escalados = vagas na
 * escala do mês (plantão e dia distintos, só as ativas), faltas = presença marcada como falta. No escopo do perfil.
 */
async function dutyByBroker(auth: Awaited<ReturnType<typeof requireErpAccess>>, competence: string): Promise<ProductionDutyRow[]> {
  const db = getDatabase();
  const tenantId = auth.context.tenantId;
  const { from, to } = monthBounds(competence);
  const assignments = schema.dutyRosterAssignments;
  const presence = schema.dutyPresenceConfirmations;
  const [scheduled, worked] = await Promise.all([
    db.select({ brokerId: assignments.brokerId, total: sql<number>`count(distinct (${assignments.scheduleId}, ${assignments.dutyDate}))::int` })
      .from(assignments)
      .where(and(eq(assignments.tenantId, tenantId), eq(assignments.status, "active"), sql`${assignments.dutyDate} >= ${from}::date and ${assignments.dutyDate} < ${to}::date`,
        erpScopeSql(auth.scope, assignments.branchId, assignments.brokerId)))
      .groupBy(assignments.brokerId),
    db.select({
      brokerId: presence.brokerId,
      worked: sql<number>`count(*) filter (where ${presence.status} = ${"confirmed"})::int`,
      absent: sql<number>`count(*) filter (where ${presence.status} = ${"absent"})::int`,
    })
      .from(presence)
      .innerJoin(assignments, and(eq(assignments.id, presence.assignmentId), eq(assignments.tenantId, presence.tenantId)))
      .where(and(eq(presence.tenantId, tenantId), sql`${presence.dutyDate} >= ${from}::date and ${presence.dutyDate} < ${to}::date`,
        erpScopeSql(auth.scope, assignments.branchId, presence.brokerId)))
      .groupBy(presence.brokerId),
  ]);
  const ids = [...new Set([...scheduled, ...worked].map((row) => row.brokerId))];
  if (!ids.length) return [];
  // Leads recebidos no plantão: ofertas aceitas que vieram de um plantão (lead_offers.duty_schedule_id), no mês em São Paulo.
  const offers = schema.leadOffers;
  const received = await db.select({ brokerId: offers.brokerId, total: sql<number>`count(distinct ${offers.leadId})::int` })
    .from(offers)
    .innerJoin(schema.leads, and(eq(schema.leads.id, offers.leadId), eq(schema.leads.tenantId, offers.tenantId)))
    .where(and(
      eq(offers.tenantId, tenantId),
      isNotNull(offers.dutyScheduleId),
      isNotNull(offers.acceptedAt),
      sql`${offers.acceptedAt} >= (${from}::timestamp at time zone ${"America/Sao_Paulo"}) and ${offers.acceptedAt} < (${to}::timestamp at time zone ${"America/Sao_Paulo"})`,
      inArray(offers.brokerId, ids),
      erpScopeSql(auth.scope, schema.leads.branchId, offers.brokerId),
    ))
    .groupBy(offers.brokerId);
  const branchNames = await brokerBranchNames(tenantId, ids);
  const names = new Map((await db.select({ id: schema.user.id, name: schema.user.name }).from(schema.user).where(inArray(schema.user.id, ids))).map((row) => [row.id, row.name?.trim() || "Corretor"]));
  const rows = new Map<string, ProductionDutyRow>(ids.map((id) => [id, { brokerId: id, brokerName: names.get(id) ?? "Corretor", branchName: branchNames.get(id) ?? null, worked: 0, scheduled: 0, absent: 0, leadsReceived: 0 }]));
  for (const row of scheduled) rows.get(row.brokerId)!.scheduled = Number(row.total);
  for (const row of worked) { const item = rows.get(row.brokerId)!; item.worked = Number(row.worked); item.absent = Number(row.absent); }
  for (const row of received) { const item = rows.get(row.brokerId); if (item) item.leadsReceived = Number(row.total); }
  return [...rows.values()];
}

/** Supervisor do cadastro de cada corretor (tenant_memberships.supervisor_id). */
async function systemSupervisors(tenantId: string, brokerIds: string[]) {
  const result = new Map<string, { id: string; name: string | null }>();
  if (!brokerIds.length) return result;
  const rows = await getDatabase()
    .select({ brokerId: schema.tenantMemberships.userId, supervisorId: schema.tenantMemberships.supervisorId, supervisorName: supervisorUser.name })
    .from(schema.tenantMemberships)
    .leftJoin(supervisorUser, eq(supervisorUser.id, schema.tenantMemberships.supervisorId))
    .where(and(eq(schema.tenantMemberships.tenantId, tenantId), inArray(schema.tenantMemberships.userId, brokerIds)));
  for (const row of rows) if (row.supervisorId) result.set(row.brokerId, { id: row.supervisorId, name: row.supervisorName ?? null });
  return result;
}

export type ProductionData =
  | { ready: false; message: string }
  | {
    ready: true;
    competence: string;
    competences: string[];
    entries: ProductionEntryView[];
    lastImport: { fileName: string; createdAt: string; createdByName: string | null; rowCount: number } | null;
    canImport: boolean;
    people: Array<{ id: string; name: string; active: boolean }>;
    /** Linhas sem vínculo que o código resolve sozinho (só para quem importa). */
    linkableByCode: number;
    /** Plantões do mês por corretor: presenças confirmadas, escalas e faltas. */
    duty: ProductionDutyRow[];
    /** Motivo quando os plantões não puderam ser lidos (a visão diz isso em vez de "ninguém pegou plantão"). */
    dutyError: string | null;
  };

export async function getProductionData(raw: { competence?: string } = {}): Promise<ProductionData> {
  const auth = await requireErpAccess("finance", "erp_view_finance");
  const tenantId = auth.context.tenantId;
  const db = getDatabase();
  try {
    const competenceRows = await db.selectDistinct({ competence: schema.brokerProductionImports.competence })
      .from(schema.brokerProductionImports)
      .where(and(eq(schema.brokerProductionImports.tenantId, tenantId), eq(schema.brokerProductionImports.status, "active")))
      .orderBy(desc(schema.brokerProductionImports.competence));
    const competences = competenceRows.map((row) => row.competence);
    const competence = isCompetence(raw.competence) ? raw.competence : competences[0] ?? previousCompetence();
    const [entries, imports, importer] = await Promise.all([
      db.select({
        id: schema.brokerProductionEntries.id,
        code: schema.brokerProductionEntries.externalCode,
        fileName: schema.brokerProductionEntries.externalName,
        supervisorCode: schema.brokerProductionEntries.supervisorCode,
        supervisorName: schema.brokerProductionEntries.supervisorName,
        brokerId: schema.brokerProductionEntries.brokerId,
        brokerName: schema.user.name,
        monthlyCents: schema.brokerProductionEntries.monthlyCents,
        taxesCents: schema.brokerProductionEntries.taxesCents,
        contracts: schema.brokerProductionEntries.contracts,
        lives: schema.brokerProductionEntries.lives,
      })
        .from(schema.brokerProductionEntries)
        .leftJoin(schema.user, eq(schema.user.id, schema.brokerProductionEntries.brokerId))
        .leftJoin(schema.tenantMemberships, and(eq(schema.tenantMemberships.userId, schema.brokerProductionEntries.brokerId), eq(schema.tenantMemberships.tenantId, tenantId)))
        .where(and(
          eq(schema.brokerProductionEntries.tenantId, tenantId),
          eq(schema.brokerProductionEntries.competence, competence),
          erpScopeSql(auth.scope, schema.tenantMemberships.branchId, schema.brokerProductionEntries.brokerId),
        ))
        .orderBy(desc(schema.brokerProductionEntries.monthlyCents)),
      db.select({ fileName: schema.brokerProductionImports.fileName, createdAt: schema.brokerProductionImports.createdAt, createdByName: schema.user.name, rowCount: schema.brokerProductionImports.rowCount })
        .from(schema.brokerProductionImports)
        .leftJoin(schema.user, eq(schema.user.id, schema.brokerProductionImports.createdBy))
        .where(and(eq(schema.brokerProductionImports.tenantId, tenantId), eq(schema.brokerProductionImports.competence, competence), eq(schema.brokerProductionImports.status, "active")))
        .orderBy(desc(schema.brokerProductionImports.createdAt)).limit(1),
      canImport(),
    ]);
    const brokerIds = [...new Set(entries.map((row) => row.brokerId).filter((id): id is string => Boolean(id)))];
    const failures: string[] = [];
    const [duty, supervisors] = await Promise.all([
      optional("plantoes", [] as ProductionDutyRow[], () => dutyByBroker(auth, competence), failures),
      optional("supervisor_do_cadastro", new Map<string, { id: string; name: string | null }>(), () => systemSupervisors(tenantId, brokerIds), failures),
    ]);
    const fullPeople = importer ? await tenantPeople(tenantId) : [];
    const people = fullPeople.map(({ id, name, active }) => ({ id, name, active }));
    // Linhas sem vínculo que o código já resolve (código salvo, do perfil ou escrito no nome): o botão "Vincular pelo código".
    const unlinked = entries.filter((row) => !row.brokerId);
    const codes = importer && unlinked.length ? await savedCodes(tenantId) : new Map<string, string>();
    const linkableByCode = importer ? unlinked.filter((row) => matchProductionByCode(row.code, fullPeople, codes)).length : 0;
    const last = imports[0];
    return {
      ready: true,
      competence,
      competences,
      entries: entries.map((row) => ({ ...row, brokerName: row.brokerName ?? null, systemSupervisorId: row.brokerId ? supervisors.get(row.brokerId)?.id ?? null : null, systemSupervisorName: row.brokerId ? supervisors.get(row.brokerId)?.name?.trim() || null : null, monthlyCents: Number(row.monthlyCents), taxesCents: Number(row.taxesCents) })),
      lastImport: last ? { fileName: last.fileName, createdAt: last.createdAt.toISOString(), createdByName: last.createdByName ?? null, rowCount: last.rowCount } : null,
      canImport: importer,
      people,
      linkableByCode,
      duty,
      dutyError: failures.find((failure) => failure.startsWith("plantoes")) ?? null,
    };
  } catch (error) {
    if (isProductionSchemaMissing(error)) return { ready: false, message: MISSING_MESSAGE };
    console.error("[erp.production] leitura da tela falhou", { code: postgresCode(error), message: postgresMessage(error).slice(0, 240) });
    throw error;
  }
}

async function readFile(file: unknown) {
  if (!(file instanceof File) || file.size === 0) throw new ErpError("Escolha o arquivo CSV da produção.");
  if (file.size > MAX_FILE_BYTES) throw new ErpError("O arquivo passa de 2 MB. Confira se é a planilha de produção.");
  if (!/\.(csv|txt)$/i.test(file.name)) throw new ErpError("Envie o arquivo em CSV. No Excel ou no Google Planilhas: Arquivo › Fazer download › CSV.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    return { rows: parseProductionRows(decodeProductionFile(bytes)), sha256: createHash("sha256").update(bytes).digest("hex"), fileName: file.name.replace(/[\r\n\\/]/g, "_").slice(0, 180) };
  } catch (error) {
    if (error instanceof ProductionImportError) throw new ErpError(error.message);
    throw error;
  }
}

export type ProductionPreviewRow = {
  line: number; code: string; name: string; supervisorName: string | null;
  monthlyCents: number; taxesCents: number; contracts: number; lives: number;
  brokerId: string | null; matchKind: ProductionMatchKind;
};

export async function previewProductionImport(file: unknown, rawCompetence: unknown) {
  const auth = await importAuth();
  if (!isCompetence(rawCompetence)) throw new ErpError("Escolha o mês da produção.");
  const { rows, fileName } = await readFile(file);
  const tenantId = auth.context.tenantId;
  try {
    const [people, codes, existing] = await Promise.all([
      tenantPeople(tenantId),
      savedCodes(tenantId),
      getDatabase().select({ rowCount: schema.brokerProductionImports.rowCount, fileName: schema.brokerProductionImports.fileName, createdAt: schema.brokerProductionImports.createdAt })
        .from(schema.brokerProductionImports)
        .where(and(eq(schema.brokerProductionImports.tenantId, tenantId), eq(schema.brokerProductionImports.competence, rawCompetence), eq(schema.brokerProductionImports.status, "active")))
        .orderBy(desc(schema.brokerProductionImports.createdAt)).limit(1),
    ]);
    const previewRows: ProductionPreviewRow[] = rows.map((row) => {
      const match = matchProductionBroker(row, people, codes);
      return { line: row.line, code: row.code, name: row.name, supervisorName: row.supervisorName, monthlyCents: row.monthlyCents, taxesCents: row.taxesCents, contracts: row.contracts, lives: row.lives, brokerId: match.brokerId, matchKind: match.kind };
    });
    return {
      competence: rawCompetence,
      fileName,
      rows: previewRows,
      people: people.map(({ id, name, active }) => ({ id, name, active })),
      replaces: existing[0] ? { fileName: existing[0].fileName, rowCount: existing[0].rowCount, createdAt: existing[0].createdAt.toISOString() } : null,
    };
  } catch (error) {
    if (isProductionSchemaMissing(error)) throw new ErpError(MISSING_MESSAGE);
    throw error;
  }
}

const linksSchema = z.record(z.string().max(80), z.string().max(80).nullable());

/**
 * Grava a produção do mês: lê o arquivo de novo (o navegador só manda as escolhas de vínculo), substitui as linhas
 * do mês, guarda os códigos vinculados para o próximo mês e registra no histórico do ERP.
 */
export async function applyProductionImport(file: unknown, rawCompetence: unknown, rawLinks: unknown) {
  const auth = await importAuth();
  if (!isCompetence(rawCompetence)) throw new ErpError("Escolha o mês da produção.");
  const links = linksSchema.parse(rawLinks ?? {});
  const { rows, sha256, fileName } = await readFile(file);
  const tenantId = auth.context.tenantId;
  const userId = auth.context.userId;
  try {
    const people = new Set((await tenantPeople(tenantId)).map((person) => person.id));
    for (const brokerId of Object.values(links)) if (brokerId && !people.has(brokerId)) throw new ErpError("Um dos corretores escolhidos não está mais na empresa. Atualize a prévia.");
    const now = new Date();
    const importId = crypto.randomUUID();
    const entries = rows.map((row) => ({
      id: crypto.randomUUID(), tenantId, importId, competence: rawCompetence, externalCode: row.code, externalName: row.name,
      supervisorCode: row.supervisorCode, supervisorName: row.supervisorName, brokerId: links[row.code] || null,
      monthlyCents: row.monthlyCents, taxesCents: row.taxesCents, contracts: row.contracts, lives: row.lives, createdAt: now, updatedAt: now,
    }));
    const totals = {
      rowCount: entries.length,
      linkedCount: entries.filter((entry) => entry.brokerId).length,
      monthlyCents: entries.reduce((sum, entry) => sum + entry.monthlyCents, 0),
      contracts: entries.reduce((sum, entry) => sum + entry.contracts, 0),
      lives: entries.reduce((sum, entry) => sum + entry.lives, 0),
    };
    const replaced = await getDatabase().transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`erp:production:${tenantId}:${rawCompetence}`}, 0))`);
      const previous = await tx.update(schema.brokerProductionImports).set({ status: "replaced" })
        .where(and(eq(schema.brokerProductionImports.tenantId, tenantId), eq(schema.brokerProductionImports.competence, rawCompetence), eq(schema.brokerProductionImports.status, "active")))
        .returning({ id: schema.brokerProductionImports.id });
      await tx.delete(schema.brokerProductionEntries).where(and(eq(schema.brokerProductionEntries.tenantId, tenantId), eq(schema.brokerProductionEntries.competence, rawCompetence)));
      await tx.insert(schema.brokerProductionImports).values({ id: importId, tenantId, competence: rawCompetence, fileName, sha256, createdBy: userId, createdAt: now, status: "active", ...totals });
      for (let index = 0; index < entries.length; index += 500) await tx.insert(schema.brokerProductionEntries).values(entries.slice(index, index + 500));
      const linked = entries.filter((entry) => entry.brokerId);
      for (const entry of linked) {
        await tx.insert(schema.brokerExternalCodes).values({ tenantId, code: entry.externalCode, brokerId: entry.brokerId!, updatedBy: userId, updatedAt: now })
          .onConflictDoUpdate({ target: [schema.brokerExternalCodes.tenantId, schema.brokerExternalCodes.code], set: { brokerId: entry.brokerId!, updatedBy: userId, updatedAt: now } });
      }
      await auditErp(tx, { tenantId, actorId: userId, action: "erp.production.imported", entityType: "broker_production_import", entityId: importId, metadata: { competence: rawCompetence, sha256, ...totals, replaced: previous.map((row) => row.id) } });
      return previous.length;
    });
    return { importId, competence: rawCompetence, replaced: replaced > 0, ...totals };
  } catch (error) {
    if (isProductionSchemaMissing(error)) throw new ErpError(MISSING_MESSAGE);
    throw error;
  }
}

/** Vincula (ou desvincula) uma linha já importada e lembra o código para os próximos meses. */
export async function linkProductionEntry(rawEntryId: unknown, rawBrokerId: unknown) {
  const auth = await importAuth();
  const entryId = z.string().min(1).max(80).parse(rawEntryId);
  const brokerId = z.string().min(1).max(80).nullable().parse(rawBrokerId || null);
  const tenantId = auth.context.tenantId;
  const userId = auth.context.userId;
  if (brokerId && !(await tenantPeople(tenantId)).some((person) => person.id === brokerId)) throw new ErpError("Este corretor não está na empresa.");
  try {
    return await getDatabase().transaction(async (tx) => {
      const [entry] = await tx.select({ id: schema.brokerProductionEntries.id, code: schema.brokerProductionEntries.externalCode, importId: schema.brokerProductionEntries.importId, previous: schema.brokerProductionEntries.brokerId })
        .from(schema.brokerProductionEntries)
        .where(and(eq(schema.brokerProductionEntries.tenantId, tenantId), eq(schema.brokerProductionEntries.id, entryId))).limit(1);
      if (!entry) throw new ErpError("Linha de produção não encontrada. Atualize a página.");
      const now = new Date();
      await tx.update(schema.brokerProductionEntries).set({ brokerId, updatedAt: now }).where(and(eq(schema.brokerProductionEntries.tenantId, tenantId), eq(schema.brokerProductionEntries.id, entry.id)));
      if (brokerId) {
        await tx.insert(schema.brokerExternalCodes).values({ tenantId, code: entry.code, brokerId, updatedBy: userId, updatedAt: now })
          .onConflictDoUpdate({ target: [schema.brokerExternalCodes.tenantId, schema.brokerExternalCodes.code], set: { brokerId, updatedBy: userId, updatedAt: now } });
      } else {
        await tx.delete(schema.brokerExternalCodes).where(and(eq(schema.brokerExternalCodes.tenantId, tenantId), eq(schema.brokerExternalCodes.code, entry.code)));
      }
      const [{ linked }] = await tx.select({ linked: sql<number>`count(*)::int` }).from(schema.brokerProductionEntries)
        .where(and(eq(schema.brokerProductionEntries.tenantId, tenantId), eq(schema.brokerProductionEntries.importId, entry.importId), isNotNull(schema.brokerProductionEntries.brokerId)));
      await tx.update(schema.brokerProductionImports).set({ linkedCount: Number(linked) }).where(and(eq(schema.brokerProductionImports.tenantId, tenantId), eq(schema.brokerProductionImports.id, entry.importId)));
      await auditErp(tx, { tenantId, actorId: userId, action: "erp.production.linked", entityType: "broker_production_entry", entityId: entry.id, metadata: { code: entry.code, brokerId, previous: entry.previous } });
      return { brokerId };
    });
  } catch (error) {
    if (isProductionSchemaMissing(error)) throw new ErpError(MISSING_MESSAGE);
    throw error;
  }
}

/**
 * "Vincular pelo código" (02/12/2026): liga de uma vez as linhas sem vínculo do mês cujo código resolve o corretor
 * (código já salvo ou escrito no nome do corretor no sistema) e grava o código para os próximos meses. Não mexe nas
 * linhas que já têm corretor.
 */
export async function linkProductionByCode(rawCompetence: unknown) {
  const auth = await importAuth();
  if (!isCompetence(rawCompetence)) throw new ErpError("Escolha o mês da produção.");
  const tenantId = auth.context.tenantId;
  const userId = auth.context.userId;
  try {
    const [people, codes] = await Promise.all([tenantPeople(tenantId), savedCodes(tenantId)]);
    return await getDatabase().transaction(async (tx) => {
      const entries = await tx.select({ id: schema.brokerProductionEntries.id, code: schema.brokerProductionEntries.externalCode, importId: schema.brokerProductionEntries.importId })
        .from(schema.brokerProductionEntries)
        .where(and(eq(schema.brokerProductionEntries.tenantId, tenantId), eq(schema.brokerProductionEntries.competence, rawCompetence), isNull(schema.brokerProductionEntries.brokerId)));
      const now = new Date();
      const linked: Array<{ id: string; code: string; brokerId: string }> = [];
      for (const entry of entries) {
        const brokerId = matchProductionByCode(entry.code, people, codes);
        if (!brokerId) continue;
        await tx.update(schema.brokerProductionEntries).set({ brokerId, updatedAt: now })
          .where(and(eq(schema.brokerProductionEntries.tenantId, tenantId), eq(schema.brokerProductionEntries.id, entry.id), isNull(schema.brokerProductionEntries.brokerId)));
        await tx.insert(schema.brokerExternalCodes).values({ tenantId, code: entry.code, brokerId, updatedBy: userId, updatedAt: now })
          .onConflictDoUpdate({ target: [schema.brokerExternalCodes.tenantId, schema.brokerExternalCodes.code], set: { brokerId, updatedBy: userId, updatedAt: now } });
        linked.push({ id: entry.id, code: entry.code, brokerId });
      }
      for (const importId of new Set(entries.map((entry) => entry.importId))) {
        const [{ count }] = await tx.select({ count: sql<number>`count(*)::int` }).from(schema.brokerProductionEntries)
          .where(and(eq(schema.brokerProductionEntries.tenantId, tenantId), eq(schema.brokerProductionEntries.importId, importId), isNotNull(schema.brokerProductionEntries.brokerId)));
        await tx.update(schema.brokerProductionImports).set({ linkedCount: Number(count) }).where(and(eq(schema.brokerProductionImports.tenantId, tenantId), eq(schema.brokerProductionImports.id, importId)));
      }
      await auditErp(tx, { tenantId, actorId: userId, action: "erp.production.linked_by_code", entityType: "broker_production_import", entityId: rawCompetence, metadata: { competence: rawCompetence, linked: linked.length, codes: linked.map((item) => item.code).slice(0, 200) } });
      return { linked: linked.length, remaining: entries.length - linked.length };
    });
  } catch (error) {
    if (isProductionSchemaMissing(error)) throw new ErpError(MISSING_MESSAGE);
    throw error;
  }
}

