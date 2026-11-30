/**
 * "Avisar para conectar" também pelo WhatsApp da empresa (30/11/2026): regras puras, sem I/O.
 * O aviso no app (com push) continua; a mensagem sai pelo número WAHA da empresa, o único canal para a equipe
 * desde 26/11 (nunca a Meta). Mesma janela idempotente do aviso no app: quem já foi avisado não recebe de novo.
 */

/** Como a mensagem de WhatsApp de um corretor terminou. */
export type CanalWhatsAppAviso = "enviado" | "na_fila" | "sem_telefone" | "sem_numero_empresa" | "falhou";

/** O número da empresa, como a tela mostra: os 4 últimos dígitos e se pode mandar agora. */
export type NumeroEmpresaAviso = { final: string | null; conectado: boolean } | null;

/** Propósito da mensagem no outbox (fora do catálogo de avisos: texto livre, sem interruptor próprio). */
export const PROPOSITO_AVISO_RECONEXAO = "whatsappReconnectNotice";

export function primeiroNome(nome: string | null | undefined) {
  const limpo = String(nome ?? "").trim();
  return limpo.split(/\s+/)[0] || "tudo bem";
}

/** Os 4 últimos dígitos de um telefone, ou null quando não há número. */
export function finalDoTelefone(telefone: string | null | undefined) {
  const digitos = String(telefone ?? "").replace(/\D/g, "");
  return digitos.length >= 4 ? digitos.slice(-4) : null;
}

/** A mensagem aprovada pelo diretor (30/11), com o link direto para Configurações › WhatsApp quando houver. */
export function mensagemWhatsAppReconexao(nome: string | null | undefined, baseUrl: string | null) {
  const texto = `Oi, ${primeiroNome(nome)}! Seu WhatsApp caiu do CRM. Abra o CRM em Configurações › WhatsApp e escaneie o QR para voltar a receber leads.`;
  const base = baseUrl?.trim().replace(/\/$/, "");
  return base ? `${texto}\n\n${base}/settings?tab=whatsapp` : texto;
}

/** A chave do WhatsApp deriva da chave do app: a mesma janela vale para os dois canais. */
export function chaveWhatsAppDoAviso(chaveApp: string) {
  return `${chaveApp}:whatsapp`;
}

/** Por onde o aviso vai, dito antes de enviar (confirmação). */
export function canalDoAviso(numero: NumeroEmpresaAviso) {
  if (!numero) return "pelo app e pelo celular. Não há WhatsApp da empresa cadastrado, então não sai mensagem de WhatsApp.";
  const final = numero.final ? ` (final ${numero.final})` : "";
  if (!numero.conectado) return `pelo app e pelo WhatsApp da empresa${final}. O número da empresa está desconectado agora: a mensagem sai quando ele voltar.`;
  return `pelo app e pelo WhatsApp da empresa${final}.`;
}

const ROTULO: Record<CanalWhatsAppAviso, string> = {
  enviado: "pelo WhatsApp e pelo app",
  na_fila: "pelo app, e o WhatsApp sai quando o número da empresa voltar",
  sem_telefone: "só pelo app (sem telefone)",
  sem_numero_empresa: "só pelo app (sem WhatsApp da empresa)",
  falhou: "só pelo app (o WhatsApp falhou)",
};

const ORDEM: readonly CanalWhatsAppAviso[] = ["enviado", "na_fila", "sem_telefone", "sem_numero_empresa", "falhou"];

/** "Avisados 4: 3 pelo WhatsApp e pelo app, 1 só pelo app (sem telefone)." e quem já tinha sido avisado há pouco. */
export function resumoDoAviso(canais: readonly CanalWhatsAppAviso[], jaAvisados = 0) {
  const partes: string[] = [];
  if (canais.length === 1) {
    partes.push(`Avisado ${ROTULO[canais[0]]}.`);
  } else if (canais.length) {
    const contagem = ORDEM.map((canal) => [canal, canais.filter((item) => item === canal).length] as const).filter(([, total]) => total > 0);
    const detalhe = contagem.length === 1 && contagem[0][0] === "enviado"
      ? "todos pelo WhatsApp e pelo app"
      : contagem.map(([canal, total]) => `${total} ${ROTULO[canal]}`).join(", ");
    partes.push(`Avisados ${canais.length}: ${detalhe}.`);
  }
  if (jaAvisados) partes.push(`${jaAvisados} já ${jaAvisados === 1 ? "tinha sido avisado" : "tinham sido avisados"} há pouco.`);
  if (!partes.length) return "Ninguém para avisar.";
  return partes.join(" ");
}
