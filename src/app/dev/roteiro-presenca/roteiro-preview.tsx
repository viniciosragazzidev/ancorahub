"use client";

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import { AssistantAvatar } from "@/components/chat/assistant-avatar";
import { cn } from "@/utils/core/cn";

import styles from "./roteiro.module.css";

/**
 * Protótipo do roteiro guiado "conectar o WhatsApp e confirmar presença" (plano 2026-11-09, só em dev).
 * Tudo aqui é simulado: código, conexão e confirmação. As perguntas em aberto do plano (§ 8) seguem a opção
 * recomendada e aparecem na tela como "Suposição (Pn)".
 */

type Device = "celular" | "computador";
type Mode = "online" | "presencial";
type Platform = "android" | "iphone";
type Step = "cartao" | "retomar" | "boasvindas" | "numero" | "codigo" | "caminho" | "esperando" | "conectado" | "confirmar" | "pronto" | "fim";
type ErrorKind = "expirado" | "espera" | "recusado" | "demorando" | "naoabriu" | "copia" | "instavel" | "desconectou" | "antes" | "atrasado" | "semnet";

const CODE = "K7QM2XPD";
const PHONE = "(21) 98765-4321";
const DUTY = { name: "Plantão Barra · Manhã", branch: "Unidade Barra", start: "09:00", end: "13:00", opensAt: "08:30", confirmedAt: "09:12" };
const ease = [0.16, 1, 0.3, 1] as const;

const STEPS: { id: Step; label: string }[] = [
  { id: "cartao", label: "0. Cartão" },
  { id: "boasvindas", label: "1. Boas-vindas" },
  { id: "numero", label: "1b. Número" },
  { id: "codigo", label: "2. Código" },
  { id: "caminho", label: "3. Caminho" },
  { id: "esperando", label: "4. Colar / esperando" },
  { id: "conectado", label: "5. Conectado" },
  { id: "confirmar", label: "6. Confirmar" },
  { id: "pronto", label: "7. Pronto" },
  { id: "retomar", label: "Retomar" },
];

type ErrorDef = { label: string; step: Step; title: string; sub?: string; cta: string; next: Step | "same"; art?: "code" | "bigcode" | "clock" | "none"; assume?: string };
const ERRORS: Record<ErrorKind, ErrorDef> = {
  expirado: { label: "Código venceu", step: "codigo", title: "Esse código venceu. Já fiz outro para você.", sub: "É só copiar de novo e colar no WhatsApp.", cta: "Copiar o novo código", next: "codigo", art: "code" },
  espera: { label: "Muitos pedidos", step: "codigo", title: "Espere um pouquinho para eu pedir outro código.", sub: "O WhatsApp limita quantos códigos saem seguidos.", cta: "Gerar outro código", next: "codigo", art: "clock" },
  recusado: { label: "Número errado", step: "esperando", title: "O WhatsApp não aceitou o código.", sub: `O número precisa ser o do WhatsApp deste celular. Hoje está ${PHONE}.`, cta: "Corrigir o número", next: "numero" },
  demorando: { label: "Demorando", step: "esperando", title: "Está demorando. Deixe o WhatsApp aberto mais um pouco.", sub: "Se o WhatsApp já mostra o aparelho conectado, espere. Se não, peça outro código.", cta: "Gerar outro código", next: "codigo" },
  naoabriu: { label: "WhatsApp não abriu", step: "caminho", title: "Não abriu? Abra o WhatsApp pelo ícone na tela do celular.", sub: "Depois volte aqui, eu fico esperando.", cta: "Já abri", next: "esperando" },
  copia: { label: "Cópia bloqueada", step: "codigo", title: "Não consegui copiar. Anote o código:", sub: "Você vai digitar ele no WhatsApp.", cta: "Anotei", next: "caminho", art: "bigcode" },
  instavel: { label: "WhatsApp instável", step: "esperando", title: "O WhatsApp está instável agora. Pode confirmar sua presença mesmo assim.", sub: "Quando ele voltar, peço para você conectar.", cta: "Confirmar presença", next: "pronto" },
  desconectou: { label: "Desconectou no meio", step: "confirmar", title: "Seu WhatsApp desconectou. Vamos conectar de novo, é rápido.", cta: "Gerar meu código", next: "codigo" },
  antes: { label: "Antes da janela", step: "confirmar", title: `A confirmação abre às ${DUTY.opensAt}.`, sub: "Seu WhatsApp já está conectado. Volte nesse horário e confirme com um toque.", cta: "Fechar", next: "retomar", assume: "Suposição (P9): dá para conectar antes da janela abrir" },
  atrasado: { label: "Passou de 1 hora", step: "confirmar", title: "Passou de 1 hora do início. Agora só o seu supervisor libera você.", sub: "Seu WhatsApp ficou conectado e vale para os próximos plantões.", cta: "Fechar", next: "cartao" },
  semnet: { label: "Sem internet", step: "esperando", title: "Sem internet. Assim que voltar, eu continuo daqui.", cta: "Tentar de novo", next: "same" },
};

const PATH: Record<Platform, string[]> = {
  android: ["Abra o WhatsApp e toque nos três pontinhos, em cima.", "Toque em Dispositivos conectados.", "Toque em Conectar dispositivo.", "Embaixo, toque em Conectar com número de telefone e cole o código."],
  iphone: ["Abra o WhatsApp e toque em Configurações, embaixo.", "Toque em Dispositivos conectados.", "Toque em Conectar dispositivo.", "Embaixo, toque em Conectar com número de telefone e cole o código."],
};

function readParams() {
  if (typeof window === "undefined") return new URLSearchParams();
  return new URLSearchParams(window.location.search);
}

export function RoteiroPresencaPreview() {
  const [device, setDevice] = React.useState<Device>("celular");
  const [mode, setMode] = React.useState<Mode>("online");
  const [step, setStep] = React.useState<Step>("cartao");
  const [error, setError] = React.useState<ErrorKind | null>(null);
  const [bare, setBare] = React.useState(false);
  const [assume, setAssume] = React.useState(true);
  const [platform, setPlatform] = React.useState<Platform>("android");
  const [scene, setScene] = React.useState(0);
  const [sheet, setSheet] = React.useState<"ajuda" | "sair" | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [generating, setGenerating] = React.useState(false);
  const [useCode, setUseCode] = React.useState(false);
  const [phone, setPhone] = React.useState("");
  const [cooldown, setCooldown] = React.useState(24);
  // Em fluxo (o usuário tocou nos botões): passos automáticos rodam. Aberto por parâmetro (prints): fica parado.
  const flowing = React.useRef(false);

  React.useEffect(() => {
    const p = readParams();
    /* eslint-disable react-hooks/set-state-in-effect -- lê a URL uma vez, só no protótipo */
    if (p.get("aparelho") === "computador") setDevice("computador");
    if (p.get("modo") === "presencial") setMode("presencial");
    const passo = p.get("passo") as Step | null;
    if (passo) setStep(passo);
    const erro = p.get("erro") as ErrorKind | null;
    if (erro && erro in ERRORS) { setError(erro); setStep(ERRORS[erro].step); }
    if (p.get("limpo") === "1") setBare(true);
    if (p.get("suposicoes") === "0") setAssume(false);
    if (p.get("plataforma") === "iphone") setPlatform("iphone");
    const cena = Number(p.get("cena"));
    if (cena >= 0 && cena <= 3) setScene(cena);
    if (p.get("copiado") === "1") setCopied(true);
    if (p.get("codigo") === "1") setUseCode(true);
    if (p.get("folha") === "ajuda" || p.get("folha") === "sair") setSheet(p.get("folha") as "ajuda" | "sair");
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const desktop = device === "computador";
  // No computador, código + caminho + espera são uma tela só.
  const shownStep: Step = desktop && (step === "caminho" || step === "esperando") ? "codigo" : step;

  const go = React.useCallback((next: Step) => {
    flowing.current = true;
    setError(null);
    setSheet(null);
    if (next === "codigo") { setCopied(false); setGenerating(true); window.setTimeout(() => setGenerating(false), 900); }
    if (next === "caminho") setScene(0);
    setStep(next);
  }, []);

  // Passos automáticos (só quando o usuário está navegando pelo fluxo).
  React.useEffect(() => {
    if (!flowing.current || error) return;
    if (shownStep === "conectado") {
      const t = window.setTimeout(() => go("confirmar"), 1_800);
      return () => window.clearTimeout(t);
    }
    if (step === "esperando" && !desktop) {
      const t = window.setTimeout(() => go("conectado"), 4_000);
      return () => window.clearTimeout(t);
    }
    if (desktop && shownStep === "codigo" && !generating) {
      const t = window.setTimeout(() => go("conectado"), 6_000);
      return () => window.clearTimeout(t);
    }
  }, [shownStep, step, desktop, error, generating, go]);

  React.useEffect(() => {
    if (!copied || !flowing.current || error || desktop) return;
    const t = window.setTimeout(() => go("caminho"), 900);
    return () => window.clearTimeout(t);
  }, [copied, error, desktop, go]);

  React.useEffect(() => {
    if (error !== "espera") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- contagem do protótipo
    setCooldown(24);
    const t = window.setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1_000);
    return () => window.clearInterval(t);
  }, [error]);

  async function copy() {
    flowing.current = true;
    await navigator.clipboard?.writeText(CODE).catch(() => undefined);
    if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(20);
    setCopied(true);
  }

  const lesson = (
    <Lesson
      step={shownStep}
      device={device}
      mode={mode}
      error={error}
      platform={platform}
      scene={scene}
      copied={copied}
      generating={generating}
      useCode={useCode}
      phone={phone}
      cooldown={cooldown}
      sheet={sheet}
      onPhone={setPhone}
      onPlatform={setPlatform}
      onScene={setScene}
      onCopy={() => void copy()}
      onUseCode={() => setUseCode((v) => !v)}
      onSheet={setSheet}
      go={go}
      onErrorCta={() => {
        if (!error) return;
        const def = ERRORS[error];
        if (def.next === "same") { setError(null); return; }
        go(def.next);
        if (error === "expirado" || error === "espera") window.setTimeout(() => void copy(), 950);
      }}
    />
  );

  const device$ = desktop ? (
    <div className={bare ? styles.bareDesktop : styles.desktopFrame}>
      {bare ? null : <div className={styles.desktopBar}><span className={styles.desktopDot} /><span className={styles.desktopDot} /><span className={styles.desktopDot} /><span className={styles.desktopUrl}>crm.ancorasaude.cloud/plantoes/agora</span></div>}
      <div className={styles.desktopBody} style={bare ? { position: "absolute", inset: 0 } : undefined}>
        <DesktopBackdrop />
        {step === "cartao" || step === "retomar" || step === "fim" ? null : <div className={styles.desktopScrim} />}
        <div className={styles.desktopPanel}>{lesson}</div>
      </div>
    </div>
  ) : (
    <div className={bare ? styles.bare : styles.phoneFrame}>
      <div className={styles.phoneScreen}>{lesson}</div>
    </div>
  );

  return (
    <div className={cn("arc-venancor", styles.root, !assume && styles.assumeHidden)}>
      {bare ? device$ : (
        <div className={styles.page}>
          <aside className={styles.panel} aria-label="Controles do protótipo">
            <div>
              <div className={styles.panelTitle}>Roteiro de presença · protótipo</div>
              <p className={styles.panelHint}>Dados falsos. Navegue pelos botões do próprio roteiro ou pule para uma etapa ou erro abaixo. No fluxo, a conexão é simulada sozinha depois de alguns segundos.</p>
            </div>
            <Group label="Aparelho">
              <Chip on={device === "celular"} onClick={() => setDevice("celular")}>Celular</Chip>
              <Chip on={device === "computador"} onClick={() => setDevice("computador")}>Computador</Chip>
            </Group>
            <Group label="Plantão">
              <Chip on={mode === "online"} onClick={() => setMode("online")}>Online</Chip>
              <Chip on={mode === "presencial"} onClick={() => setMode("presencial")}>Presencial</Chip>
            </Group>
            <Group label="Etapa">
              {STEPS.map((s) => <Chip key={s.id} on={step === s.id && !error} onClick={() => { flowing.current = false; setError(null); setSheet(null); setStep(s.id); }}>{s.label}</Chip>)}
            </Group>
            <Group label="Erros">
              {(Object.keys(ERRORS) as ErrorKind[]).map((k) => <Chip key={k} on={error === k} onClick={() => { flowing.current = false; setSheet(null); setError(k); setStep(ERRORS[k].step); }}>{ERRORS[k].label}</Chip>)}
            </Group>
            <Group label="Simular">
              <Chip on={false} onClick={() => go("conectado")}>WhatsApp conectou</Chip>
              <Chip on={sheet === "ajuda"} onClick={() => setSheet(sheet === "ajuda" ? null : "ajuda")}>Precisa de ajuda?</Chip>
              <Chip on={sheet === "sair"} onClick={() => setSheet(sheet === "sair" ? null : "sair")}>Tocar no ✕</Chip>
            </Group>
            <Group label="Suposições">
              <Chip on={assume} onClick={() => setAssume((v) => !v)}>{assume ? "Mostrando" : "Escondidas"}</Chip>
            </Group>
            <span className={styles.assume}>Suposição (P1): visual Lite do corretor</span>
          </aside>
          <div className={styles.stage}>{device$}</div>
        </div>
      )}
    </div>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className={styles.panelGroup}><span className={styles.panelLabel}>{label}</span><div className={styles.chips}>{children}</div></div>;
}
function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" className={styles.chip} aria-pressed={on} onClick={onClick}>{children}</button>;
}

/* ---------------------------------------------------------------- roteiro */

type LessonProps = {
  step: Step; device: Device; mode: Mode; error: ErrorKind | null; platform: Platform; scene: number; copied: boolean; generating: boolean;
  useCode: boolean; phone: string; cooldown: number; sheet: "ajuda" | "sair" | null;
  onPhone: (v: string) => void; onPlatform: (p: Platform) => void; onScene: (n: number) => void; onCopy: () => void; onUseCode: () => void;
  onSheet: (s: "ajuda" | "sair" | null) => void; go: (s: Step) => void; onErrorCta: () => void;
};

function progressOf(step: Step, desktop: boolean): { at: number; total: number } {
  if (desktop) {
    const map: Partial<Record<Step, number>> = { boasvindas: 1, numero: 1, codigo: 2, conectado: 3, confirmar: 4, pronto: 4 };
    return { at: map[step] ?? 1, total: 4 };
  }
  const map: Partial<Record<Step, number>> = { boasvindas: 1, numero: 1, codigo: 2, caminho: 3, esperando: 4, conectado: 5, confirmar: 6, pronto: 6 };
  return { at: map[step] ?? 1, total: 6 };
}

function Lesson(props: LessonProps) {
  const { step, device, mode, error, sheet, go } = props;
  const reduce = useReducedMotion();
  const desktop = device === "computador";

  if (step === "cartao" || step === "retomar" || step === "fim") {
    return (
      <>
        <Home step={step} mode={mode} onOpen={() => go(step === "retomar" ? "caminho" : "boasvindas")} />
      </>
    );
  }

  const { at, total } = progressOf(step, desktop);
  const fill = step === "pronto" ? 1 : (at - 0.5) / total;
  const def = error ? ERRORS[error] : null;
  const scene = def ? <ErrorScene def={def} kind={error!} cooldown={props.cooldown} /> : <StepScene {...props} />;
  const cta = def ? (
    <button type="button" className={styles.cta} disabled={error === "espera" && props.cooldown > 0} onClick={props.onErrorCta}>
      {error === "espera" && props.cooldown > 0 ? `Aguarde ${props.cooldown} s` : def.cta}
    </button>
  ) : <StepCta {...props} />;

  return (
    <div className={styles.lesson}>
      <div className={styles.top}>
        <button type="button" className={styles.close} aria-label="Sair do roteiro" onClick={() => props.onSheet("sair")}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </button>
        <div className={styles.track} role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={at} aria-label={`Passo ${at} de ${total}`}>
          <motion.div className={styles.fill} initial={false} animate={{ scaleX: fill }} transition={reduce ? { duration: 0 } : { duration: 0.45, ease }} />
        </div>
        <span className={styles.count}>{at} de {total}</span>
      </div>

      <div className={styles.body}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`${step}-${error ?? ""}-${props.useCode}`}
            className={styles.scene}
            initial={reduce ? { opacity: 0 } : { opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, x: -12 }}
            transition={{ duration: 0.24, ease }}
          >
            {scene}
          </motion.div>
        </AnimatePresence>
      </div>

      <div className={styles.foot}>
        {cta}
        <button type="button" className={styles.help} onClick={() => props.onSheet("ajuda")}>Precisa de ajuda?</button>
      </div>

      <Sheet open={sheet} onClose={() => props.onSheet(null)} onExit={() => go("retomar")} />
    </div>
  );
}

function Say({ title, sub, state = "idle", celebrate = false }: { title: string; sub?: React.ReactNode; state?: "idle" | "working" | "waiting"; celebrate?: boolean }) {
  const reduce = useReducedMotion();
  return (
    <div className={styles.say}>
      <motion.span
        className={styles.mascot}
        initial={reduce || !celebrate ? false : { scale: 0.6, rotate: -8 }}
        animate={{ scale: 1, rotate: 0 }}
        transition={{ type: "spring", visualDuration: 0.45, bounce: 0.3 }}
      >
        <AssistantAvatar shape="onigiri" hue={28} size={52} state={state} />
      </motion.span>
      <span className={styles.sayText}>
        <span className={styles.sayTitle} aria-live="polite">{title}</span>
        {sub ? <span className={styles.saySub}>{sub}</span> : null}
      </span>
    </div>
  );
}

function Assume({ children }: { children: React.ReactNode }) {
  return <span className={styles.assume}>{children}</span>;
}

function StepScene(props: LessonProps) {
  const { step, device, mode, platform, scene, copied, generating, useCode } = props;
  const desktop = device === "computador";

  switch (step) {
    case "boasvindas":
      return (
        <>
          <Say title="Para receber leads hoje, conecte seu WhatsApp." sub="Leva 1 minuto e não precisa baixar nada." />
          <div className={styles.art}><WelcomeArt /></div>
          <div className={styles.benefits}>
            {["Os leads chegam e você atende pelo seu WhatsApp.", "A IA te ajuda no atendimento.", "Depois é só confirmar sua presença."].map((b) => (
              <div key={b} className={styles.benefit}><span className={styles.benefitIcon}><Check size={14} /></span><span>{b}</span></div>
            ))}
          </div>
          <div className={styles.privacy}>
            <Lock />
            <span><strong>Suas conversas pessoais são só suas</strong>Ninguém lê nem salva. Só as conversas com os seus leads e clientes ficam no sistema.</span>
          </div>
          <Assume>Suposição (P5): barra de progresso com as cores do Lite</Assume>
        </>
      );
    case "numero":
      return (
        <>
          <Say title="Qual é o número do WhatsApp deste celular?" sub="É nele que você vai receber os leads." />
          <label className={styles.field}>
            <span className={styles.fieldPrefix}>+55</span>
            <input className={styles.fieldInput} inputMode="numeric" placeholder="(21) 98765-4321" value={props.phone} onChange={(e) => props.onPhone(e.target.value.replace(/[^\d() -]/g, ""))} aria-label="Número do WhatsApp com DDD" />
          </label>
          <p className={styles.caption}>Só aparece se o número não estiver no seu cadastro.</p>
        </>
      );
    case "codigo":
      if (desktop) {
        return (
          <>
            <Say title={useCode ? "Digite este código no WhatsApp do celular." : "Aponte a câmera do WhatsApp para este código."} sub="Faça no celular e deixe esta tela aberta. Eu aviso quando conectar." state="working" />
            <div className={styles.art} style={{ gridTemplateColumns: "auto 1fr", alignItems: "center", gap: 24, justifyItems: "start" }}>
              {useCode ? <Tiles code={CODE} big /> : <FakeQr />}
              <ol className={styles.list}>
                {(useCode ? PATH[platform] : [...PATH[platform].slice(0, 3), "Aponte a câmera para o código ao lado."]).map((t, i) => (
                  <li key={t} className={styles.listItem} data-on={i === 0}><span className={styles.listNum}>{i + 1}</span>{t}</li>
                ))}
              </ol>
            </div>
            <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 12 }}>
              <span className={styles.panelLabel}>Seu celular é</span>
              <PlatformSwitch value={platform} onChange={props.onPlatform} />
            </div>
            <div style={{ display: "flex", justifyContent: "center", gap: 10, alignItems: "center" }}><WaitDots /><span className={styles.caption}>Esperando o celular…</span></div>
            <Assume>Suposição (P6): no computador abre no QR Code</Assume>
          </>
        );
      }
      return (
        <>
          <Say title={generating ? "Estou gerando o seu código…" : copied ? "Copiado! Agora vamos ao WhatsApp." : "Este é o seu código. Toque para copiar."} sub={generating ? undefined : "Você vai colar ele dentro do WhatsApp."} state={generating ? "working" : "idle"} />
          <div className={styles.art}>
            {generating ? <div className={styles.tiles}>{Array.from({ length: 8 }).map((_, i) => <motion.span key={i} className={styles.skeletonTile} animate={{ opacity: [0.5, 1, 0.5] }} transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.08 }} />)}</div> : <Tiles code={CODE} ok={copied} />}
            <span className={styles.copied}>{copied ? <><Check size={16} /> Código copiado</> : null}</span>
          </div>
          <Assume>Suposição (P8): sem relógio de validade; o código novo sai sozinho</Assume>
        </>
      );
    case "caminho":
      return (
        <>
          <Say title="No WhatsApp, você vai tocar em 4 lugares. Veja:" sub={<>Toque {scene + 1} de 4</>} />
          <div className={styles.art}>
            <PhoneMock platform={platform} scene={scene} />
            <p className={styles.caption}><strong>{scene + 1}.</strong> {PATH[platform][scene]}</p>
            <div className={styles.mockSteps} aria-hidden="true">{[0, 1, 2, 3].map((i) => <span key={i} className={styles.mockStep} data-on={i === scene} />)}</div>
            <PlatformSwitch value={platform} onChange={props.onPlatform} />
          </div>
          <Assume>Suposição (P3): ilustração com o verde do WhatsApp</Assume>
          <Assume>A verificar (P11): &quot;Apareceu uma notificação do WhatsApp? Toque nela.&quot;</Assume>
        </>
      );
    case "esperando":
      return (
        <>
          <Say title="Colou o código no WhatsApp? Estou esperando a confirmação." sub="Pode deixar esta tela aberta. Assim que conectar, eu sigo sozinho." state="working" />
          <div className={styles.art}>
            <div className={styles.mock}>
              <div className={styles.mockTop}><span className={styles.mockBrand}><WaIcon /> WhatsApp</span></div>
              <p className={styles.caption} style={{ margin: "28px auto 16px" }}>Digite o código</p>
              <Tiles code={CODE} small />
            </div>
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}><WaitDots /><span className={styles.caption}>Esperando o WhatsApp…</span></div>
          </div>
        </>
      );
    case "conectado":
      return (
        <>
          <Say title="Pronto, seu WhatsApp está conectado!" sub="Agora falta só confirmar sua presença." celebrate />
          <div className={styles.art}><BigCheck /></div>
          <Assume>Suposição (P2): comemoração sem confete, mola leve</Assume>
        </>
      );
    case "confirmar":
      return (
        <>
          <Say title={mode === "presencial" ? "Agora tire uma foto do local do plantão." : "Agora é só confirmar sua presença."} sub={mode === "presencial" ? "O diretor vê a foto e libera você." : "Um toque e os leads deste plantão podem chegar."} />
          <DutyCard mode={mode} />
          <Assume>Suposição (P7): confirmar é um toque, não automático</Assume>
        </>
      );
    case "pronto":
      return mode === "presencial" ? (
        <>
          <Say title="Foto enviada!" sub="Agora o diretor valida e libera você. Até lá você fica pausado, sem receber leads." celebrate />
          <div className={styles.art}><BigCheck /><span className={styles.dutyPill}><WaitDots /> Aguardando o diretor liberar</span></div>
          <Assume>Suposição (P4): só vibração, sem som</Assume>
        </>
      ) : (
        <>
          <Say title={`Presença confirmada às ${DUTY.confirmedAt}.`} sub="Os leads deste plantão já podem chegar para você." celebrate />
          <div className={styles.art}><BigCheck /></div>
          <DutyCard mode={mode} done />
          <Assume>Suposição (P4): só vibração, sem som</Assume>
        </>
      );
    default:
      return null;
  }
}

function StepCta(props: LessonProps) {
  const { step, device, mode, scene, copied, generating, go } = props;
  const desktop = device === "computador";
  switch (step) {
    case "boasvindas":
      return <button type="button" className={styles.cta} onClick={() => go("codigo")}>Vamos lá</button>;
    case "numero":
      return <button type="button" className={styles.cta} disabled={props.phone.replace(/\D/g, "").length < 10} onClick={() => go("codigo")}>Continuar</button>;
    case "codigo":
      if (desktop) return <button type="button" className={styles.link} onClick={props.onUseCode}>{props.useCode ? "Prefiro ler o QR Code" : "Prefiro usar um código"}</button>;
      return <button type="button" className={styles.cta} disabled={generating} onClick={copied ? () => go("caminho") : props.onCopy}>{copied ? "Continuar" : <><CopyIcon /> Copiar código</>}</button>;
    case "caminho":
      return scene < 3
        ? <button type="button" className={styles.cta} onClick={() => props.onScene(scene + 1)}>Próximo toque</button>
        : <button type="button" className={styles.cta} data-tone="whatsapp" onClick={() => go("esperando")}><WaIcon light /> Entendi, abrir o WhatsApp</button>;
    case "esperando":
      return <button type="button" className={styles.cta} data-tone="whatsapp" onClick={() => go("esperando")}><WaIcon light /> Abrir o WhatsApp de novo</button>;
    case "conectado":
      return <button type="button" className={styles.cta} disabled>Seguindo…</button>;
    case "confirmar":
      return <button type="button" className={styles.cta} onClick={() => { if ("vibrate" in navigator) navigator.vibrate?.(30); go("pronto"); }}>{mode === "presencial" ? <><CameraIcon /> Tirar foto do local</> : "Confirmar presença"}</button>;
    case "pronto":
      return <button type="button" className={styles.cta} onClick={() => go("fim")}>Ir para o Plantão</button>;
    default:
      return null;
  }
}

function ErrorScene({ def, kind, cooldown }: { def: ErrorDef; kind: ErrorKind; cooldown: number }) {
  return (
    <>
      <Say title={def.title} sub={def.sub} state="waiting" />
      <div className={styles.art}>
        {def.art === "code" ? <Tiles code="P4RT9WQZ" /> : def.art === "bigcode" ? <Tiles code={CODE} big /> : def.art === "clock" ? (
          <span className={styles.checkBig} style={{ background: "var(--surface-muted)", color: "var(--foreground)", fontSize: 28, fontWeight: 500, fontVariantNumeric: "tabular-nums" }}>{cooldown}s</span>
        ) : kind === "antes" || kind === "atrasado" ? <DutyCard mode="online" /> : <ErrorArt />}
      </div>
      {def.assume ? <Assume>{def.assume}</Assume> : null}
    </>
  );
}

/* ---------------------------------------------------------------- peças */

function Tiles({ code, ok = false, big = false, small = false }: { code: string; ok?: boolean; big?: boolean; small?: boolean }) {
  const reduce = useReducedMotion();
  const chars = code.split("");
  const tile = (c: string, i: number) => (
    <motion.span
      key={i}
      className={styles.tile}
      data-ok={ok}
      style={small ? { width: 18, height: 26, fontSize: 12, borderRadius: 6 } : undefined}
      initial={reduce ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0, scale: ok && !reduce ? [1, 1.08, 1] : 1 }}
      transition={{ delay: reduce ? 0 : ok ? i * 0.03 : 0.05 + i * 0.05, duration: 0.24, ease }}
    >
      {c}
    </motion.span>
  );
  return (
    <div className={cn(styles.tiles, big && styles.tilesBig)} aria-label={`Código ${code.slice(0, 4)} ${code.slice(4)}`} style={small ? { gap: 3 } : undefined}>
      {chars.slice(0, 4).map(tile)}
      <span className={styles.tileDash} aria-hidden="true" style={small ? { width: 4 } : undefined} />
      {chars.slice(4).map((c, i) => tile(c, i + 4))}
    </div>
  );
}

function Tap({ style }: { style: React.CSSProperties }) {
  const reduce = useReducedMotion();
  return (
    <>
      <span className={styles.tapDot} style={{ ...style, transform: "translate(7px, 7px)" }} />
      {reduce ? null : (
        <motion.span className={styles.tap} style={style} initial={{ scale: 0.5, opacity: 1 }} animate={{ scale: 1.7, opacity: 0 }} transition={{ duration: 1, repeat: Infinity, ease: "easeOut" }} />
      )}
    </>
  );
}

function PhoneMock({ platform, scene }: { platform: Platform; scene: number }) {
  const reduce = useReducedMotion();
  return (
    <div className={styles.mock} aria-hidden="true">
      <div className={styles.mockTop}>
        <span className={styles.mockBrand}><WaIcon /> WhatsApp</span>
        <span className={styles.mockDots}>
          ⋮
          {scene === 0 && platform === "android" ? <Tap style={{ left: 1, top: 1 }} /> : null}
        </span>
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={`${platform}-${scene}`} initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={reduce ? undefined : { opacity: 0, y: -8 }} transition={{ duration: 0.22, ease }}>
          {scene === 0 ? (
            <>
              {[0, 1, 2, 3, 4].map((i) => <div key={i} className={styles.mockLine} style={{ opacity: 1 - i * 0.12 }} />)}
              {platform === "iphone" ? (
                <div style={{ position: "absolute", left: 10, right: 10, bottom: 10, display: "flex", justifyContent: "space-around", alignItems: "center", height: 40, borderTop: "1px solid var(--border)" }}>
                  {[0, 1, 2, 3].map((i) => <span key={i} style={{ position: "relative", width: 22, height: 22, borderRadius: 9999, background: i === 3 ? "var(--wa-soft)" : "var(--surface-muted)", outline: i === 3 ? "2px solid var(--wa)" : undefined }}>{i === 3 ? <Tap style={{ left: -2, top: -2 }} /> : null}</span>)}
                </div>
              ) : null}
            </>
          ) : scene === 1 ? (
            <>
              <div className={styles.mockRow}>Novo grupo</div>
              <div className={styles.mockRow} data-hot="true">Dispositivos conectados<Tap style={{ right: 6, top: 4 }} /></div>
              <div className={styles.mockRow}>Configurações</div>
              <div className={styles.mockRow}>Favoritas</div>
            </>
          ) : scene === 2 ? (
            <div className={styles.mockCenter}>
              <div className={styles.mockQr} style={{ width: 64, height: 64, borderStyle: "solid", margin: "24px auto 16px" }} />
              <div className={styles.mockRow} data-hot="true" style={{ justifyContent: "center" }}>Conectar dispositivo<Tap style={{ right: 6, top: 4 }} /></div>
            </div>
          ) : (
            <div className={styles.mockCenter}>
              <div className={styles.mockQr} />
              <div className={styles.mockRow} data-hot="true" style={{ justifyContent: "center", fontSize: 12 }}>Conectar com número<Tap style={{ right: 4, top: 4 }} /></div>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function PlatformSwitch({ value, onChange }: { value: Platform; onChange: (p: Platform) => void }) {
  return (
    <div className={styles.platform} role="group" aria-label="Tipo de celular">
      <button type="button" className={styles.platformBtn} aria-pressed={value === "android"} onClick={() => onChange("android")}>Android</button>
      <button type="button" className={styles.platformBtn} aria-pressed={value === "iphone"} onClick={() => onChange("iphone")}>iPhone</button>
    </div>
  );
}

function WaitDots() {
  const reduce = useReducedMotion();
  return (
    <span className={styles.waitDots} aria-hidden="true">
      {[0, 1, 2].map((i) => <motion.span key={i} className={styles.waitDot} animate={reduce ? undefined : { opacity: [0.3, 1, 0.3] }} transition={{ duration: 1, repeat: Infinity, delay: i * 0.15 }} />)}
    </span>
  );
}

function BigCheck() {
  const reduce = useReducedMotion();
  return (
    <motion.span className={styles.checkBig} initial={reduce ? false : { scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", visualDuration: 0.4, bounce: 0.3 }}>
      <svg viewBox="0 0 24 24" width="48" height="48" aria-hidden="true">
        <motion.path d="M5 12.5 10 17.5 19 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" initial={reduce ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.45, ease, delay: 0.15 }} />
      </svg>
    </motion.span>
  );
}

function DutyCard({ mode, done = false }: { mode: Mode; done?: boolean }) {
  return (
    <div className={styles.duty}>
      <span className={styles.dutyPill}>{mode === "presencial" ? "Plantão presencial" : "Plantão online"} · até {DUTY.end}</span>
      <span className={styles.dutyName}>{DUTY.name}</span>
      <span className={styles.dutyMeta}>{DUTY.branch} · {DUTY.start} às {DUTY.end}{done ? " · presença confirmada" : ""}</span>
    </div>
  );
}

function FakeQr() {
  const cells = React.useMemo(() => {
    const out: boolean[] = [];
    for (let y = 0; y < 21; y += 1) for (let x = 0; x < 21; x += 1) {
      const finder = (fx: number, fy: number) => x >= fx && x < fx + 7 && y >= fy && y < fy + 7 && (x === fx || x === fx + 6 || y === fy || y === fy + 6 || (x >= fx + 2 && x <= fx + 4 && y >= fy + 2 && y <= fy + 4));
      const inFinder = (x < 8 && y < 8) || (x > 12 && y < 8) || (x < 8 && y > 12);
      out.push(inFinder ? finder(0, 0) || finder(14, 0) || finder(0, 14) : ((x * 7 + y * 13 + x * y) % 5) < 2);
    }
    return out;
  }, []);
  return <div className={styles.qr} aria-label="QR Code de exemplo">{cells.map((on, i) => <span key={i} className={styles.qrCell} data-on={on} />)}</div>;
}

function WelcomeArt() {
  const reduce = useReducedMotion();
  return (
    <div style={{ position: "relative", display: "grid", placeItems: "center", width: 160, height: 120 }} aria-hidden="true">
      <motion.span style={{ position: "absolute", width: 120, height: 120, borderRadius: 9999, background: "var(--wa-soft)" }} animate={reduce ? undefined : { scale: [1, 1.06, 1] }} transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut" }} />
      <span style={{ position: "relative", width: 64, height: 104, borderRadius: 16, border: "2px solid var(--foreground)", background: "var(--surface)", display: "grid", placeItems: "center" }}>
        <span style={{ width: 36, height: 36, borderRadius: 9999, background: "var(--wa)", display: "grid", placeItems: "center", color: "white" }}><WaIcon light size={20} /></span>
      </span>
    </div>
  );
}

function ErrorArt() {
  return (
    <span className={styles.checkBig} style={{ background: "var(--att-soft)", color: "oklch(42% 0.11 60)" }} aria-hidden="true">
      <svg viewBox="0 0 24 24" width="44" height="44"><path d="M12 7v6M12 16.5v.5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
    </span>
  );
}

function Home({ step, mode, onOpen }: { step: Step; mode: Mode; onOpen: () => void }) {
  const done = step === "fim";
  return (
    <div className={styles.home}>
      <div className={styles.homeHello}>Olá, Ana</div>
      <div className={styles.card}>
        <div className={styles.cardHead}>
          <AssistantAvatar shape="onigiri" hue={28} size={44} state={done ? "idle" : "waiting"} />
          <div style={{ display: "grid", gap: 4 }}>
            <span className={styles.dutyPill}>{mode === "presencial" ? "Plantão presencial" : "Plantão online"} · até {DUTY.end}</span>
            <span className={styles.cardTitle}>{done ? "Presença confirmada" : "Confirme sua presença"}</span>
            <span className={styles.cardText}>{done ? "Pronto. Você já pode receber leads deste plantão." : step === "retomar" ? "Você parou no passo 3. Falta pouco para conectar o WhatsApp." : `${DUTY.name}. Para confirmar, conecte seu WhatsApp. Leva 1 minuto.`}</span>
          </div>
        </div>
        {done ? (
          <span className={styles.copied} style={{ justifySelf: "center" }}><Check size={18} /> Confirmado às {DUTY.confirmedAt}</span>
        ) : (
          <>
            <button type="button" className={styles.cta} onClick={onOpen}>{step === "retomar" ? "Continuar de onde parei" : "Conectar WhatsApp e confirmar"}</button>
            {step === "retomar" ? <span className={styles.cardResume}>Passo 3 de 6 · o caminho no WhatsApp</span> : null}
          </>
        )}
      </div>
      {[0, 1, 2].map((i) => <div key={i} style={{ height: 56, borderRadius: 9999, background: "var(--surface)", opacity: 0.7 - i * 0.15 }} />)}
    </div>
  );
}

function DesktopBackdrop() {
  return (
    <div style={{ position: "absolute", inset: 0, display: "grid", gridTemplateColumns: "360px 1fr", background: "var(--background)" }} aria-hidden="true">
      <div style={{ background: "var(--surface-muted)", padding: 20, display: "grid", gap: 10, alignContent: "start" }}>
        {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} style={{ height: 48, borderRadius: 9999, background: "var(--surface)", opacity: 0.8 }} />)}
      </div>
      <div style={{ padding: 40 }}><div style={{ fontSize: 36, fontWeight: 500, letterSpacing: "-0.03em" }}>Bom dia, Ana</div></div>
    </div>
  );
}

function Sheet({ open, onClose, onExit }: { open: "ajuda" | "sair" | null; onClose: () => void; onExit: () => void }) {
  const reduce = useReducedMotion();
  return (
    <AnimatePresence>
      {open ? (
        <>
          <motion.div key="scrim" className={styles.sheetScrim} onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
          <motion.div key="sheet" className={styles.sheet} role="dialog" aria-label={open === "ajuda" ? "Precisa de ajuda?" : "Sair do roteiro?"} initial={reduce ? { opacity: 0 } : { y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={reduce ? { opacity: 0 } : { y: 30, opacity: 0 }} transition={{ duration: 0.28, ease }}>
            <span className={styles.sheetGrip} />
            {open === "ajuda" ? (
              <>
                <span className={styles.sheetTitle}>Precisa de ajuda?</span>
                {[
                  ["Ver o vídeo", "1 minuto e meio mostrando cada toque."],
                  ["Ler o passo a passo", "O caminho em texto, para Android e iPhone."],
                  ["Falar com o supervisor", "Abre o WhatsApp do seu supervisor."],
                ].map(([t, d]) => (
                  <button key={t} type="button" className={styles.sheetItem} onClick={onClose}><span className={styles.sheetItemTitle}>{t}</span><span className={styles.sheetItemText}>{d}</span></button>
                ))}
              </>
            ) : (
              <>
                <span className={styles.sheetTitle}>Sair agora?</span>
                <p className={styles.saySub} style={{ padding: "0 12px", margin: 0 }}>Sem o WhatsApp conectado você não recebe leads do plantão. Depois você continua de onde parou.</p>
                <div className={styles.sheetActions}>
                  <button type="button" className={styles.cta} onClick={onClose}>Continuar conectando</button>
                  <button type="button" className={styles.ghost} onClick={onExit}>Sair</button>
                </div>
              </>
            )}
          </motion.div>
        </>
      ) : null}
    </AnimatePresence>
  );
}

/* ---------------------------------------------------------------- ícones */

function Check({ size = 16 }: { size?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"><path d="M5 12.5 10 17.5 19 7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
function Lock() {
  return <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="3" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>;
}
function CopyIcon() {
  return <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="3" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>;
}
function CameraIcon() {
  return <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path d="M2.5 5.5A1.5 1.5 0 0 1 4 4h1.4l1-1.5h3.2l1 1.5H12a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 12 13H4a1.5 1.5 0 0 1-1.5-1.5Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /><circle cx="8" cy="8.5" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>;
}
function WaIcon({ light = false, size = 16 }: { light?: boolean; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" style={{ color: light ? "white" : "var(--wa)" }}>
      <path d="M12 3.5a8.5 8.5 0 0 0-7.3 12.8L3.5 20.5l4.3-1.1A8.5 8.5 0 1 0 12 3.5Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M9 8.5c0 3.5 2.6 6.5 6.5 6.5l.8-1.6-1.8-.9-.9.9c-1-.4-2-1.4-2.4-2.4l.9-.9-.9-1.8L9.6 8z" fill="currentColor" />
    </svg>
  );
}
