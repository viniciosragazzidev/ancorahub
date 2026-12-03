/**
 * Produção importada (02/12/2026): leitura da planilha de produção do mês (código e nome do corretor, supervisor,
 * total de mensalidade, taxas, contratos e vidas) e casamento de cada linha com o corretor do sistema.
 * Funções puras, sem banco. A planilha não tem lead: cada linha vira a produção do corretor no mês.
 */

export type ProductionFileRow = {
  line: number;
  code: string;
  name: string;
  supervisorCode: string | null;
  supervisorName: string | null;
  monthlyCents: number;
  taxesCents: number;
  contracts: number;
  lives: number;
};

export class ProductionImportError extends Error {}

const MAX_ROWS = 5000;

function headerKey(value: string) {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** CSV com vírgula ou ponto e vírgula, aspas no padrão do Excel e do Google Planilhas. */
export function splitCsv(text: string): string[][] {
  const clean = text.replace(/^﻿/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : firstLine.includes("\t") && !firstLine.includes(",") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    cell = "";
    if (row.some((value) => value.trim() !== "")) rows.push(row);
    row = [];
    if (rows.length > MAX_ROWS + 1) throw new ProductionImportError(`A planilha aceita até ${MAX_ROWS} linhas.`);
  };
  for (let index = 0; index < clean.length; index += 1) {
    const character = clean[index];
    if (quoted) {
      if (character === "\"") {
        if (clean[index + 1] === "\"") { cell += "\""; index += 1; } else quoted = false;
      } else cell += character;
    } else if (character === "\"" && cell.trim() === "") { cell = ""; quoted = true; }
    else if (character === delimiter) { row.push(cell); cell = ""; }
    else if (character === "\r" || character === "\n") {
      if (character === "\r" && clean[index + 1] === "\n") index += 1;
      endRow();
    } else cell += character;
  }
  if (quoted) throw new ProductionImportError("A planilha tem uma célula com aspas não fechadas.");
  if (cell || row.length) endRow();
  return rows;
}

/** "34931,76", "14.198,20", "R$ 1.234,5" ou "1234.56" em centavos. Vazio é zero. */
export function parseBrlCents(raw: string): number {
  const value = raw.trim().replace(/^R\$\s*/i, "").replace(/\s/g, "");
  if (!value || value === "-") return 0;
  const negative = value.startsWith("-");
  const digits = negative ? value.slice(1) : value;
  let normalized: string;
  if (digits.includes(",")) normalized = digits.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(digits)) normalized = digits.replace(/\./g, "");
  else normalized = digits;
  if (!/^\d+(\.\d+)?$/.test(normalized)) throw new ProductionImportError(`Valor "${raw}" não é um número.`);
  const cents = Math.round(Number(normalized) * 100);
  return negative ? -cents : cents;
}

function parseCount(raw: string, label: string, line: number) {
  const value = raw.trim().replace(/\./g, "");
  if (!value) return 0;
  if (!/^\d+$/.test(value)) throw new ProductionImportError(`Linha ${line}: ${label} "${raw}" não é um número inteiro.`);
  return Number(value);
}

/**
 * Colunas pelo nome do cabeçalho (sem acento, sem pontuação): Corretor, Nome, Supervisor, Nome, Total Mensalidade,
 * Taxas, Qtd.Contratos, Qtd.Vidas. O primeiro "Nome" depois de Corretor é o do corretor; o depois de Supervisor, o
 * do supervisor.
 */
export function parseProductionRows(text: string): ProductionFileRow[] {
  const rows = splitCsv(text);
  if (rows.length < 2) throw new ProductionImportError("A planilha está vazia.");
  const header = rows[0]!.map(headerKey);
  const find = (...keys: string[]) => header.findIndex((value) => keys.includes(value));
  const codeAt = find("corretor", "codcorretor", "codigocorretor", "codigo", "cod");
  const supervisorAt = find("supervisor", "codsupervisor", "codigosupervisor");
  const nameAfter = (start: number) => {
    if (start < 0) return -1;
    for (let index = start + 1; index < header.length; index += 1) if (header[index]!.startsWith("nome")) return index;
    return -1;
  };
  const nameAt = header.findIndex((value) => value === "nomecorretor") >= 0 ? header.findIndex((value) => value === "nomecorretor") : nameAfter(codeAt);
  const supervisorNameAt = header.findIndex((value) => value === "nomesupervisor") >= 0 ? header.findIndex((value) => value === "nomesupervisor") : nameAfter(supervisorAt);
  const monthlyAt = find("totalmensalidade", "mensalidade", "totalmensalidades", "valormensalidade");
  const taxesAt = find("taxas", "taxa");
  const contractsAt = find("qtdcontratos", "contratos", "quantidadecontratos", "qtdecontratos");
  const livesAt = find("qtdvidas", "vidas", "quantidadevidas", "qtdevidas");
  const missing = [
    codeAt < 0 ? "Corretor" : null, nameAt < 0 ? "Nome" : null, monthlyAt < 0 ? "Total Mensalidade" : null,
    contractsAt < 0 ? "Qtd.Contratos" : null, livesAt < 0 ? "Qtd.Vidas" : null,
  ].filter(Boolean);
  if (missing.length) throw new ProductionImportError(`Faltam colunas na planilha: ${missing.join(", ")}.`);

  const seen = new Set<string>();
  const result: ProductionFileRow[] = [];
  rows.slice(1).forEach((cells, index) => {
    const line = index + 2;
    const at = (position: number) => (position >= 0 ? (cells[position] ?? "").trim() : "");
    const code = at(codeAt).replace(/\.0+$/, "");
    const name = at(nameAt).replace(/\s+/g, " ");
    // Linha de total no fim da planilha ("Total", sem código): fica de fora.
    if (!code && (!name || /^total/i.test(name))) return;
    if (!code) throw new ProductionImportError(`Linha ${line}: falta o código do corretor.`);
    if (!name) throw new ProductionImportError(`Linha ${line}: falta o nome do corretor.`);
    if (seen.has(code)) throw new ProductionImportError(`O código ${code} aparece mais de uma vez (linha ${line}). Junte as linhas antes de importar.`);
    seen.add(code);
    let monthlyCents: number; let taxesCents: number;
    try { monthlyCents = parseBrlCents(at(monthlyAt)); taxesCents = parseBrlCents(at(taxesAt)); }
    catch (error) { throw new ProductionImportError(`Linha ${line}: ${error instanceof Error ? error.message : "valor inválido"}`); }
    result.push({
      line, code, name,
      supervisorCode: at(supervisorAt).replace(/\.0+$/, "") || null,
      supervisorName: at(supervisorNameAt).replace(/\s+/g, " ") || null,
      monthlyCents, taxesCents,
      contracts: parseCount(at(contractsAt), "Qtd.Contratos", line),
      lives: parseCount(at(livesAt), "Qtd.Vidas", line),
    });
  });
  if (!result.length) throw new ProductionImportError("Nenhuma linha de corretor na planilha.");
  return result;
}

/** Nome sem acento, minúsculo, um espaço entre as palavras. */
export function normalizePersonName(value: string) {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
}

export type ProductionMatchKind = "code" | "name" | "prefix" | "first_last" | null;
/** `code` = código do corretor cadastrado no perfil do sistema ("área de código"), quando existe. */
export type ProductionBroker = { id: string; name: string; code?: string | null };
export type ProductionMatch = { brokerId: string | null; kind: ProductionMatchKind };

/** "086" e "86" são o mesmo código; texto fica como está, sem diferença de maiúsculas. */
export function normalizeBrokerCode(value: string | null | undefined) {
  const text = (value ?? "").trim();
  if (!text) return "";
  return /^[0-9]+$/.test(text) ? String(Number(text)) : text.toUpperCase();
}

/** Código da empresa: só números, de 1 a 5 dígitos (o "COR-012102" gerado pelo sistema e números maiores ficam de fora). */
const COMPANY_CODE = /^[0-9]{1,5}$/;

/** Códigos da empresa de um corretor: o do perfil (se for da empresa) e os números de até 5 dígitos escritos no nome. */
export function brokerCompanyCodes(broker: ProductionBroker) {
  const codes = new Set<string>();
  const profile = broker.code?.trim() ?? "";
  if (COMPANY_CODE.test(profile)) codes.add(normalizeBrokerCode(profile));
  for (const part of broker.name.split(/[^0-9]+/)) if (COMPANY_CODE.test(part)) codes.add(normalizeBrokerCode(part));
  return codes;
}

/** Código do corretor para mostrar (Equipe): o numérico do perfil; sem ele, o primeiro número de até 5 dígitos do nome. */
export function companyBrokerCode(name: string | null | undefined, profileCode: string | null | undefined): string | null {
  const profile = profileCode?.trim() ?? "";
  if (COMPANY_CODE.test(profile)) return profile;
  for (const part of (name ?? "").split(/[^0-9]+/)) if (COMPANY_CODE.test(part)) return part;
  return null;
}

/**
 * Só pelo código (02/12/2026). Primeiro o código já ligado nesta tela; depois a conferência nos dois lugares do
 * sistema, o código do perfil e o número escrito no nome ("Anderson Nascimento 86" é o 86). Só casa quando um único
 * corretor tem o código; se dois têm, desempata quem tem o código no perfil. O código vale mais que o nome da planilha.
 */
export function matchProductionByCode(code: string, brokers: readonly ProductionBroker[], savedCodes: ReadonlyMap<string, string>): string | null {
  const saved = savedCodes.get(code);
  if (saved && brokers.some((broker) => broker.id === saved)) return saved;
  const raw = code.trim();
  if (!COMPANY_CODE.test(raw)) return null;
  const target = normalizeBrokerCode(raw);
  const matches = brokers.filter((broker) => brokerCompanyCodes(broker).has(target));
  if (matches.length === 1) return matches[0]!.id;
  if (matches.length < 2) return null;
  const byProfile = matches.filter((broker) => COMPANY_CODE.test(broker.code?.trim() ?? "") && normalizeBrokerCode(broker.code) === target);
  return byProfile.length === 1 ? byProfile[0]!.id : null;
}

/**
 * Corretor do sistema para uma linha: primeiro pelo código (acima), depois o nome igual, o nome cortado na planilha
 * (começo do nome do sistema, pelo menos duas palavras) e, por último, primeiro e último nome. Só casa quando há
 * um único candidato; com dois ou mais, fica para a escolha na prévia.
 */

export function matchProductionBroker(row: Pick<ProductionFileRow, "code" | "name">, brokers: readonly ProductionBroker[], savedCodes: ReadonlyMap<string, string>): ProductionMatch {
  const byCode = matchProductionByCode(row.code, brokers, savedCodes);
  if (byCode) return { brokerId: byCode, kind: "code" };
  const target = normalizePersonName(row.name);
  if (!target) return { brokerId: null, kind: null };
  const normalized = brokers.map((broker) => ({ id: broker.id, name: normalizePersonName(broker.name) }));
  const unique = (list: { id: string }[]) => (new Set(list.map((item) => item.id)).size === 1 ? list[0]!.id : null);
  const exact = normalized.filter((broker) => broker.name === target);
  if (exact.length) return { brokerId: unique(exact), kind: unique(exact) ? "name" : null };
  if (target.split(" ").length >= 2) {
    const prefix = normalized.filter((broker) => broker.name.startsWith(target) || target.startsWith(broker.name) && broker.name.split(" ").length >= 2);
    const id = prefix.length ? unique(prefix) : null;
    if (id) return { brokerId: id, kind: "prefix" };
    if (prefix.length > 1) return { brokerId: null, kind: null };
    const words = target.split(" ");
    const firstLast = normalized.filter((broker) => {
      const parts = broker.name.split(" ");
      return parts.length >= 2 && parts[0] === words[0] && words.includes(parts[parts.length - 1]!);
    });
    const firstLastId = firstLast.length ? unique(firstLast) : null;
    if (firstLastId) return { brokerId: firstLastId, kind: "first_last" };
  }
  return { brokerId: null, kind: null };
}

export const PRODUCTION_MATCH_LABELS: Record<Exclude<ProductionMatchKind, null>, string> = {
  code: "Código",
  name: "Mesmo nome",
  prefix: "Nome parecido",
  first_last: "Primeiro e último nome",
};

/** "2026-11". */
export function isCompetence(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/** Mês anterior ao atual em São Paulo: a produção que chega é a do mês que fechou. */
export function previousCompetence(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).formatToParts(now);
  const year = Number(parts.find((part) => part.type === "year")!.value);
  const month = Number(parts.find((part) => part.type === "month")!.value);
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, "0")}`;
}

/** Bytes do arquivo em texto: UTF-8 quando válido, senão Windows-1252 (CSV salvo pelo Excel no Brasil). */
export function decodeProductionFile(bytes: Uint8Array) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export type DutyProductionRow = {
  brokerId: string;
  brokerName: string;
  /** Unidade do cadastro do corretor. */
  branchName?: string | null;
  worked: number;
  scheduled: number;
  absent: number;
  /** Leads recebidos no plantão (ofertas de plantão aceitas no mês). */
  leadsReceived: number;
  monthlyCents: number;
  contracts: number;
  lives: number;
  /** Mensalidades por plantão feito; null sem plantão feito. */
  perShiftCents: number | null;
};

/**
 * Produção x plantões (02/12/2026): cada corretor que pegou plantão no mês (feito ou escalado), com a produção
 * importada dele (somando os códigos ligados a ele) e a média por plantão feito. Quem pegou plantão e não produziu
 * aparece com zero. Ordem: maior produção, depois mais plantões.
 */
export function mergeProductionWithDuty(
  entries: ReadonlyArray<{ brokerId: string | null; monthlyCents: number; contracts: number; lives: number }>,
  duty: ReadonlyArray<{ brokerId: string; brokerName: string; branchName?: string | null; worked: number; scheduled: number; absent: number; leadsReceived?: number }>,
): DutyProductionRow[] {
  const production = new Map<string, { monthlyCents: number; contracts: number; lives: number }>();
  for (const entry of entries) {
    if (!entry.brokerId) continue;
    const item = production.get(entry.brokerId) ?? { monthlyCents: 0, contracts: 0, lives: 0 };
    item.monthlyCents += entry.monthlyCents;
    item.contracts += entry.contracts;
    item.lives += entry.lives;
    production.set(entry.brokerId, item);
  }
  return duty
    .filter((row) => row.worked > 0 || row.scheduled > 0)
    .map((row) => {
      const made = production.get(row.brokerId) ?? { monthlyCents: 0, contracts: 0, lives: 0 };
      return { ...row, leadsReceived: row.leadsReceived ?? 0, ...made, perShiftCents: row.worked ? Math.round(made.monthlyCents / row.worked) : null };
    })
    .sort((a, b) => b.monthlyCents - a.monthlyCents || b.worked - a.worked || a.brokerName.localeCompare(b.brokerName, "pt-BR"));
}

export function summarizeDutyProduction(rows: readonly DutyProductionRow[], totalMonthlyCents: number) {
  // "Pegou plantão" = fez ao menos um (presença confirmada). Quem só estava na escala conta à parte.
  const took = rows.filter((row) => row.worked > 0);
  const worked = took.reduce((sum, row) => sum + row.worked, 0);
  const monthlyCents = took.reduce((sum, row) => sum + row.monthlyCents, 0);
  return {
    brokers: took.length,
    worked,
    monthlyCents,
    sharePercent: totalMonthlyCents > 0 ? Math.round((monthlyCents / totalMonthlyCents) * 100) : null,
    perShiftCents: worked ? Math.round(monthlyCents / worked) : null,
    perBrokerCents: took.length ? Math.round(monthlyCents / took.length) : null,
    leadsReceived: took.reduce((sum, row) => sum + row.leadsReceived, 0),
    withoutProduction: took.filter((row) => row.monthlyCents === 0).length,
    onlyScheduled: rows.length - took.length,
  };
}

export type SupervisorProductionRow = {
  key: string;
  supervisorCode: string | null;
  supervisorName: string;
  brokers: number;
  monthlyCents: number;
  contracts: number;
  lives: number;
  /** Fatia da produção do mês (0 a 100). */
  sharePercent: number;
  /** Plantões feitos pelos corretores vinculados da equipe. */
  worked: number;
  members: Array<{ entryId: string; name: string; brokerId: string | null; monthlyCents: number; contracts: number; lives: number; worked: number }>;
};

/**
 * Total por supervisor (02/12/2026): agrupa as linhas da planilha pelo supervisor que veio nela (código, ou o nome
 * quando não há código). Linha sem supervisor fica em "Sem supervisor", sempre por último.
 */
export function groupProductionBySupervisor(
  entries: ReadonlyArray<{ id: string; fileName: string; brokerId: string | null; brokerName: string | null; supervisorCode: string | null; supervisorName: string | null; systemSupervisorId?: string | null; systemSupervisorName?: string | null; monthlyCents: number; contracts: number; lives: number }>,
  duty: ReadonlyArray<{ brokerId: string; worked: number }>,
): SupervisorProductionRow[] {
  const workedBy = new Map(duty.map((row) => [row.brokerId, row.worked]));
  const total = entries.reduce((sum, entry) => sum + entry.monthlyCents, 0);
  const groups = new Map<string, SupervisorProductionRow>();
  for (const entry of entries) {
    // A planilha manda; sem supervisor nela, vale o supervisor do cadastro do corretor vinculado.
    const fileName = entry.supervisorName?.trim() || null;
    const code = entry.supervisorCode?.trim() || null;
    const fromSystem = !code && !fileName && entry.systemSupervisorId ? entry.systemSupervisorId : null;
    const name = fileName ?? (fromSystem ? entry.systemSupervisorName?.trim() || "Supervisor" : null);
    const key = code ? `c:${code}` : fileName ? `n:${normalizePersonName(fileName)}` : fromSystem ? `u:${fromSystem}` : "none";
    const group = groups.get(key) ?? { key, supervisorCode: code, supervisorName: name ?? "Sem supervisor", brokers: 0, monthlyCents: 0, contracts: 0, lives: 0, sharePercent: 0, worked: 0, members: [] };
    if (group.supervisorName === "Sem supervisor" && name) group.supervisorName = name;
    const worked = entry.brokerId ? workedBy.get(entry.brokerId) ?? 0 : 0;
    group.brokers += 1;
    group.monthlyCents += entry.monthlyCents;
    group.contracts += entry.contracts;
    group.lives += entry.lives;
    group.worked += worked;
    group.members.push({ entryId: entry.id, name: entry.brokerName ?? entry.fileName, brokerId: entry.brokerId, monthlyCents: entry.monthlyCents, contracts: entry.contracts, lives: entry.lives, worked });
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((group) => ({ ...group, sharePercent: total > 0 ? Math.round((group.monthlyCents / total) * 1000) / 10 : 0, members: group.members.sort((a, b) => b.monthlyCents - a.monthlyCents) }))
    .sort((a, b) => (a.key === "none" ? 1 : 0) - (b.key === "none" ? 1 : 0) || b.monthlyCents - a.monthlyCents);
}

export type DutySort = "production" | "shifts" | "perShift";
export const DUTY_SORTS: readonly DutySort[] = ["production", "shifts", "perShift"];
export const DUTY_SORT_LABELS: Record<DutySort, string> = { production: "Maior produção", shifts: "Mais plantões", perShift: "Melhor por plantão" };

/** Mesma ordem e filtro da tela, para o PDF sair igual ao que a pessoa está vendo. */
export function sortAndFilterDutyRows(rows: readonly DutyProductionRow[], options: { sort: DutySort; onlyZero?: boolean; query?: string }) {
  const needle = (options.query ?? "").trim().toLocaleLowerCase("pt-BR");
  const list = rows.filter((row) => (!options.onlyZero || (row.worked > 0 && row.monthlyCents === 0)) && (!needle || row.brokerName.toLocaleLowerCase("pt-BR").includes(needle)));
  if (options.sort === "shifts") return list.sort((a, b) => b.worked - a.worked || b.monthlyCents - a.monthlyCents);
  if (options.sort === "perShift") return list.sort((a, b) => (b.perShiftCents ?? -1) - (a.perShiftCents ?? -1) || b.monthlyCents - a.monthlyCents);
  return list;
}
