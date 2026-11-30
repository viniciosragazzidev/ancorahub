/**
 * "Tentar reconectar" manual (30/11/2026): a direção ou a gestão religa daqui o WhatsApp de quem caiu, sem esperar o
 * vigia. Regras puras, sem I/O. Mesma prudência do vigia (src/features/whatsapp-autorreparo/decisao.ts): só `start`,
 * nunca `recover` (que apaga a autenticação e obriga QR novo), e só em sessão que já conectou antes.
 */
import type { SituacaoWhatsApp } from "./situacao";

/** Entre dois starts manuais do mesmo corretor. */
export const COOLDOWN_MANUAL_MS = 2 * 60_000;
/** Teto de starts por corretor por dia, somando vigia e manual. */
export const TETO_STARTS_DIA = 6;
/** Quantos corretores religar ao mesmo tempo quando são vários. */
export const CONCORRENCIA_RECONEXAO = 3;
/** Consultas depois do start, esperando o relay assentar (no total, uns 9 segundos). */
export const CONSULTAS_APOS_START = 3;
export const ESPERA_ENTRE_CONSULTAS_MS = 3_000;

const CONECTADO = new Set(["CONNECTED", "WORKING"]);
const FALHOU = new Set(["ERROR", "FAILED", "STOPPED", "DISCONNECTED"]);
const PEDE_QR = new Set(["SCAN_QR_CODE", "SCAN_QR"]);

export type ResultadoReconexao =
  | "reconectou"
  | "ja_conectado"
  | "conectando"
  | "pede_qr"
  | "precisa_qr"
  | "cooldown"
  | "limite"
  | "falhou"
  | "sem_relay"
  | "sem_sessao"
  | "sessao_apagada";

export type DecisaoManual =
  | { tipo: "start" }
  | { tipo: "sincronizar" }
  | { tipo: "parar"; resultado: Exclude<ResultadoReconexao, "reconectou">; liberaEm?: Date };

function normalizar(status: string | null | undefined) {
  return (status ?? "").trim().toUpperCase();
}

/**
 * O que fazer com o pedido manual de um corretor. `statusRelay` null: o relay não respondeu.
 * Ordem: situação no CRM, relay já conectado, relay pedindo QR, limites, e só então o start.
 */
export function decidirReconexaoManual(entrada: {
  situacao: SituacaoWhatsApp;
  temSessao: boolean;
  statusRelay: string | null;
  startsHoje: number;
  ultimoStartEm: Date | null;
  agora: Date;
}): DecisaoManual {
  if (entrada.situacao === "conectado") return { tipo: "parar", resultado: "ja_conectado" };
  if (entrada.situacao === "qr" || entrada.situacao === "nunca") return { tipo: "parar", resultado: "precisa_qr" };
  if (!entrada.temSessao) return { tipo: "parar", resultado: "sem_sessao" };
  if (entrada.statusRelay === null) return { tipo: "parar", resultado: "sem_relay" };
  const relay = normalizar(entrada.statusRelay);
  if (CONECTADO.has(relay)) return { tipo: "sincronizar" };
  if (PEDE_QR.has(relay)) return { tipo: "parar", resultado: "pede_qr" };
  if (!FALHOU.has(relay)) return { tipo: "parar", resultado: "conectando" };
  if (entrada.ultimoStartEm) {
    const liberaEm = new Date(entrada.ultimoStartEm.getTime() + COOLDOWN_MANUAL_MS);
    if (entrada.agora.getTime() < liberaEm.getTime()) return { tipo: "parar", resultado: "cooldown", liberaEm };
  }
  if (entrada.startsHoje >= TETO_STARTS_DIA) return { tipo: "parar", resultado: "limite" };
  return { tipo: "start" };
}

/** Lê o status do relay depois do start. null: ainda sem resposta. */
export function resultadoAposStart(statusRelay: string | null): "reconectou" | "pede_qr" | "falhou" | "conectando" {
  const relay = normalizar(statusRelay);
  if (CONECTADO.has(relay)) return "reconectou";
  if (PEDE_QR.has(relay)) return "pede_qr";
  if (FALHOU.has(relay)) return "falhou";
  return "conectando";
}

/** Recusa do start (409) com a sessão em outro estado: pedindo QR ou ainda subindo. */
export function resultadoDaRecusa(statusAtual: string | null | undefined): "pede_qr" | "conectando" | "falhou" {
  const relay = normalizar(statusAtual);
  if (PEDE_QR.has(relay) || relay === "WAITING_QR") return "pede_qr";
  if (relay === "STARTING" || relay === "INITIALIZING") return "conectando";
  if (CONECTADO.has(relay)) return "conectando";
  return "falhou";
}

/** Vale continuar consultando o relay depois do start? Só enquanto ele ainda está subindo. */
export function continuarConsultando(resultado: ReturnType<typeof resultadoAposStart>) {
  return resultado === "conectando";
}

function primeiroNome(nome: string) {
  return nome.trim().split(/\s+/)[0] || nome;
}

const hora = (data: Date) => new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(data);

/** Frase curta do resultado, para a linha e o aviso da tela. */
export function frasesDaReconexao(nome: string, resultado: ResultadoReconexao, liberaEm?: Date | string | null): string {
  const quem = primeiroNome(nome);
  switch (resultado) {
    case "reconectou": return `${quem} reconectou.`;
    case "ja_conectado": return `${quem} já estava conectado.`;
    case "conectando": return `${quem}: o WhatsApp está subindo. Confira em 1 minuto.`;
    case "pede_qr": return `${quem}: o WhatsApp pediu QR novo. Precisa escanear no celular.`;
    case "precisa_qr": return `${quem}: precisa escanear o QR no celular.`;
    case "cooldown": return `${quem}: já tentamos há pouco. Tente de novo${liberaEm ? ` às ${hora(new Date(liberaEm))}` : " em 2 minutos"}.`;
    case "limite": return `${quem}: chegou ao limite de ${TETO_STARTS_DIA} tentativas hoje.`;
    case "falhou": return `${quem}: não religou. O servidor do WhatsApp deu erro agora. Tente de novo em instantes.`;
    case "sessao_apagada": return `${quem}: a conexão dele não existe mais no servidor do WhatsApp. Só volta escaneando um QR novo no celular.`;
    case "sem_relay": return `${quem}: o servidor do WhatsApp não respondeu. Tente de novo em instantes.`;
    case "sem_sessao": return `${quem}: não tem sessão de WhatsApp salva. Precisa conectar pelo QR.`;
  }
}

/** Resultados que pedem o corretor no celular: a tela oferece o aviso. */
export function precisaDoCorretor(resultado: ResultadoReconexao) {
  return resultado === "pede_qr" || resultado === "precisa_qr" || resultado === "sem_sessao" || resultado === "sessao_apagada";
}

/** Resultados que tiram o corretor da lista "Sem WhatsApp agora". */
export function saiuDaLista(resultado: ResultadoReconexao) {
  return resultado === "reconectou" || resultado === "ja_conectado";
}
