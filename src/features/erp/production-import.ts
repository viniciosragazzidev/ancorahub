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
export type ProductionBroker = { id: string; name: string };
export type ProductionMatch = { brokerId: string | null; kind: ProductionMatchKind };

/**
 * Corretor do sistema para uma linha: primeiro o código já salvo, depois o nome igual, o nome cortado na planilha
 * (começo do nome do sistema, pelo menos duas palavras) e, por último, primeiro e último nome. Só casa quando há
 * um único candidato; com dois ou mais, fica para a escolha na prévia.
 */
export function matchProductionBroker(row: Pick<ProductionFileRow, "code" | "name">, brokers: readonly ProductionBroker[], savedCodes: ReadonlyMap<string, string>): ProductionMatch {
  const saved = savedCodes.get(row.code);
  if (saved && brokers.some((broker) => broker.id === saved)) return { brokerId: saved, kind: "code" };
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
  code: "Código salvo",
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
