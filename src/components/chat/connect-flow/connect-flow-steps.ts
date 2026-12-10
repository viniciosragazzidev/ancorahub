/**
 * Regras puras do fluxo guiado de conexão do WhatsApp (10/12/2026, artifact "Conectar WhatsApp: novo fluxo").
 * Antes de gerar: abertura → como funciona → 4 passos com a tela do WhatsApp → a Sasá pergunta se entendeu.
 * Depois de gerar, quem manda é o servidor: gerando, código/QR, venceu, conectado ou erro.
 */
import type { GuideDevice, GuidePlatform } from "@/components/chat/presence-guide/presence-guide-steps";

/** O que a pessoa está vendo antes de pedir o código (o navegador decide). */
export type ConnectStage = "intro" | "como" | "passo" | "pergunta" | "numero" | "live";
/** O que aparece na tela. */
export type ConnectView = "intro" | "como" | "passo" | "pergunta" | "numero" | "gerando" | "codigo" | "expirado" | "conectado" | "erro";
export type ConnectErrorKind = "unstable" | "cooldown" | "issue" | "timeout" | "failed" | "stalled";

export type ConnectFacts = {
  ready: boolean;
  phase: "idle" | "starting" | "qr" | "pairing" | "ready" | "error";
  qrCode: string | null;
  code: string | null;
  /** Segundos que o código ainda vale (null sem código). */
  codeSecondsLeft: number | null;
  /** A sessão foi recriada sozinha e o código mostrado morreu. */
  expired: boolean;
  cooldownSeconds: number;
  stalled: boolean;
  connectivity: "unreachable" | "unauthorized" | null;
  issue: string | null;
  /** O código não chegou em 45 s (o navegador percebe). */
  timedOut: boolean;
};

export const CONNECT_STEP_COUNT = 4;

export function connectView(stage: ConnectStage, device: GuideDevice, facts: ConnectFacts): { view: ConnectView; error: ConnectErrorKind | null } {
  if (facts.ready) return { view: "conectado", error: null };
  if (stage !== "live") return { view: stage, error: null };
  const mobile = device === "mobile";
  if (facts.connectivity) return { view: "erro", error: "unstable" };
  if (mobile) {
    if (facts.code && facts.codeSecondsLeft === 0) return { view: "expirado", error: null };
    if (!facts.code && facts.expired) return { view: "expirado", error: null };
    if (!facts.code && facts.cooldownSeconds > 0) return { view: "erro", error: "cooldown" };
    if (!facts.code && facts.issue) return { view: "erro", error: "issue" };
    if (!facts.code && facts.timedOut) return { view: "erro", error: "timeout" };
  }
  if (facts.phase === "error") return { view: "erro", error: "failed" };
  if (facts.stalled) return { view: "erro", error: "stalled" };
  if (facts.phase === "pairing") return { view: "codigo", error: null };
  if (mobile ? facts.code : facts.qrCode) return { view: "codigo", error: null };
  return { view: "gerando", error: null };
}

/** Barra do topo: 8 marcos (abertura 0, como 1, passos 2 a 5, pergunta 6, código 7, conectado 8). */
export function connectProgress(view: ConnectView, passo: number): number {
  const order: Record<ConnectView, number> = {
    intro: 0, como: 1, passo: 1 + passo, pergunta: 6, numero: 6, gerando: 7, codigo: 7, expirado: 7, erro: 7, conectado: 8,
  };
  return order[view] / 8;
}

/** A tela do WhatsApp desenhada no celular em cada passo (na pergunta, a última). */
export function phoneScene(view: ConnectView, passo: number): number {
  return view === "pergunta" ? 4 : Math.min(Math.max(passo, 1), CONNECT_STEP_COUNT);
}

export const CONNECT_COPY = {
  intro: {
    title: "Vamos conectar o seu WhatsApp.",
    sub: "Leva 1 minuto e você faz isso uma vez só. Antes, eu te mostro o caminho no celular.",
    benefits: ["Os leads chegam e você atende pelo seu WhatsApp.", "A IA te ajuda no atendimento.", "Fica conectado: não precisa repetir todo dia."],
    cta: "Começar",
    later: "Agora não",
  },
  como: {
    title: "São 3 partes. Eu mostro cada tela antes.",
    sub: "Deixe o celular na mão, com o WhatsApp instalado.",
    parts: (device: GuideDevice, platform: GuidePlatform) => [
      { title: "Abra o WhatsApp no celular", sub: "O mesmo que você usa todo dia." },
      { title: "Entre em Dispositivos conectados", sub: platform === "android" ? "Pelo menu ⋮, no topo da tela." : "Em Configurações, na barra de baixo." },
      device === "desktop"
        ? { title: "Leia o QR Code com a câmera", sub: "Ele aparece aqui, no final." }
        : { title: "Digite o código que eu gerar", sub: "8 letras e números. Vale 2 min 40 s." },
    ],
    cta: "Ver o passo a passo",
  },
  steps: (passo: number, device: GuideDevice, platform: GuidePlatform): [string, string] => {
    const android = platform === "android";
    switch (passo) {
      case 1: return android
        ? ["Abra o WhatsApp e toque nos 3 pontinhos ⋮ no topo.", "É a tela de Conversas, a primeira do app."]
        : ["Abra o WhatsApp e toque em Configurações, no canto de baixo.", "Fica na barra de baixo, à direita."];
      case 2: return ["Toque em Dispositivos conectados.", android ? "É a quarta opção do menu." : "Fica logo abaixo de Mensagens favoritas."];
      case 3: return ["Toque em Conectar dispositivo.", "Se o celular pedir, confirme com a digital ou a senha dele."];
      default: return device === "desktop"
        ? ["A câmera abre. Aponte para o QR Code que vai aparecer nesta tela.", "Eu só gero o QR quando você pedir, porque ele vence rápido."]
        : ["Embaixo da câmera, toque em Conectar com número de telefone.", "O WhatsApp pede um código de 8 letras e números. É ele que eu gero."];
    }
  },
  recap: (device: GuideDevice, platform: GuidePlatform) => [
    platform === "android" ? "Abrir o WhatsApp e tocar em ⋮" : "Abrir o WhatsApp e tocar em Configurações",
    "Tocar em Dispositivos conectados",
    "Tocar em Conectar dispositivo",
    device === "desktop" ? "Apontar a câmera para o QR Code" : "Tocar em Conectar com número de telefone",
  ],
  next: "Próximo",
  understood: "Entendi",
  back: "Voltar",
  again: "Ver de novo",
  pathAgain: "Ver o caminho de novo",
  question: (device: GuideDevice) => ({
    title: `Você entendeu o processo? Posso gerar ${device === "desktop" ? "o QR Code" : "o código"} ou quer ver de novo?`,
    sub: device === "desktop"
      ? "O QR Code vence em 1 minuto. Deixe a câmera do WhatsApp aberta antes de gerar."
      : "O código vale 2 min 40 s. Deixe o WhatsApp em Conectar com número de telefone antes de gerar.",
    cta: device === "desktop" ? "Gerar o QR Code" : "Gerar o código",
  }),
  phone: { title: "Qual é o número do WhatsApp deste celular?", sub: "O código só funciona com o número do WhatsApp que está neste celular.", label: "Número do WhatsApp com DDD" },
  generating: (device: GuideDevice) => ({
    title: device === "desktop" ? "Gerando o seu QR Code…" : "Gerando o seu código…",
    sub: device === "desktop" ? "Deixe a câmera do WhatsApp aberta." : "Deixe o WhatsApp aberto na tela do código.",
    label: device === "desktop" ? "Gerando o QR Code" : "Gerando o código",
    hint: "Leva até 10 segundos.",
    cta: "Gerando…",
  }),
  code: {
    desktop: { title: "Aponte a câmera do celular para este QR Code.", sub: "Quando conectar, eu aviso aqui." },
    mobile: { title: "Este é o seu código. Copie e cole no WhatsApp.", sub: "Ele entra na tela Conectar com número de telefone." },
    copied: { title: "Copiado! Agora cole no WhatsApp.", sub: "Abra o WhatsApp, toque no campo do código e cole." },
    copyBlocked: { title: "Não consegui copiar. Digite o código no WhatsApp.", sub: "São 8 letras e números, nesta ordem." },
    pairing: { title: "O WhatsApp aceitou. Estou terminando de conectar…", sub: "Não feche o WhatsApp no celular." },
    copiedLabel: "Código copiado",
    copy: "Copiar código",
    open: "Abrir o WhatsApp",
    waiting: "Esperando o WhatsApp…",
    finishing: "Terminando de conectar…",
    left: (clock: string) => `Vale por mais ${clock}`,
  },
  expired: (device: GuideDevice) => ({
    title: device === "desktop" ? "Esse QR Code venceu antes da leitura." : "Esse código venceu antes de entrar no WhatsApp.",
    sub: "Sem problema. Deixe o WhatsApp pronto e gere outro.",
    pill: "Venceu",
    cta: device === "desktop" ? "Gerar outro QR Code" : "Gerar outro código",
  }),
  connected: {
    title: "Pronto, seu WhatsApp está conectado!",
    sub: "Os leads já podem chegar para você.",
    done: (suffix: string | null) => [
      { title: "WhatsApp conectado", sub: suffix ? `Número com final ${suffix}` : "Pronto para receber leads", done: true },
      { title: "Leads chegam no seu WhatsApp", sub: "Você atende por aqui ou pelo celular", done: true },
      { title: "Confirmar presença no plantão", sub: "Um toque, na tela do plantão", done: false },
    ],
    next: "Próximo",
    cta: "Pronto",
  },
  errors: {
    title: (device: GuideDevice) => (device === "desktop" ? "Não consegui gerar o QR Code agora." : "Não consegui gerar o código agora."),
    unstable: { title: "O servidor do WhatsApp não está respondendo.", sub: "Pode ser a internet ou o servidor. Espere um pouco e tente de novo." },
    cooldown: { title: "Espere um pouquinho para eu pedir outro código.", sub: "O WhatsApp limita quantos códigos saem seguidos.", wait: (s: number) => `Aguarde ${s}s` },
    timeout: { sub: "O WhatsApp demorou para liberar. Tente de novo." },
    failed: { title: "O WhatsApp não completou a conexão.", sub: "Confira se é o WhatsApp deste celular e gere outro." },
    stalled: { title: "Está demorando mais que o normal.", sub: "Deixe o WhatsApp aberto. Se nada mudar, gere outro." },
    defaultSub: "O servidor do WhatsApp não respondeu a tempo.",
    keepTitle: "O que continua valendo",
    keep: "O caminho no celular está certo. Deixe o WhatsApp aberto em Conectar dispositivo e tente de novo.",
    retry: "Tentar de novo",
  },
  close: "Fechar",
  progressLabel: "Progresso",
  count: (passo: number) => `Passo ${passo} de ${CONNECT_STEP_COUNT}`,
} as const;
