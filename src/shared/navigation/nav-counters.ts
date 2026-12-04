/**
 * Contadores do menu (25/11/2026): números que pedem ação, ao lado do nome da área, como no DeskComm
 * (docs/research/deskcomm-crm-engenharia-reversa.md, item 2). Somem no zero. Dados puros, sem servidor.
 */
import type { NavAreaId } from "./nav-registry";

/** Contadores além dos da própria área: "esperando-resposta" (27/11/2026) mora na área Leads. */
export type NavCounterId = NavAreaId | "esperando-resposta" | "autorizacao-comissao" | "autorizacao-adiantamento";

export type NavCounts = Partial<Record<NavCounterId, number>>;

/** Que contadores cada área soma no menu. Sem entrada, a área conta só o próprio número. */
export const NAV_AREA_COUNTERS: Partial<Record<NavAreaId, readonly NavCounterId[]>> = {
  leads: ["leads", "esperando-resposta"],
  financeiro: ["autorizacao-comissao", "autorizacao-adiantamento"],
};

/** Número ao lado de uma aba (área:aba): "Sem resposta" (30/11/2026) mostra quem espera agora. */
export const NAV_TAB_COUNTERS: Partial<Record<string, NavCounterId>> = {
  "leads:sem-resposta": "esperando-resposta",
  // Autorizações (04/12/2026): o pedido acende o item da própria área (Comissões ou Adiantamentos), sem rota à parte.
  "financeiro:comissoes": "autorizacao-comissao",
  "financeiro:adiantamentos": "autorizacao-adiantamento",
};

/** Visão aberta pelo contador "Esperando resposta" (menu e Ctrl+K). */
export const WAITING_REPLY_HREF = "/leads?view=esperando";

/** O que cada número conta, dito por inteiro (leitor de tela e dica do menu). */
export const NAV_COUNTER_LABELS: Partial<Record<NavCounterId, { one: string; many: string }>> = {
  leads: { one: "lead sem primeiro contato", many: "leads sem primeiro contato" },
  distribuicao: { one: "lead esperando corretor", many: "leads esperando corretor" },
  "atendimento-ia": { one: "pergunta da IA esperando a direção", many: "perguntas da IA esperando a direção" },
  "esperando-resposta": { one: "cliente esperando resposta", many: "clientes esperando resposta" },
  "chat-interno": { one: "mensagem não lida no chat", many: "mensagens não lidas no chat" },
  "autorizacao-comissao": { one: "comissão esperando sua autorização", many: "comissões esperando sua autorização" },
  "autorizacao-adiantamento": { one: "adiantamento esperando sua autorização", many: "adiantamentos esperando sua autorização" },
};

/** Número que aparece no menu: nada no zero, "99+" acima de 99. */
export function formatNavCount(value: number | undefined) {
  if (!value || value <= 0 || !Number.isFinite(value)) return null;
  return value > 99 ? "99+" : String(Math.floor(value));
}

/** Frase do contador ("3 leads esperando corretor"); null sem número. */
export function describeNavCount(counterId: NavCounterId, value: number | undefined) {
  const shown = formatNavCount(value);
  const label = NAV_COUNTER_LABELS[counterId];
  if (!shown || !label) return null;
  return `${shown} ${value === 1 ? label.one : label.many}`;
}

function countersOf(areaId: NavAreaId): readonly NavCounterId[] {
  return NAV_AREA_COUNTERS[areaId] ?? [areaId];
}

/** Número de uma área no menu: a soma dos contadores dela. */
export function areaNavCount(counts: NavCounts, areaId: NavAreaId) {
  return countersOf(areaId).reduce((total, id) => total + (counts[id] ?? 0), 0);
}

/** Frase do número da área ("2 leads sem primeiro contato, 3 clientes esperando resposta"); null sem número. */
export function describeAreaNavCount(counts: NavCounts, areaId: NavAreaId) {
  return countersOf(areaId).map((id) => describeNavCount(id, counts[id])).filter(Boolean).join(", ") || null;
}

/** Soma dos contadores de várias áreas (cabeça de um grupo recolhido). */
export function sumNavCounts(counts: NavCounts, areaIds: readonly NavAreaId[]) {
  return areaIds.reduce((total, id) => total + areaNavCount(counts, id), 0);
}

export type NavAttentionItem = { id: string; title: string; subtitle: string; href: string };

/**
 * O que pede ação agora, para o topo da busca Ctrl+K: "Esperando resposta" com o número. Com busca digitada, só se
 * as palavras batem. Some no zero.
 */
export function navAttentionItems(counts: NavCounts, query = ""): NavAttentionItem[] {
  const subtitle = describeNavCount("esperando-resposta", counts["esperando-resposta"]);
  if (!subtitle) return [];
  const words = query.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().split(/\s+/).filter(Boolean);
  const haystack = "esperando resposta clientes sem resposta leads mensagens";
  if (!words.every((word) => haystack.includes(word))) return [];
  return [{ id: "esperando-resposta", title: "Esperando resposta", subtitle, href: WAITING_REPLY_HREF }];
}
