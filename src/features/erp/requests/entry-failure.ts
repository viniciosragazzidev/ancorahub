function message(error: unknown) {
  return error instanceof Error && error.message ? error.message : "";
}

/** O erro do banco por trás do "failed query" do Drizzle (fica em error.cause). */
export type DbCause = { code: string | null; message: string; constraint: string | null; table: string | null; column: string | null; detail: string | null };

/** O erro do banco por trás do "failed query" do Drizzle. postgres-js usa constraint_name/table_name; node-postgres, constraint/table. */
export function dbCauseOf(error: unknown): DbCause | null {
  const cause = (error as { cause?: unknown } | null)?.cause;
  if (!cause || typeof cause !== "object") return null;
  const raw = cause as Record<string, unknown>;
  const text = (...keys: string[]) => { for (const key of keys) if (typeof raw[key] === "string" && raw[key]) return raw[key] as string; return null; };
  return { code: text("code"), message: text("message") ?? "", constraint: text("constraint_name", "constraint"), table: text("table_name", "table"),
    column: text("column_name", "column"), detail: text("detail")?.slice(0, 300) ?? null };
}

const RETRY = "Tente de novo em instantes. Se continuar, avise o diretor com o horário.";

/** Falha do banco dita em pt-BR, sem SQL (03/12/2026). */
function dbFailureText(error: unknown): string | null {
  const cause = dbCauseOf(error);
  const looksDb = /failed query|^select |^insert |^update /i.test(message(error));
  if (!cause && !looksDb) return null;
  switch (cause?.code) {
    case "42501": return "Lançamento não criado: o banco recusou a permissão para gravar no financeiro. Avise o diretor: falta liberar o acesso do sistema a essa tabela.";
    case "42P01":
    case "42703": return "Lançamento não criado: o banco está sem uma atualização do financeiro. Avise o diretor para aplicar as atualizações do banco.";
    case "40P01":
    case "55P03":
    case "40001": return `Lançamento não criado: outra pessoa estava mexendo nesta solicitação ao mesmo tempo. ${RETRY}`;
    case "23505": return "Lançamento não criado: já existe um lançamento para esta solicitação. Atualize a tela para ver.";
    case "25P02": return `Lançamento não criado: uma leitura anterior falhou e o banco cancelou a operação. ${RETRY}`;
    default: return `Lançamento não criado: o banco não respondeu como esperado. ${RETRY}`;
  }
}

/** Erro do ERP dito para quem opera a fila: o motivo e o próximo passo, sem termo técnico. */
export function entryFailureText(error: unknown): string {
  const db = dbFailureText(error);
  if (db) return db;
  const raw = message(error);
  if (/cargo delegado|escopo de dados/.test(raw)) return "Lançamento não criado: seu cargo não lança no ERP financeiro desta empresa. O diretor ajusta o seu cargo em Equipe.";
  if (/não está liberado para seu perfil|capacidade necessária está desativada/.test(raw)) return "Lançamento não criado: o Financeiro do ERP não está liberado para o seu cargo. O diretor libera em Administração, Módulos.";
  if (/módulo está desativado/.test(raw)) return "Lançamento não criado: o Financeiro do ERP está desligado nesta empresa. O diretor liga em Administração, Módulos.";
  if (/Seu cargo não permite/.test(raw)) return "Lançamento não criado: seu cargo não prepara lançamentos. O diretor ajusta o seu cargo em Equipe.";
  if (/período .* está fechado/.test(raw)) return `Lançamento não criado: ${raw.charAt(0).toLowerCase()}${raw.slice(1)}`;
  return `Lançamento não criado: ${raw ? raw.charAt(0).toLowerCase() + raw.slice(1) : "tente de novo."}`;
}
