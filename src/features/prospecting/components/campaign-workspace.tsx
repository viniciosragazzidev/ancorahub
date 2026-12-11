"use client";

/**
 * Tela da prospecção (quadros Prospeccao, Empresa, Estados, EstadosEmpresa e Celular), 1:1 com o artifact
 * "Marketing · Prospecção": 4 números, abas, tabela com aprovação em lote e a gaveta da empresa.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";

import { LiteActionButton, LiteMenu, type LiteMenuItem } from "@/components/lite/controls";
import { toast } from "@/components/ui/sonner";

import { approveTargetsAction, campaignControlAction, checkCnpjAction, discardTargetsAction, remindLaterAction } from "../actions";
import type { ProspectingTab } from "../core";
import type { ConversationMessage } from "../outreach-actions";
import type { CampaignData, TargetView } from "../screen";
import { BackIcon, CheckIcon, ChevronDown } from "./icons";
import { AbordagemPanel, ConversationPanel, ConversationTable, conversationFoot, InterestedTable, mobileSub, OutreachBanners, outreachHeadNote } from "./abordagem";
import { CreditsBanner, relativeWhen } from "./list-workspace";
import { ProspectSheet } from "./sheet";
import s from "./prospeccao.module.css";

type Data = Extract<CampaignData, { found: true }>;
const nf = new Intl.NumberFormat("pt-BR");
const TABS: { id: ProspectingTab; label: string }[] = [
  { id: "to_approve", label: "Para aprovar" },
  { id: "conversation", label: "Em conversa" },
  { id: "interested", label: "Interessadas" },
  { id: "closed", label: "Encerradas" },
];

const dayMonth = (iso: string) => new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", timeZone: "America/Sao_Paulo" }).format(new Date(iso)).replace(".", "");
const hourMinute = (iso: string) => new Intl.DateTimeFormat("pt-BR", { hour: "numeric", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(iso)).replace(":", "h");
const monthYear = (iso: string) => new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(iso));
const monthName = (iso: string) => new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "America/Sao_Paulo" }).format(new Date(iso));

function eligibilityClass(t: TargetView) {
  return t.eligibility === "eligible" ? s.ok : s.warn;
}

function livesRange(t: TargetView[]) {
  let min = 0;
  let max = 0;
  for (const target of t) {
    const match = target.lives.match(/(\d+)(?: a (\d+))?/);
    if (!match) continue;
    min += Number(match[1]);
    max += Number(match[2] ?? match[1]);
  }
  return min ? `cerca de ${min} a ${max} vidas` : null;
}

function Checkbox({ checked, label, onToggle }: { checked: boolean; label: string; onToggle: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} aria-label={label} className={s.check} onClick={(e) => { e.stopPropagation(); onToggle(); }}>
      <span className={s.box}>{checked ? <CheckIcon /> : null}</span>
    </button>
  );
}

export function CampaignWorkspace({ data, myId = null, previewMessages }: { data: Data; myId?: string | null; previewMessages?: Record<string, ConversationMessage[]> }) {
  const router = useRouter();
  const { campaign, numbers } = data;
  const [tab, setTab] = useState<ProspectingTab>("to_approve");
  const [targets, setTargets] = useState(data.targets);
  const [selected, setSelected] = useState<string[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [audioFor, setAudioFor] = useState<string | null>(null);
  const [factsId, setFactsId] = useState<string | null>(null);
  const [abordagemOpen, setAbordagemOpen] = useState(false);
  // Dados novos do servidor (router.refresh) substituem a cópia local.
  const [source, setSource] = useState(data.targets);
  if (source !== data.targets) {
    setSource(data.targets);
    setTargets(data.targets);
  }

  // Buscando: a cada 10 s. Abordagem ligada: a cada 20 s, para as respostas e reuniões aparecerem sozinhas.
  const outreachOn = data.outreach.configured && data.outreach.settings.enabled;
  useEffect(() => {
    if (campaign.status !== "searching" && !outreachOn) return;
    const timer = window.setInterval(() => router.refresh(), campaign.status === "searching" ? 10_000 : 20_000);
    return () => window.clearInterval(timer);
  }, [campaign.status, outreachOn, router]);

  // Celular: toque longo marca a empresa; com alguma marcada, o toque marca e desmarca (aprovação em lote).
  const pressTimer = useRef<number | null>(null);
  const longPressed = useRef(false);
  const toggle = (id: string) => setSelected((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  const pressHandlers = (id: string) => ({
    onPointerDown: () => {
      longPressed.current = false;
      if (tab !== "to_approve") return;
      pressTimer.current = window.setTimeout(() => { longPressed.current = true; toggle(id); }, 450);
    },
    onPointerUp: () => { if (pressTimer.current) window.clearTimeout(pressTimer.current); },
    onPointerLeave: () => { if (pressTimer.current) window.clearTimeout(pressTimer.current); },
    onContextMenu: (event: MouseEvent) => { if (tab === "to_approve") event.preventDefault(); },
    onClick: () => {
      if (longPressed.current) return;
      if (tab === "to_approve" && selected.length) toggle(id);
      else setOpenId(id);
    },
  });

  const counts = useMemo(() => {
    const result: Record<ProspectingTab, number> = { to_approve: 0, conversation: 0, interested: 0, closed: 0 };
    for (const t of targets) result[t.tab] += 1;
    return result;
  }, [targets]);
  const rows = targets.filter((t) => t.tab === tab);
  const open = openId ? targets.find((t) => t.id === openId) ?? null : null;
  const chosen = targets.filter((t) => selected.includes(t.id) && t.tab === "to_approve");
  const selecting = tab === "to_approve" && chosen.length > 0;
  const meetings = targets.filter((t) => t.tab === "interested" && t.outreach.meeting).length;

  function moved(ids: string[], next: Partial<TargetView>) {
    setTargets((list) => list.map((t) => (ids.includes(t.id) ? { ...t, ...next } : t)));
    setSelected((list) => list.filter((id) => !ids.includes(id)));
  }

  function nextAfter(id: string) {
    const list = targets.filter((t) => t.tab === "to_approve");
    const index = list.findIndex((t) => t.id === id);
    return list[index + 1] ?? list[index - 1] ?? null;
  }

  async function approve(ids: string[]) {
    const result = await approveTargetsAction({ ids });
    if (!result.ok) return result;
    const next = ids.length === 1 ? nextAfter(ids[0]) : null;
    window.setTimeout(() => {
      moved(ids, { stage: "approved", tab: "conversation", decidedAt: new Date().toISOString(), decidedBy: "Você" });
      if (result.message) toast.success(result.message);
      if (ids.length === 1) setOpenId(next && next.id !== ids[0] ? next.id : null);
      router.refresh();
    }, 600);
    return result;
  }

  async function discard(ids: string[]) {
    const result = await discardTargetsAction({ ids });
    if (!result.ok) { toast.error(result.reason); return; }
    const next = ids.length === 1 ? nextAfter(ids[0]) : null;
    moved(ids, { stage: "closed", tab: "closed", closedReason: "discarded", decidedAt: new Date().toISOString(), decidedBy: "Você" });
    if (result.message) toast.success(result.message);
    if (ids.length === 1) setOpenId(next && next.id !== ids[0] ? next.id : null);
    router.refresh();
  }

  async function control(action: "pause" | "resume" | "retry" | "close") {
    const result = await campaignControlAction({ id: campaign.id, action });
    if (!result.ok) toast.error(result.reason);
    else if (result.message) toast.success(result.message);
    router.refresh();
  }

  const menuItems: LiteMenuItem[] = [
    { id: "abordagem", label: "Abordagem", onSelect: () => setAbordagemOpen(true) },
    ...(campaign.status === "searching" ? [{ id: "pause", label: "Pausar a busca", onSelect: () => void control("pause") }] : []),
    ...(campaign.status === "paused" ? [{ id: "resume", label: "Continuar a busca", onSelect: () => void control("resume") }] : []),
    ...(campaign.status === "failed" ? [{ id: "retry", label: "Tentar de novo", onSelect: () => void control("retry") }] : []),
    ...(campaign.status !== "closed" ? [{ id: "close", label: "Encerrar a prospecção", tone: "danger" as const, onSelect: () => void control("close") }] : []),
  ];

  const subtitle = [campaign.subtitle, campaign.createdBy ? `criada por ${campaign.createdBy} em ${dayMonth(campaign.createdAt)}` : `criada em ${dayMonth(campaign.createdAt)}`].join(" · ");
  const foot = tab === "to_approve"
    ? `${counts.to_approve} ${counts.to_approve === 1 ? "empresa" : "empresas"} para aprovar. Maior nota primeiro.`
    : tab === "conversation" ? conversationFoot(rows.length, data.outreach)
      : `${rows.length} ${rows.length === 1 ? "empresa" : "empresas"}.`;
  const contacted = (t: TargetView) => t.stage === "approved" || t.stage === "in_conversation" || t.stage === "interested" || (t.stage === "closed" && Boolean(t.outreach.status));
  const showConversation = open ? contacted(open) && factsId !== open.id : false;
  const sheetSubtitle = !open ? null
    : audioFor === open.id && showConversation ? [open.sub, "Mandar áudio"].filter(Boolean).join(" · ")
    : open.stage === "interested" && open.outreach.meeting && !open.outreach.meetingOwnerId ? `Reunião marcada pela Sasá ${relativeWhen(open.outreach.meeting.bookedAt)}`
      : showConversation && open.outreach.situation ? [open.sub, `nota ${open.score}`, `${open.outreach.situation.label}${open.outreach.lastAt ? ` ${relativeWhen(open.outreach.lastAt)}` : ""}`].filter(Boolean).join(" · ")
        : [open.sub, `nota ${open.score}`].filter(Boolean).join(" · ");

  return (
    <div className={`${s.page} ${s.campaignPage}`}>
      <div className={s.head}>
        <Link href="/marketing/prospeccao" className={s.back} aria-label="Voltar para Prospecção"><BackIcon /></Link>
        <div className={s.headText}>
          <h1 className={`${s.title} ${s.campaignTitle}`}>{campaign.name}</h1>
          <p className={`${s.lede} ${s.dOnly}`}>{subtitle}</p>
        </div>
        {menuItems.length ? <span className={s.dOnly}><LiteMenu label="Configurações" triggerClassName={s.menuTrigger} trigger={<>Configurações<ChevronDown /></>} items={menuItems} /></span> : null}
      </div>

      <CreditsBanner credits={data.credits} />
      <CampaignStrip data={data} onControl={control} />
      <OutreachBanners view={data.outreach} targets={targets} onOpen={(id) => { setFactsId(null); setOpenId(id); }} />

      <div className={s.stats}>
        <div className={s.stat}><span className={s.statLabel}>Empresas encontradas</span><span className={`${s.statValue} ${s.num}`}>{nf.format(numbers.found)}</span><span className={`${s.statSub} ${s.num}`}>{nf.format(numbers.withCnpj)} com CNPJ confirmado</span></div>
        <div className={s.stat}><span className={s.statLabel}>Para aprovar</span><span className={`${s.statValue} ${s.num}`}>{nf.format(counts.to_approve)}</span><span className={`${s.statSub} ${s.num}`}>{nf.format(numbers.toApproveHigh)} com nota acima de 70</span></div>
        <div className={s.stat}><span className={s.statLabel}>Em conversa</span><span className={`${s.statValue} ${s.num}`}>{nf.format(counts.conversation)}</span><span className={`${s.statSub} ${s.num}`}>{numbers.repliedToday ? `${numbers.repliedToday} ${numbers.repliedToday === 1 ? "respondeu" : "responderam"} hoje` : "Ninguém respondeu hoje"}</span></div>
        <div className={s.stat}><span className={s.statLabel}>Interessadas</span><span className={`${s.statValue} ${s.num}`}>{nf.format(counts.interested)}</span><span className={`${s.statSub} ${s.num}`}>{meetings ? `${meetings} ${meetings === 1 ? "reunião marcada" : "reuniões marcadas"}` : numbers.interestedLives ? `viraram lead, cerca de ${numbers.interestedLives} vidas` : "viram lead na fila do corretor"}</span></div>
      </div>

      <div className={s.card}>
        <div className={s.cardHead}>
          <div role="tablist" aria-label="Empresas" className={s.tabs}>
            {TABS.map((item) => (
              <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} className={`${s.tab} ${s.num}`} onClick={() => { setTab(item.id); setSelected([]); }}>
                {item.label} <span className={s.tabCount}>{counts[item.id]}</span>
              </button>
            ))}
          </div>
          {selecting ? (
            <span className={s.dOnly}>
              <p className={`${s.headNote} ${s.num}`}><strong>{chosen.length} {chosen.length === 1 ? "selecionada" : "selecionadas"}</strong>{livesRange(chosen) ? `, ${livesRange(chosen)}` : ""}</p>
              <button type="button" className={s.ghost} onClick={() => void discard(chosen.map((t) => t.id))}>Descartar</button>
              <LiteActionButton buttonClassName={s.w168} busyLabel="Aprovando" doneLabel={chosen.length === 1 ? "Aprovada" : "Aprovadas"} keeps="As empresas continuam em Para aprovar e nada foi enviado." errorFallback="Não consegui aprovar agora." onAction={() => approve(chosen.map((t) => t.id))}>
                {`Aprovar ${chosen.length}`}
              </LiteActionButton>
            </span>
          ) : <span className={s.dOnly}>{outreachHeadNote(data.outreach)}</span>}
        </div>

        {rows.length ? (
          <>
            {tab === "conversation" ? <div className={s.tableWrap}><ConversationTable rows={rows} openId={openId} onOpen={setOpenId} /></div> : null}
            {tab === "interested" ? <div className={s.tableWrap}><InterestedTable rows={rows} openId={openId} onOpen={setOpenId} /></div> : null}
            {tab === "to_approve" || tab === "closed" ? <div className={s.tableWrap}>
              <table className={`${s.table} ${s.tableTight}`}>
                <thead>
                  <tr>
                    {tab === "to_approve" ? <th scope="col" style={{ width: "4%" }}><span className="sr-only">Selecionar</span></th> : null}
                    <th scope="col" style={{ width: tab === "to_approve" ? "32%" : "36%" }}>Empresa</th>
                    <th scope="col" className={s.right} style={{ width: "8%" }}>Nota</th>
                    <th scope="col" className={s.right} style={{ width: "12%" }}>Vidas estimadas</th>
                    <th scope="col" style={{ width: "24%" }}>Plano PME</th>
                    <th scope="col" style={{ width: "20%" }}>Contato</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((t) => {
                    const isSelected = selected.includes(t.id);
                    return (
                      <tr key={t.id} aria-current={openId === t.id ? "true" : undefined} data-selected={isSelected ? "true" : undefined} onClick={() => setOpenId(t.id)}>
                        {tab === "to_approve" ? <td><Checkbox checked={isSelected} label={`Selecionar ${t.name}`} onToggle={() => setSelected((list) => (list.includes(t.id) ? list.filter((id) => id !== t.id) : [...list, t.id]))} /></td> : null}
                        <td>
                          <button type="button" className={s.rowLink} onClick={(e) => { e.stopPropagation(); setOpenId(t.id); }}>
                            <span className={s.cell}><span className={s.strong}>{t.name}</span><span className={s.sub}>{t.sub}</span></span>
                          </button>
                        </td>
                        <td className={s.right}><span className={`${s.cell} ${s.cellRight}`}><span className={s.num} style={{ fontWeight: 500 }}>{t.score}</span><span className={s.sub}>{t.band === "abordar" ? "Abordar" : t.band === "revisar" ? "Revisar" : "Fora do perfil"}</span></span></td>
                        <td className={`${s.right} ${s.num}`}>{t.lives}</td>
                        <td><span className={s.cell}><span className={`${s.nowrap} ${eligibilityClass(t)}`}>{t.eligibilityLabel}</span><span className={`${s.sub} ${s.num}`}>{t.eligibilitySub}</span></span></td>
                        <td><span className={s.cell}><span className={s.nowrap}>{t.contactLabel}</span><span className={`${s.sub} ${s.num}`}>{t.contactValue}</span></span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div> : null}
            <div className={s.mList}>
              {rows.map((t) => (
                <button key={t.id} type="button" className={s.mRow} aria-pressed={tab === "to_approve" ? selected.includes(t.id) : undefined} data-selected={selected.includes(t.id) ? "true" : undefined} {...pressHandlers(t.id)}>
                  <span className={s.mRowText}><span className={s.strong} style={{ fontSize: 14 }}>{t.name}</span><span className={`${s.sub} ${s.num}`}>{tab === "conversation" || tab === "interested" ? mobileSub(t) : `${t.lives === "Sem dado" ? "Sem dado de" : t.lives} vidas · ${t.eligibility === "eligible" ? "Pode contratar" : t.eligibility === "mei" ? "MEI" : t.eligibilityLabel} · ${t.contactLabel === "WhatsApp do site" ? "WhatsApp" : t.contactLabel}`}</span></span>
                  <span className={`${s.mRight} ${s.num}`}>{t.score}</span>
                </button>
              ))}
            </div>
            <div className={`${s.foot} ${s.num}`}>{foot}</div>
          </>
        ) : (
          <TabEmpty tab={tab} searching={campaign.status === "searching"} onGo={setTab} />
        )}
      </div>

      {selecting ? (
        <div className={`${s.bulkFloat} ${s.num}`}>
          <span>{chosen.length} {chosen.length === 1 ? "selecionada" : "selecionadas"}</span>
          <LiteActionButton buttonClassName={s.w168} busyLabel="Aprovando" doneLabel="Aprovadas" keeps="Nada foi enviado." errorFallback="Não consegui aprovar agora." onAction={() => approve(chosen.map((t) => t.id))}>
            {`Aprovar ${chosen.length}`}
          </LiteActionButton>
        </div>
      ) : null}

      <ProspectSheet
        open={Boolean(open)}
        onOpenChange={(next) => { if (!next) { setOpenId(null); setFactsId(null); } }}
        label="Empresa"
        title={open?.name ?? ""}
        subtitle={sheetSubtitle}
      >
        {open && showConversation ? <ConversationPanel key={open.id} target={open} team={data.team} myId={myId} onFacts={() => setFactsId(open.id)} onChanged={() => router.refresh()} preview={previewMessages?.[open.id]}
          signer={data.outreach.settings.signer ?? null} numberLabel={data.outreach.number?.label ?? null} onAudio={(on) => setAudioFor(on ? open.id : null)} /> : null}
        {open && !showConversation ? <EmpresaPanel key={open.id} target={open} onApprove={() => approve([open.id])} onDiscard={() => void discard([open.id])} onChanged={() => router.refresh()} onBack={contacted(open) ? () => setFactsId(null) : undefined} /> : null}
      </ProspectSheet>

      <ProspectSheet open={abordagemOpen} onOpenChange={setAbordagemOpen} label="Abordagem" title="Abordagem" subtitle="A Sasá escreve para as empresas aprovadas e tenta marcar uma reunião.">
        {abordagemOpen ? <AbordagemPanel campaignId={campaign.id} view={data.outreach} sampleCompany={targets.find((t) => t.tab === "to_approve")?.name ?? targets[0]?.name ?? null} onDone={() => { setAbordagemOpen(false); router.refresh(); }} /> : null}
      </ProspectSheet>
    </div>
  );
}

function TabEmpty({ tab, searching, onGo }: { tab: ProspectingTab; searching: boolean; onGo: (tab: ProspectingTab) => void }) {
  const content: Record<ProspectingTab, { title: string; text: string; go?: ProspectingTab; goLabel?: string }> = {
    to_approve: searching
      ? { title: "A Sasá ainda está buscando", text: "As empresas aparecem aqui conforme os sites são lidos." }
      : { title: "Tudo aprovado por aqui", text: "As empresas aprovadas estão em Em conversa. Novas aparecem quando a busca achar mais.", go: "conversation", goLabel: "Ver Em conversa" },
    conversation: { title: "Nenhuma conversa ainda", text: "As empresas que você aprovar aparecem aqui." },
    interested: { title: "Nenhuma interessada ainda", text: "Quando uma empresa pedir simulação, ela vira lead na fila do corretor." },
    closed: { title: "Nenhuma encerrada", text: "Descartadas, fora do perfil, só com fixo e quem pediu para sair ficam aqui." },
  };
  const item = content[tab];
  return (
    <div className={`${s.empty} ${s.emptySmall}`}>
      <h2 className={s.emptyTitleSm}>{item.title}</h2>
      <p className={s.emptyText}>{item.text}</p>
      {item.go ? <button type="button" className={s.ghost} style={{ marginTop: 4 }} onClick={() => onGo(item.go!)}>{item.goLabel}</button> : null}
    </div>
  );
}

function CampaignStrip({ data, onControl }: { data: Data; onControl: (action: "pause" | "resume" | "retry") => Promise<void> }) {
  const { campaign } = data;
  if (campaign.status === "searching") {
    return (
      <div className={`${s.strip} ${s.num}`} role="status">
        <div className={s.stripRow}><p className={s.stripTitle}>Buscando empresas, {campaign.progressPct}%</p><button type="button" className={s.ghost} onClick={() => void onControl("pause")}>Pausar</button></div>
        <span className={`${s.track} ${s.track6}`}><span className={s.fill} style={{ width: `${campaign.progressPct}%` }} /></span>
        <p className={s.stripNote}>{nf.format(campaign.sitesDone)} de {nf.format(campaign.sitesTotal)} empresas lidas. Pode fechar a tela, a busca continua.</p>
      </div>
    );
  }
  if (campaign.status === "paused") {
    return (
      <div className={`${s.strip} ${s.num}`}>
        <div className={s.stripRow}>
          <p className={s.stripText}>Você pausou{campaign.pausedAt ? ` em ${dayMonth(campaign.pausedAt)}` : ""}. As {nf.format(data.numbers.found)} empresas encontradas continuam aqui.</p>
          <button type="button" className={s.ghost} onClick={() => void onControl("resume")}>Continuar</button>
        </div>
      </div>
    );
  }
  if (campaign.status === "failed") {
    return (
      <div className={`${s.strip} ${s.num}`} role="alert">
        <p className={`${s.stripTitle} ${s.bad}`}>{campaign.error ?? "A busca parou por um erro."}</p>
        <p className={s.stripText}>As {nf.format(data.numbers.found)} empresas encontradas continuam aqui. Não foi gasto crédito no que falhou.</p>
        <button type="button" className={`${s.ghost} ${s.ghostStrong}`} style={{ alignSelf: "flex-start" }} onClick={() => void onControl("retry")}>Tentar de novo</button>
      </div>
    );
  }
  if (campaign.status === "ready" && campaign.stopReason) {
    return (
      <div className={`${s.banner} ${s.num}`} role="status">
        <p className={s.bannerText}>{campaign.stopReason === "monthly_limit" ? "A busca parou porque os créditos do mês acabaram. O que já foi achado está aqui." : `A busca parou no limite desta prospecção (${nf.format(campaign.creditLimit)} créditos). O que já foi achado está aqui.`}</p>
      </div>
    );
  }
  return null;
}

function Facts({ target }: { target: TargetView }) {
  return (
    <>
      <section className={s.section}>
        <h3 className={s.h3}>Por que vale contatar</h3>
        <p className={s.text}>{target.why}</p>
      </section>
      <section className={s.section}>
        <h3 className={s.h3}>Plano PME</h3>
        <dl className={s.facts}>
          <dt>Pode contratar</dt><dd className={`${s.num} ${eligibilityClass(target)}`}>{target.eligibility === "eligible" ? `Sim, CNPJ ativo desde ${target.openedYear}` : target.eligibilityLabel}</dd>
          {target.cnpj ? <><dt>CNPJ</dt><dd className={s.num}>{target.cnpj}</dd></> : null}
          {target.sizeText ? <><dt>Porte</dt><dd>{target.sizeText}</dd></> : null}
          <dt>Vidas estimadas</dt><dd className={s.num}>{target.livesDetail ?? "Sem dado"}</dd>
          <dt>Quem decide</dt><dd>{target.decisionMaker ?? "Não achei"}</dd>
          <dt>Plano hoje</dt><dd className={target.planBenefit ? undefined : s.secondary}>{target.planBenefit ? "Já oferece plano à equipe" : "O site não diz"}</dd>
          <dt>Contratando</dt><dd>{target.hiring ? "Sim, tem vaga no site" : "Não diz no site"}</dd>
        </dl>
      </section>
      <section className={s.section}>
        <h3 className={s.h3}>Contato</h3>
        <dl className={s.facts}>
          {target.whatsapp ? <><dt>WhatsApp</dt><dd className={s.num}>{target.whatsapp}, do site</dd></> : null}
          {target.phone ? <><dt>Telefone</dt><dd className={s.num}>{target.phone}</dd></> : null}
          {target.email ? <><dt>E-mail</dt><dd>{target.email}</dd></> : null}
          {target.website ? <><dt>Site</dt><dd><a href={target.website} target="_blank" rel="noreferrer noopener" className={s.inlineLink}>{target.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}</a></dd></> : null}
        </dl>
      </section>
    </>
  );
}

function LeadLink({ leadId, label = "Abrir lead" }: { leadId: string; label?: string }) {
  return <Link href={`/leads/${leadId}`} className={`${s.primary} ${s.w168} ${s.push}`}>{label}</Link>;
}

function EmpresaPanel({ target, onApprove, onDiscard, onChanged, onBack }: { target: TargetView; onApprove: () => Promise<unknown>; onDiscard: () => void; onChanged: () => void; onBack?: () => void }) {
  const [cnpj, setCnpj] = useState("");

  // Dados de uma empresa já abordada ("Ver dados da empresa" na conversa)
  if (onBack) {
    return (
      <>
        <div className={s.body}><Facts target={target} /></div>
        <div className={s.footer}><button type="button" className={`${s.ghost} ${s.push}`} onClick={onBack}>Voltar para a conversa</button></div>
      </>
    );
  }

  // Já decidida por alguém
  if (target.stage === "approved" || target.stage === "in_conversation") {
    return (
      <>
        <div className={s.body}>
          <p className={`${s.notice} ${s.num}`}>{target.decidedBy ?? "Alguém"} aprovou{target.decidedAt ? ` às ${hourMinute(target.decidedAt)}` : ""}. A empresa está na fila da Sasá para a primeira mensagem.</p>
          <Facts target={target} />
        </div>
        {target.leadId ? <div className={s.footer}><LeadLink leadId={target.leadId} label="Abrir conversa" /></div> : null}
      </>
    );
  }
  if (target.stage === "interested") {
    return (
      <>
        <div className={s.body}><p className={`${s.notice} ${s.num}`}>Pediu simulação e virou lead{target.decidedAt ? ` em ${dayMonth(target.decidedAt)}` : ""}.</p><Facts target={target} /></div>
        {target.leadId ? <div className={s.footer}><LeadLink leadId={target.leadId} /></div> : null}
      </>
    );
  }
  if (target.stage === "closed") {
    const reason = target.closedReason;
    const text = reason === "opt_out"
      ? "Pediu para não receber mensagens. A Âncora não manda mais mensagem para este número, em nenhuma prospecção."
      : reason === "already_lead"
        ? "Já é lead. A Sasá não aborda de novo."
        : reason === "remind_later"
          ? `Guardada até ${target.remindAt ? monthName(target.remindAt) : "completar 6 meses de CNPJ"}. Volta sozinha para Para aprovar.`
          : reason === "out_of_profile"
            ? `Nota ${target.score}: ficou fora do perfil de plano PME.`
            : reason === "no_mobile"
              ? "Só tem telefone fixo. A Sasá escreve só para celular, então não entra para aprovar."
            : reason === "ineligible"
              ? "O CNPJ não está ativo na Receita."
              : `${target.decidedBy ?? "Alguém"} descartou${target.decidedAt ? ` em ${dayMonth(target.decidedAt)}` : ""}.`;
    return (
      <>
        <div className={s.body}>{reason === "opt_out" ? <p className={`${s.text} ${s.num}`}>{text}</p> : <p className={`${s.notice} ${s.num}`}>{text}</p>}{reason === "opt_out" ? null : <Facts target={target} />}</div>
        {reason === "already_lead" && target.leadId ? <div className={s.footer}><LeadLink leadId={target.leadId} /></div> : null}
      </>
    );
  }

  // Para aprovar: ainda não pode contratar
  if (target.eligibility === "young") {
    return (
      <>
        <div className={s.body}>
          <section className={s.section}>
            <p className={`${s.text} ${s.warn}`}>{target.openedAt ? `CNPJ aberto em ${monthYear(target.openedAt)}` : "CNPJ com menos de 6 meses"}</p>
            <p className={s.text}>A maioria das operadoras pede 6 meses de CNPJ para plano PME. Dá para guardar e tentar depois.</p>
          </section>
        </div>
        <div className={s.footer}>
          <button type="button" className={`${s.ghost} ${s.push}`} onClick={onDiscard}>Descartar</button>
          <LiteActionButton buttonClassName={s.w184} busyLabel="Guardando" doneLabel="Guardada" errorFallback="Não consegui guardar agora." keeps="A empresa continua em Para aprovar."
            onAction={async () => { const r = await remindLaterAction({ id: target.id }); if (r.ok) window.setTimeout(onChanged, 600); return r; }}>
            {target.openedAt ? `Lembrar em ${monthName(new Date(new Date(target.openedAt).getTime() + 6 * 2_629_800_000 + 86_400_000).toISOString())}` : "Lembrar depois"}
          </LiteActionButton>
        </div>
      </>
    );
  }

  // Para aprovar: sem CNPJ confirmado
  if (target.eligibility === "unknown") {
    return (
      <>
        <div className={s.body}>
          <section className={s.section}>
            <p className={s.text}>Não achei o CNPJ no site nem na Receita. Sem ele não dá para saber se pode contratar.</p>
            <label className={s.field}>CNPJ
              <input className={s.input} inputMode="numeric" placeholder="00.000.000/0000-00" value={cnpj} onChange={(e) => setCnpj(e.target.value)} />
            </label>
          </section>
          <Facts target={target} />
        </div>
        <div className={s.footer}>
          <button type="button" className={`${s.ghost} ${s.push}`} onClick={onDiscard}>Descartar</button>
          <LiteActionButton buttonClassName={s.w168} busyLabel="Conferindo" doneLabel="Conferido" errorFallback="Não consegui conferir o CNPJ agora." keeps="O que você digitou continua aqui." disabled={cnpj.replace(/\D/g, "").length !== 14}
            onAction={async () => { const r = await checkCnpjAction({ id: target.id, cnpj }); if (r.ok) window.setTimeout(onChanged, 600); return r; }}>
            Conferir CNPJ
          </LiteActionButton>
        </div>
      </>
    );
  }

  return (
    <>
      <div className={s.body}>
        <Facts target={target} />
        <section className={s.section}>
          <h3 className={s.h3}>Primeira mensagem da Sasá</h3>
          <p className={s.quote}>{target.message}</p>
          <p className={s.small}>Sai em dia útil, entre 9h e 18h. Se ninguém responder, a Sasá lembra uma vez em 3 dias.</p>
        </section>
        <p className={`${s.small} ${s.num}`}>Fontes: {target.cnpj ? "Receita Federal, " : ""}site da empresa e Google Maps. Lido {relativeWhen(target.readAt)}.</p>
      </div>
      <div className={s.footer}>
        <button type="button" className={`${s.ghost} ${s.push}`} onClick={onDiscard}>Descartar</button>
        <LiteActionButton buttonClassName={s.w184} busyLabel="Aprovando" doneLabel="Aprovada" keeps="A empresa continua em Para aprovar e nada foi enviado." errorFallback="Não consegui aprovar agora." onAction={onApprove as () => Promise<{ ok: true } | { ok: false; reason: string }>}>
          Aprovar abordagem
        </LiteActionButton>
      </div>
    </>
  );
}
