/**
 * Perfil do lead 1:1 (28/11/2026, artifact "Perfil do lead"). Arquivo de servidor: as classes vêm direto do CSS
 * module e as partes interativas de lead-perfil-1a1-client.tsx (só componentes, nunca valores).
 *
 * Organização: topo com nome, contato, selos, ação primária e ⋯; faixa de números; coluna principal com o próximo
 * passo e as abas (linha do tempo única, tarefas, documentos, cotações, pessoas, conversa); coluna lateral com dados
 * do lead, qualificação, origem e documentos. No celular: abas Resumo, Linha do tempo e Dados.
 * As peças com regra própria (supervisão, tarefas, documentos, cotações, conversa, ações) chegam prontas da página.
 */
import Link from "next/link";
import type { ReactNode } from "react";

import { BrokerProfileLink } from "@/components/broker-profile-link";
import { PUBLIC_FORM_CHANNEL_ID, PUBLIC_FORM_ORIGIN_LABEL } from "@/features/public-form/channel";

import type { DirectorLiteLeadDetailProps } from "./director-lite-lead-detail";
import { liteStageLabel } from "../lite-stage-labels";
import { CopyPhoneButton, HeaderActions, LeadTimeline1a1, MainTabs, PerfilShell, type MenuGroup, type PrimaryAction, type TimelineEvent } from "./lead-perfil-1a1-client";
import { LeadConversation1a1, LeadDocuments1a1, LeadPeople1a1, LeadQuotes1a1, LeadTasks1a1, type LeadTaskItem } from "./lead-abas-1a1";
import styles from "./lead-perfil-1a1.module.css";
import { LeadOriginSection } from "@/features/broker-workspace/components/light-lead-detail/lead-origin-section";

const dayTime = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Sao_Paulo" });
const fmt = (date: Date) => dayTime.format(date).replace(",", " às");

function ago(from: Date, now: Date) {
  const minutes = Math.max(0, Math.round((now.getTime() - from.getTime()) / 60_000));
  if (minutes < 1) return "agora";
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.round(hours / 24);
  return days === 1 ? "há 1 dia" : `há ${days} dias`;
}

function duration(from: Date, to: Date) {
  const minutes = Math.max(0, Math.round((to.getTime() - from.getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h`;
  const days = Math.round(hours / 24);
  return days === 1 ? "1 dia" : `${days} dias`;
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toLocaleUpperCase("pt-BR") ?? "").join("") || "?";
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className={styles.kvRow}><dt>{label}</dt><dd>{children}</dd></div>;
}

export type LeadPerfil1a1Props = DirectorLiteLeadDetailProps & {
  now: Date;
  temperature: string | null;
  queueName: string | null;
  dutyScheduleName: string | null;
  firstContactAt: Date | null;
  assignedAt: Date | null;
  lastMessage: { at: Date; fromClient: boolean } | null;
  nextTask: { title: string; dueAt: Date | null } | null;
  quotesCount: number;
  events: TimelineEvent[];
  canWriteNote: boolean;
  /** Gestão (diretor e gestor): a supervisão vai para a gaveta de atribuir. */
  isManagement: boolean;
  whatsappHref: string | null;
  backHref: string;
  backLabel?: string;
  /** Dados das abas no Lite (28/11/2026): cada aba tem marcação nova, com as ações de hoje. */
  tabsData: {
    tasks: LeadTaskItem[];
    assignees: Array<{ id: string; name: string }>;
    documents: Parameters<typeof LeadDocuments1a1>[0];
    quotes: Parameters<typeof LeadQuotes1a1>[0] | null;
    people: { people: Parameters<typeof LeadPeople1a1>[0]["people"]; consent: boolean };
  };
  /** O ⋯ em grupos (Etapa, Qualificação, Atribuição, Venda, Dados e LGPD, Excluir). */
  menuGroups: MenuGroup[];
};

const TEMP: Record<string, { label: string; tone: "bad" | "warn" | "info" }> = {
  hot: { label: "Quente", tone: "bad" },
  warm: { label: "Morno", tone: "warn" },
  cold: { label: "Frio", tone: "info" },
};

export function LeadPerfil1a1(props: LeadPerfil1a1Props) {
  const { lead, meta, qualification, formData, canSeePersonalData, shouldMask, maskedPhone, maskedEmail, stageRank, slots, viewerRole, now } = props;
  const fromPublicForm = lead.sourceChannel === PUBLIC_FORM_CHANNEL_ID;
  const origin = fromPublicForm ? PUBLIC_FORM_ORIGIN_LABEL : lead.sourceCampaign || (lead.origem === "manual" ? "Manual" : "Webhook");
  const owner = lead.corretorNome ? <BrokerProfileLink brokerId={lead.corretorId} name={lead.corretorNome} viewerRole={viewerRole} /> : "Aguardando distribuição";
  const phoneText = canSeePersonalData ? lead.telefone : maskedPhone;
  const emailText = canSeePersonalData ? (lead.email ?? "Sem e-mail") : maskedEmail;
  const temp = props.temperature ? TEMP[props.temperature.toLowerCase()] : undefined;
  const stageTone = lead.status === "lost" ? "bad" : lead.status === "converted" ? "good" : "info";
  const showMeta = !fromPublicForm && (lead.origem === "webhook" || Boolean(lead.sourceCampaign) || Boolean(lead.metaCampaignId));

  // Pessoas no plano: a mesma regra da tela de hoje (parentesco só quando todas as idades têm parentesco).
  const beneficiaryNames: Record<string, string> = { titular: "você", conjuge: "cônjuge", filho: "filho", pai_mae: "pai/mãe", neto: "neto", outro: "outra pessoa" };
  const beneficiaryEntries = qualification.beneficiaries ?? [];
  const beneficiaryAges = beneficiaryEntries.map((beneficiary) => beneficiary.age).filter((age): age is number => age !== null);
  const agesText = qualification.individualAges ?? beneficiaryAges.join(" e ");
  const ageList = agesText.match(/\b\d{1,3}\b/g) ?? [];
  const fullyMapped = ageList.length > 1 && beneficiaryEntries.length === ageList.length
    && beneficiaryEntries.every((beneficiary, index) => beneficiary.age === Number(ageList[index]) && beneficiary.relation !== null);
  const peopleOnPlan = fullyMapped
    ? beneficiaryEntries.map((beneficiary) => {
      const age = beneficiary.age === null ? "" : ` (${beneficiary.age})`;
      const relation = beneficiary.relation === "outro" ? beneficiary.text || beneficiaryNames.outro : beneficiaryNames[beneficiary.relation!];
      return `${relation}${age}`;
    }).join(", ")
    : ageList.length > 1 ? `${ageList.join(" e ")} (parentesco não informado)` : agesText || null;

  // Ação primária: sem corretor, a gestão atribui; com corretor, abrir a conversa; sem conversa, a gestão redistribui.
  const sheet = props.isManagement && slots.supervision
    ? { title: lead.corretorNome ? "Redistribuir lead" : "Atribuir lead", description: lead.corretorNome ? `Hoje com ${lead.corretorNome}` : "Escolha o corretor da unidade do lead.", content: slots.supervision }
    : null;
  let primary: PrimaryAction = null;
  if (!lead.corretorNome && sheet) primary = { kind: "sheet", label: "Atribuir" };
  else if (lead.corretorNome && props.canAccessConversas) primary = { kind: "link", label: "Abrir conversa", href: `/conversas?leadId=${lead.id}&draft=broker_intro` };
  else if (sheet) primary = { kind: "sheet", label: "Redistribuir" };
  const sheetItemLabel = sheet && primary?.kind !== "sheet" ? (lead.corretorNome ? "Redistribuir para outro corretor" : "Atribuir a um corretor") : null;

  const quick = canSeePersonalData ? (
    <>
      <a className={styles.iconbtn} href={`tel:${lead.telefone.replace(/\D/g, "")}`} aria-label="Ligar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /></svg></a>
      {props.whatsappHref ? <a className={styles.iconbtn} href={props.whatsappHref} target="_blank" rel="noreferrer" aria-label="Abrir no WhatsApp"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 21l1.6-4.8A8.5 8.5 0 1 1 7.8 19.4L3 21z" /></svg></a> : null}
      <CopyPhoneButton phone={lead.telefone} />
    </>
  ) : null;

  const header = (
    <>
      <Link className={styles.back} href={props.backHref}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m15 6-6 6 6 6" /></svg>{props.backLabel ?? "Leads"}</Link>
      <header className={`${styles.top} ${styles.in}`} data-onboarding="lead-profile">
        <div className={styles.who}>
          <span className={styles.avatar} aria-hidden="true">{shouldMask ? "·" : initials(lead.nome)}</span>
          <div className={styles.whoText}>
            <span className={styles.badges}>
              <span className={styles.badge} data-tone={stageTone}>{liteStageLabel(lead.status)}</span>
              {temp ? <span className={styles.badge} data-tone={temp.tone}><span className={styles.dot} />{temp.label}</span> : null}
              <span className={styles.badge}>{lead.tipo === "PME" ? "Empresa · PME" : lead.tipo === "PJ" ? "Pessoa jurídica" : "Pessoa física"}</span>
              {props.sla.urgent && lead.status === "distributed" ? <span className={styles.badge} data-tone="warn">{props.sla.label}</span> : null}
            </span>
            <h1 className={styles.name} data-masked={shouldMask ? "true" : undefined}>{lead.nome}</h1>
            <p className={`${styles.contactLine} ${styles.num}`}>
              <span className={shouldMask ? styles.masked : undefined}>{phoneText}</span>
              <span className={shouldMask ? styles.masked : undefined}>{emailText}</span>
              <span>{lead.branchNome ?? "Geral / Matriz"}</span>
              <span>{owner}</span>
            </p>
          </div>
        </div>
        <HeaderActions primary={primary} groups={props.menuGroups} sheet={sheet} sheetItemLabel={sheetItemLabel} quick={quick} />
      </header>
      {lead.status === "lost" || lead.lossCategory ? (
        <p className={styles.loss} role="note">
          <span className={styles.badge} data-tone="bad">{lead.lossCategory === "unattended_sla" ? "Estouro de prazo" : lead.lossCategory === "response_delay" ? "Atraso no atendimento" : "Lead perdido"}</span>
          <span><strong>Motivo:</strong> {lead.motivoPerda ?? "Atendimento não iniciado a tempo ou sem resposta ao cliente."}</span>
        </p>
      ) : null}
      {!canSeePersonalData && !shouldMask ? <p className={styles.small}>O telefone e o e-mail aparecem quando o atendimento começa.</p> : null}
    </>
  );

  const firstContact = props.firstContactAt
    ? { value: duration(props.assignedAt ?? lead.createdAt, props.firstContactAt), detail: fmt(props.firstContactAt), tone: undefined }
    : { value: "Ainda não", detail: lead.corretorNome ? `com ${lead.corretorNome}` : "sem corretor", tone: lead.status === "distributed" ? "warn" : undefined };
  const lastMessage = props.lastMessage
    ? { value: ago(props.lastMessage.at, now), detail: props.lastMessage.fromClient ? "do cliente, sem resposta" : "da equipe", tone: props.lastMessage.fromClient ? "warn" : undefined }
    : { value: "Nenhuma", detail: "sem conversa no WhatsApp", tone: undefined };

  const tabs = [
    { id: "linha", label: "Linha do tempo", content: <LeadTimeline1a1 leadId={lead.id} events={props.events} canWriteNote={props.canWriteNote} /> },
    { id: "tarefas", label: "Tarefas", count: props.openTasksCount, content: <div id="tarefas" data-onboarding="create-follow-up"><LeadTasks1a1 leadId={lead.id} tasks={props.tabsData.tasks} assignees={props.tabsData.assignees} now={now.toISOString()} /></div> },
    { id: "documentos", label: "Documentos", count: props.documentsCount, disabled: stageRank < 5, hint: stageRank < 5 ? "Libera quando o lead chega em documentação pendente" : undefined, content: <div id="documentos"><LeadDocuments1a1 {...props.tabsData.documents} /></div> },
    ...(props.tabsData.quotes ? [{ id: "cotacoes", label: "Cotações", count: props.quotesCount, content: <LeadQuotes1a1 {...props.tabsData.quotes} /> }] : []),
    { id: "pessoas", label: "Pessoas", count: props.tabsData.people.people.length || null, content: <LeadPeople1a1 people={props.tabsData.people.people} consent={props.tabsData.people.consent} createdAt={lead.createdAt.toISOString()} documentCount={props.documentsCount} now={now.toISOString()} editor={slots.beneficiaries} /> },
    ...(slots.chat ? [{ id: "conversa", label: "Conversa", content: <LeadConversation1a1 messages={props.events.filter((event) => event.type === "msg").map((event) => ({ id: event.id, text: event.text, at: event.at, dir: event.dir ?? "in", by: event.by }))} conversasHref={props.canAccessConversas ? `/conversas?leadId=${lead.id}` : null} /> }] : []),
  ];
  const initialTab = props.defaultTab === "documents" ? "documentos" : props.defaultTab === "tasks" ? "tarefas" : "linha";

  return (
    <PerfilShell header={header}>
      <section className={`${styles.strip} ${styles.in}`} aria-label="Números do lead" data-region="resumo" style={{ animationDelay: "40ms" }}>
        <div className={styles.stripItem}><p className={styles.stripLabel}>Entrou</p><p className={styles.stripValue}>{ago(lead.createdAt, now)}</p><p className={`${styles.stripDetail} ${styles.num}`}>{fmt(lead.createdAt)} · {origin}</p></div>
        <div className={styles.stripItem}><p className={styles.stripLabel}>1º contato</p><p className={styles.stripValue} data-tone={firstContact.tone}>{firstContact.value}</p><p className={`${styles.stripDetail} ${styles.num}`}>{firstContact.detail}</p></div>
        <div className={styles.stripItem}><p className={styles.stripLabel}>Última mensagem</p><p className={styles.stripValue} data-tone={lastMessage.tone}>{lastMessage.value}</p><p className={styles.stripDetail}>{lastMessage.detail}</p></div>
        <div className={styles.stripItem}><p className={styles.stripLabel}>Tarefas abertas</p><p className={`${styles.stripValue} ${styles.num}`}>{props.openTasksCount}</p><p className={`${styles.stripDetail} ${styles.num}`}>{props.nextTask ? (props.nextTask.dueAt ? `próxima ${fmt(props.nextTask.dueAt)}` : props.nextTask.title) : "nenhuma pendente"}</p></div>
      </section>

      <div className={styles.layout}>
        <div className={styles.main}>
          <div className={styles.slot} data-region="resumo">{slots.nextBestAction}</div>
          {slots.postSale ? <div className={styles.slot} data-region="resumo">{slots.postSale}</div> : null}
          {slots.saleDetails ? <div className={styles.slot} data-region="resumo">{slots.saleDetails}</div> : null}
          <MainTabs tabs={tabs} initial={initialTab} />
        </div>

        <aside className={styles.aside} data-region="dados" aria-label="Dados do lead">
          <section className={`${styles.card} ${styles.cardPad}`} aria-labelledby="lead-dados">
            <h2 id="lead-dados" className={styles.cardTitle}>Dados do lead</h2>
            <dl className={`${styles.kv} ${styles.num}`}>
              <Row label="Telefone">{canSeePersonalData ? <a className={styles.link} href={`tel:${lead.telefone.replace(/\D/g, "")}`}>{lead.telefone}</a> : <span className={shouldMask ? styles.masked : undefined}>{maskedPhone}</span>}</Row>
              <Row label="E-mail"><span className={shouldMask ? styles.masked : undefined}>{emailText}</span></Row>
              <Row label="Unidade">{lead.branchNome ?? "Geral / Matriz"}</Row>
              <Row label="Corretor">{owner}</Row>
              {props.queueName ? <Row label="Fila">{props.queueName}</Row> : null}
              {props.dutyScheduleName ? <Row label="Plantão">{props.dutyScheduleName}</Row> : null}
            </dl>
          </section>

          <section className={`${styles.card} ${styles.cardPad}`} aria-labelledby="lead-qualificacao">
            <h2 id="lead-qualificacao" className={styles.cardTitle}>Qualificação</h2>
            <dl className={`${styles.kv} ${styles.num}`}>
              <Row label="Vidas">{qualification.numberOfLives ?? qualification.qtdVidas ?? "Não informado"}</Row>
              {lead.tipo === "PME"
                ? <Row label={qualification.individualAges ? "Idades do grupo" : "Média de idade"}>{qualification.individualAges ?? (qualification.averageAge ? `${qualification.averageAge} anos` : "Não informada")}</Row>
                : <Row label={fullyMapped ? "Pessoas no plano" : "Idades"}>{peopleOnPlan ?? "Não informadas"}</Row>}
              {qualification.cidade ? <Row label="Cidade">{qualification.cidade}</Row> : null}
              {qualification.neighborhood ? <Row label="Bairro">{qualification.neighborhood}</Row> : null}
              {qualification.currentPlan ? <Row label="Plano atual">{qualification.currentPlan}</Row> : null}
              {qualification.urgenciaContratacao ? <Row label="Urgência">{qualification.urgenciaContratacao}</Row> : null}
              {lead.tipo === "PF" && formData.dependentes ? <Row label="Dependentes">{formData.dependentes}</Row> : null}
              {lead.tipo === "PME" && formData.razaoSocial ? <Row label="Razão social">{formData.razaoSocial}</Row> : null}
              {lead.tipo === "PME" && formData.cnpj ? <Row label="CNPJ">{formData.cnpj}</Row> : null}
              {lead.tipo === "PME" && formData.funcionarios ? <Row label="Funcionários">{formData.funcionarios}</Row> : null}
            </dl>
            {qualification.resumoNecessidade || qualification.resumoAtendimento ? <p className={styles.small} style={{ fontSize: 14, color: "var(--text-secondary)" }}>{qualification.resumoNecessidade ?? qualification.resumoAtendimento}</p> : null}
            {qualification.beneficiaryRaw ? <p className={styles.small}>O cliente escreveu: {qualification.beneficiaryRaw}</p> : null}
            <div className={styles.slot}>{slots.insight}</div>
          </section>

          {props.publicFormAnswers?.length ? (
            <section className={`${styles.card} ${styles.cardPad}`} aria-labelledby="lead-formulario">
              <h2 id="lead-formulario" className={styles.cardTitle}>Respostas do formulário</h2>
              <dl className={styles.kv}>
                {props.publicFormAnswers.map((row) => <Row key={row.label} label={row.label}>{row.value}</Row>)}
                <Row label="Enviado"><span className={styles.num}>{fmt(lead.capturedAt ?? lead.createdAt)}</span></Row>
              </dl>
            </section>
          ) : null}

          <section className={`${styles.card} ${styles.cardPad}`} aria-labelledby="lead-origem">
            <h2 id="lead-origem" className={styles.cardTitle}>Origem e campanha</h2>
            <dl className={styles.kv}>
              {showMeta ? (
                <>
                  <Row label="Canal">{meta.entry === "whatsapp" ? `Meta Ads · WhatsApp${meta.adsLabel ? ` (${meta.adsLabel})` : ""}` : "Meta Ads · formulário"}</Row>
                  <Row label="Campanha">{meta.campaignName || lead.sourceCampaign || lead.metaCampaignId || "Campanha Meta"}</Row>
                  <Row label="Anúncio">{meta.adName || lead.sourceAd || lead.metaAdId || "Anúncio padrão"}</Row>
                  {meta.entry !== "whatsapp" ? <Row label="Formulário">{meta.formName || lead.sourceForm || lead.metaFormId || "Formulário direto"}</Row> : null}
                  {meta.tipoCnpj ? <Row label="Tipo de CNPJ">{meta.tipoCnpj}</Row> : null}
                  {meta.tipoPlano ? <Row label="Plano">{meta.tipoPlano}</Row> : meta.tipoPlanoStatus === "not_provided" ? <Row label="Plano">{meta.productLabel}</Row> : null}
                  {meta.operadora ? <Row label="Operadora">{meta.operadora}</Row> : null}
                </>
              ) : <Row label="Canal">{origin}</Row>}
              <Row label="Capturado"><span className={styles.num}>{fmt(lead.capturedAt ?? lead.createdAt)}</span></Row>
            </dl>
          </section>

          <section className={`${styles.card} ${styles.cardPad}`} aria-labelledby="lead-docs">
            <h2 id="lead-docs" className={styles.cardTitle}>Documentos e propostas</h2>
            <dl className={`${styles.kv} ${styles.num}`}>
              <Row label="Documentos">{props.documentsCount ? `${props.documentsCount} enviados` : stageRank < 5 ? "Libera na documentação" : "Nenhum ainda"}</Row>
              {slots.commercial ? <Row label="Cotações">{props.quotesCount ? `${props.quotesCount} enviadas` : "Nenhuma ainda"}</Row> : null}
            </dl>
          </section>
          {/* O anúncio com a foto, como o corretor vê (02/12/2026); fila e campanha já estão nos cartões acima. */}
          <LeadOriginSection leadId={lead.id} hide={["queue", "campaign"]} />
        </aside>
      </div>
    </PerfilShell>
  );
}
