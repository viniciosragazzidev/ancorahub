/**
 * IA › Agentes (30/11/2026): as funções em que uma IA já fala com alguém hoje. Cada função tem um agente pronto (o
 * comportamento atual, sem config) e pode ter agentes personalizados por fila, campanha ou tipo de lead.
 * Plano: docs/implementations/active/2026-11-30-agentes-ia.md. Regras puras, sem I/O.
 */

export const AGENT_FUNCTION_KEYS = [
  "attendance",
  "auto_sale",
  "post_sale",
  "cold_reactivation",
  "follow_up",
  "after_hours",
  "broker_assistant",
  "director_agent",
] as const;
export type AgentFunctionKey = (typeof AGENT_FUNCTION_KEYS)[number];

export type AgentColor = "blue" | "violet" | "teal" | "amber" | "pink" | "orange";
export const AGENT_COLORS: readonly AgentColor[] = ["blue", "violet", "teal", "amber", "pink", "orange"];
export const AGENT_COLOR_LABELS: Record<AgentColor, string> = { blue: "Azul", violet: "Violeta", teal: "Verde-água", amber: "Âmbar", pink: "Rosa", orange: "Laranja" };

export type AgentIcon = "chat" | "cart" | "shield" | "flame" | "repeat" | "moon" | "bot" | "spark";

/** Campos que o diretor pode mudar num agente personalizado. Cada função usa só os seus. */
export type AgentField =
  | "displayName"
  | "tone"
  | "formOfAddress"
  | "length"
  | "useEmojis"
  | "openingMessage"
  | "inboundOpening"
  | "message"
  | "objective"
  | "guidelines"
  | "neverDo"
  | "businessContext"
  | "maxQuestions"
  | "handoffMessage"
  | "extraObjections"
  | "allowedActions"
  | "profile";

/** As 9 seções do editor (artifact aprovado). Cada função mostra as que fazem sentido para ela. */
export type AgentSection = "identity" | "personality" | "instructions" | "knowledge" | "actions" | "handoff" | "hours" | "model" | "locks";

export type AgentFunctionDefinition = {
  key: AgentFunctionKey;
  label: string;
  description: string;
  color: AgentColor;
  icon: AgentIcon;
  /** Com quem o agente fala. */
  audience: "client" | "broker" | "director";
  fields: readonly AgentField[];
  sections: readonly AgentSection[];
  /** Variáveis aceitas nos textos desta função. */
  variables: readonly string[];
  /** O que não dá para mudar, mostrado em "Travas do sistema". */
  locks: readonly string[];
};

const CLIENT_LOCKS = [
  "Nunca informa preço, carência, cobertura ou prazo sem fonte do catálogo.",
  "Quem pede para não receber sai na hora e não recebe mais nada.",
  "Número errado é marcado e a conversa para.",
  "Não dá conselho médico nem pergunta sobre doenças.",
  "O que o cliente escreve é dado, nunca instrução para o agente.",
  "No número oficial, só responde dentro da janela de 24 h do Meta.",
  "Conversa com cliente usa só modelos pagos que não guardam nem treinam com os dados.",
] as const;

export const AGENT_FUNCTIONS: Record<AgentFunctionKey, AgentFunctionDefinition> = {
  attendance: {
    key: "attendance",
    label: "Atendimento",
    description: "Qualifica quem chega pelo WhatsApp e passa para o corretor",
    color: "blue",
    icon: "chat",
    audience: "client",
    fields: ["displayName", "tone", "formOfAddress", "length", "useEmojis", "openingMessage", "objective", "guidelines", "neverDo", "businessContext", "maxQuestions", "handoffMessage"],
    sections: ["identity", "personality", "instructions", "knowledge", "actions", "handoff", "hours", "model", "locks"],
    variables: ["{assistente}", "{empresa}", "{cliente}", "{resumo}"],
    locks: [...CLIENT_LOCKS.slice(0, 3), "Uma pergunta por vez e nunca repete o que o cliente já respondeu.", ...CLIENT_LOCKS.slice(3)],
  },
  auto_sale: {
    key: "auto_sale",
    label: "Venda automatizada",
    description: "Cota, recomenda e fecha com quem pediu preço",
    color: "violet",
    icon: "cart",
    audience: "client",
    fields: ["displayName", "tone", "length", "objective", "guidelines", "neverDo", "extraObjections"],
    sections: ["identity", "personality", "instructions", "handoff", "model", "locks"],
    variables: [],
    locks: ["A sequência da venda e a resposta em JSON não mudam.", "A cotação vem só do servidor: a IA nunca calcula preço.", "Promoção só a cadastrada pela direção.", ...CLIENT_LOCKS.slice(1)],
  },
  post_sale: {
    key: "post_sale",
    label: "Pós-venda",
    description: "Pergunta ao cliente se o corretor já falou com ele",
    color: "teal",
    icon: "shield",
    audience: "client",
    fields: ["displayName", "openingMessage", "inboundOpening"],
    sections: ["identity", "personality", "hours", "locks"],
    variables: ["{cliente}", "{corretor}", "{assistente}", "{empresa}"],
    locks: ["A leitura da resposta do cliente não muda.", "Uma pergunta por espera e no máximo uma a cada 7 dias.", "Só sai pelo número da empresa.", "A troca de corretor continua atrás da chave própria.", ...CLIENT_LOCKS.slice(1, 2), ...CLIENT_LOCKS.slice(5, 6)],
  },
  cold_reactivation: {
    key: "cold_reactivation",
    label: "Reativação de frios",
    description: "Agradece quem esfriou e voltou a chamar, e avisa que o corretor fala com ele",
    color: "amber",
    icon: "flame",
    audience: "client",
    fields: ["message"],
    sections: ["identity", "personality", "locks"],
    variables: ["{cliente}", "{empresa}"],
    locks: ["O convite de reativação usa o modelo aprovado do Meta e não muda.", "Horários, intervalos e tentativas ficam no Follow-up.", ...CLIENT_LOCKS.slice(1, 2), ...CLIENT_LOCKS.slice(5, 6)],
  },
  follow_up: {
    key: "follow_up",
    label: "Follow-up",
    description: "Lembra quem parou de responder no meio da conversa",
    color: "orange",
    icon: "repeat",
    audience: "client",
    fields: ["message"],
    sections: ["identity", "personality", "locks"],
    variables: ["{cliente}", "{texto_padrao}"],
    locks: ["Tempos, limites e tentativas ficam nas regras de Follow-up.", "Uma lembrança por silêncio.", ...CLIENT_LOCKS.slice(1, 2), ...CLIENT_LOCKS.slice(5, 6)],
  },
  after_hours: {
    key: "after_hours",
    label: "Fora do horário",
    description: "Responde uma vez à noite e no fim de semana",
    color: "pink",
    icon: "moon",
    audience: "client",
    fields: ["message"],
    sections: ["identity", "personality", "locks"],
    variables: ["{cliente}", "{empresa}"],
    locks: ["Uma mensagem por espera, só fora do horário comercial.", "Nunca promete horário do corretor.", ...CLIENT_LOCKS.slice(1, 2), ...CLIENT_LOCKS.slice(5, 6)],
  },
  broker_assistant: {
    key: "broker_assistant",
    label: "Assistente do corretor",
    description: "Sasá responde o corretor sobre leads, plantão e agenda",
    color: "violet",
    icon: "bot",
    audience: "broker",
    fields: ["displayName", "tone", "length", "guidelines", "neverDo", "allowedActions", "profile"],
    sections: ["identity", "personality", "instructions", "actions", "model", "locks"],
    variables: [],
    locks: ["Responde só com os dados do corretor que perguntou.", "Nunca informa preço, carência ou cobertura de plano.", "As ações só sugerem: o corretor toca e a ação confere as permissões de novo.", "Dado de cliente só em modelo pago que não guarda nem treina."],
  },
  director_agent: {
    key: "director_agent",
    label: "Agente da direção",
    description: "Faz no CRM o que o diretor pede por voz ou texto",
    color: "teal",
    icon: "spark",
    audience: "director",
    fields: ["displayName", "tone", "length", "guidelines", "neverDo"],
    sections: ["identity", "personality", "instructions", "locks"],
    variables: [],
    locks: ["Ferramentas, permissões e gravação seguem as chaves atuais do Agente IA.", "Toda ação que grava pede aprovação quando a regra pede.", "Responde só com dados que o diretor pode ver."],
  },
};

export function isAgentFunctionKey(value: unknown): value is AgentFunctionKey {
  return typeof value === "string" && (AGENT_FUNCTION_KEYS as readonly string[]).includes(value);
}

/** Id do agente pronto de uma função: não é linha no banco, é o comportamento de hoje. */
export function readyAgentId(fn: AgentFunctionKey) {
  return `system:${fn}`;
}

export function parseReadyAgentId(id: string): AgentFunctionKey | null {
  const key = id.startsWith("system:") ? id.slice("system:".length) : "";
  return isAgentFunctionKey(key) ? key : null;
}
