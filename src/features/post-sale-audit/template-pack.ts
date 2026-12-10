import type { MetaGraphTemplateComponent, MetaTemplateCategory } from "@/features/communication-channels/meta-graph-templates-client";

/**
 * Modelos Meta do pós-venda para todos os leads (plano docs/implementations/active/2026-12-10-pos-venda-todos-os-leads.md, seção 6).
 * Um modelo por toque: C1 muda conforme a etapa do lead, C2 confirma o fechamento, R2 a R5 e o lembrete.
 * Todos UTILITY, pt_BR, posicionais: {{1}} cliente, {{2}} empresa, {{3}} corretor. Nenhum começa ou termina com variável.
 * Puro, sem I/O: a tela e os testes importam daqui.
 */

export type PostSaleTouch = "C1_contato" | "C1_cotacao" | "C1_negociacao" | "C2" | "R2" | "R3" | "R4" | "R5" | "lembrete";

export type PostSalePackTemplate = {
  name: string;
  touch: PostSaleTouch;
  label: string;
  category: MetaTemplateCategory;
  language: "pt_BR";
  body: string;
  buttons: readonly string[];
};

const LANGUAGE = "pt_BR" as const;
/** Exemplo exigido pela Meta para aprovar variáveis posicionais. */
export const POST_SALE_PACK_EXAMPLE = ["Maria", "Âncora Saúde", "Rafael"] as const;

export const POST_SALE_TEMPLATE_PACK: readonly PostSalePackTemplate[] = [
  {
    name: "anc_pv_contato_v1", touch: "C1_contato", label: "Confirmação de contato", category: "UTILITY", language: LANGUAGE,
    body: "Olá, {{1}}. Aqui é da equipe de qualidade da {{2}}. Seu pedido de plano de saúde foi encaminhado para {{3}}, da nossa equipe. Queremos confirmar: já conseguiram falar com você?",
    buttons: ["Sim, já falaram", "Ainda não", "Não preciso mais"],
  },
  {
    name: "anc_pv_cotacao_v1", touch: "C1_cotacao", label: "Confirmação da cotação", category: "UTILITY", language: LANGUAGE,
    body: "Olá, {{1}}. Aqui é da equipe de qualidade da {{2}}. Queremos saber se a cotação de plano de saúde que {{3}} preparou chegou para você e ficou clara.",
    buttons: ["Recebi, está clara", "Não recebi", "Tenho uma dúvida"],
  },
  {
    name: "anc_pv_negociacao_v1", touch: "C1_negociacao", label: "Andamento da negociação", category: "UTILITY", language: LANGUAGE,
    body: "Olá, {{1}}. Aqui é da equipe de qualidade da {{2}}. Queremos saber como está a sua decisão sobre o plano de saúde que {{3}} apresentou. Falta alguma coisa da nossa parte?",
    buttons: ["Ainda decidindo", "Já contratei", "Desisti"],
  },
  {
    name: "anc_pv_fechamento_v1", touch: "C2", label: "Confirmação de fechamento", category: "UTILITY", language: LANGUAGE,
    body: "Olá, {{1}}. Aqui é da equipe de qualidade da {{2}}. Vimos que a contratação do seu plano de saúde com {{3}} está na reta final. Pode confirmar para a gente como está?",
    buttons: ["Já contratei", "Ainda em andamento", "Desisti"],
  },
  {
    name: "anc_pv_acompanhamento_v1", touch: "R2", label: "Acompanhamento", category: "UTILITY", language: LANGUAGE,
    body: "Olá, {{1}}. Aqui é da equipe de qualidade da {{2}}. Passando para saber como está a sua cotação de plano de saúde com {{3}}. Você já recebeu as opções?",
    buttons: ["Já recebi", "Ainda não recebi", "Não quero mais"],
  },
  {
    name: "anc_pv_venda_v1", touch: "R3", label: "Pós-venda da venda", category: "UTILITY", language: LANGUAGE,
    body: "Olá, {{1}}. Aqui é da equipe de qualidade da {{2}}. Obrigado por contratar seu plano de saúde com a gente. Como foi o atendimento de {{3}}?",
    buttons: ["Foi ótimo", "Tenho uma dúvida", "Tive um problema"],
  },
  {
    name: "anc_pv_perda_v1", touch: "R4", label: "Motivo da perda", category: "UTILITY", language: LANGUAGE,
    body: "Olá, {{1}}. Aqui é da equipe de qualidade da {{2}}. Vimos que você não seguiu com o plano de saúde agora. Pode contar o que pesou na decisão? Isso ajuda a gente a melhorar.",
    buttons: ["Preço", "Já tenho plano", "Atendimento"],
  },
  {
    name: "anc_pv_30dias_v1", touch: "R5", label: "Satisfação de 30 dias", category: "UTILITY", language: LANGUAGE,
    body: "Olá, {{1}}. Aqui é da equipe de qualidade da {{2}}. Já faz um mês da contratação do seu plano de saúde. Está tudo certo com ele?",
    buttons: ["Tudo certo", "Tenho uma dúvida", "Tive um problema"],
  },
  {
    name: "anc_pv_lembrete_v1", touch: "lembrete", label: "Lembrete", category: "UTILITY", language: LANGUAGE,
    body: "Olá, {{1}}. Aqui é da equipe de qualidade da {{2}} de novo. Sua resposta leva um toque e ajuda a garantir um bom atendimento. Pode responder a mensagem anterior?",
    buttons: ["Responder agora", "Agora não"],
  },
];

export const POST_SALE_PACK_NAMES = POST_SALE_TEMPLATE_PACK.map((template) => template.name);

export function postSalePackTemplate(touch: PostSaleTouch) {
  return POST_SALE_TEMPLATE_PACK.find((template) => template.touch === touch)!;
}

/** Variáveis posicionais na ordem em que aparecem no texto ("1", "2", "3"). */
export function positionalVariables(body: string) {
  const found: string[] = [];
  for (const match of body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)) if (!found.includes(match[1])) found.push(match[1]);
  return found;
}

/** Corpo do POST /{waba}/message_templates. */
export function toPostSaleTemplatePayload(template: PostSalePackTemplate) {
  const count = positionalVariables(template.body).length;
  const components: MetaGraphTemplateComponent[] = [
    { type: "BODY", text: template.body, example: { body_text: [POST_SALE_PACK_EXAMPLE.slice(0, count) as string[]] } },
    { type: "BUTTONS", buttons: template.buttons.map((text) => ({ type: "QUICK_REPLY" as const, text })) },
  ];
  return { name: template.name, language: template.language, category: template.category, parameter_format: "POSITIONAL" as const, components };
}

/** O modelo sincronizado da Meta é exatamente o da lista (texto, variáveis e botões)? Só assim a régua usa. */
export function matchesPostSalePackTemplate(template: PostSalePackTemplate, row: {
  language: string;
  category: string;
  bodyText: string | null;
  variables: unknown;
  buttons: unknown;
}) {
  const normalize = (value: string) => value.trim().replace(/\s+/g, " ");
  const variables = Array.isArray(row.variables) ? row.variables.filter((value): value is string => typeof value === "string") : [];
  const buttons = Array.isArray(row.buttons) ? row.buttons as Array<{ type?: unknown; text?: unknown }> : [];
  return row.language === template.language
    && ["UTILITY", "MARKETING"].includes(row.category)
    && normalize(row.bodyText ?? "") === normalize(template.body)
    && variables.join(",") === positionalVariables(template.body).join(",")
    && buttons.length === template.buttons.length
    && buttons.every((button) => button.type === "QUICK_REPLY")
    && buttons.map((button) => button.text).join("|") === template.buttons.join("|");
}

export type PostSalePackStatus = "approved" | "pending" | "rejected" | "different" | "missing";

export const POST_SALE_PACK_STATUS_LABELS: Record<PostSalePackStatus, string> = {
  approved: "Aprovado",
  pending: "Em análise na Meta",
  rejected: "Recusado",
  different: "Texto diferente",
  missing: "Não enviado",
};

/** Situação de um modelo num número (WABA), a partir da linha sincronizada (ou da falta dela). */
export function postSalePackStatus(template: PostSalePackTemplate, row: {
  status: string;
  language: string;
  category: string;
  bodyText: string | null;
  variables: unknown;
  buttons: unknown;
} | null | undefined): PostSalePackStatus {
  if (!row || row.status === "DELETED") return "missing";
  if (row.status === "REJECTED" || row.status === "DISABLED" || row.status === "PAUSED") return "rejected";
  if (!matchesPostSalePackTemplate(template, row)) return "different";
  return row.status === "APPROVED" ? "approved" : "pending";
}

/** Modelos que ainda precisam ser criados num número: só os que não existem lá (recusado ou diferente pede ação humana). */
export function postSalePackToSubmit(statuses: ReadonlyMap<string, PostSalePackStatus>) {
  return POST_SALE_TEMPLATE_PACK.filter((template) => (statuses.get(template.name) ?? "missing") === "missing");
}

/** Meta responde isso quando o nome já existe na WABA: conta como já enviado, não como falha. */
export function isTemplateAlreadyExistsError(message: string) {
  return /already exists|já existe|existing template|same name/i.test(message);
}
