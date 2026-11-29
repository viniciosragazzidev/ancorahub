"use client";

/**
 * Atendimento, Mensagens, no visual Lite: 1:1 com o artifact "Crescimento: ensinar a IA" (29/11/2026,
 * https://claude.ai/artifact/9pw91oyCcjn9V48jtktM8f). Faixa de números e a tabela das mensagens no padrão de /equipe.
 * Mesmas ações de hoje: sincronizar templates da Meta e mensagem de cada situação no menu ⋯, nova mensagem (texto
 * livre, resposta da equipe ou template da Meta) na gaveta, e a mesma gaveta de detalhe, agora igual à do lead.
 */
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { LiteMenu } from "@/components/lite/controls";
import { LiteSidePanel } from "@/components/lite/data/side-panel";
import {
  EnsinarBadge, EnsinarChevron, EnsinarPager, EnsinarPlus, EnsinarSearch, EnsinarSeg, EnsinarStrip, EnsinarTable, ensinar as e, ensinarGaveta, useEnsinarPages,
  type EnsinarColumn,
} from "@/components/lite/ensinar/ensinar-1a1";
import compat from "@/components/lite/page/lite-compat.module.css";
import { toast } from "@/components/ui/sonner";
import type { MessageKind } from "@/features/message-library/catalog";
import type { LibraryMessage } from "@/features/message-library/service";

import { TemplateBuilderWizard } from "../../../integrations/whatsapp/_components/template-builder-wizard";
import { MessagePoliciesPanel } from "../../../qualificacao/_components/message-policies-panel";
import { MessageDrawer, type DrawerTarget } from "./message-drawer";

type KindFilter = "all" | MessageKind;

function channelLabels(message: LibraryMessage) {
  const short: Record<string, string> = {
    "meta:always": "Meta",
    "meta:window": message.kind === "quick_reply" || message.kind === "team_quick_reply" ? "Meta · na conversa" : "Meta · 24h",
    "company_number:always": "WhatsApp da empresa",
    "company_number:window": "WhatsApp da empresa · na conversa",
  };
  return message.validity.filter((item) => item.valid !== "never").map((item) => short[`${item.channel}:${item.valid}`] ?? item.label);
}

/** Selo curto do canal no celular: Meta quando sai pela Meta, Empresa quando só pelo WhatsApp da empresa. */
function channelShort(message: LibraryMessage) {
  const valid = message.validity.filter((item) => item.valid !== "never");
  return valid.some((item) => item.channel === "meta") ? "Meta" : "Empresa";
}

function usageLabel(message: LibraryMessage) {
  if (!message.usages.length) return null;
  return message.usages.length === 1 ? message.usages[0]!.label : `${message.usages.length} lugares`;
}

function normalize(text: string) {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

const NEW_OPTIONS = [
  { id: "free", title: "Texto livre", sub: "WhatsApp da empresa a qualquer hora; Meta só na janela de 24h" },
  { id: "team", title: "Resposta rápida (equipe)", sub: "Quem atende insere na conversa pelo botão ou digitando /" },
  { id: "meta", title: "Template da Meta", sub: "Vai para aprovação da Meta; depois sai a qualquer hora" },
] as const;

export function MessagesWorkspaceLite({ messages, dutyReminderEnabled = false }: { messages: LibraryMessage[]; dutyReminderEnabled?: boolean }) {
  const router = useRouter();
  const [filter, setFilter] = useState<KindFilter>("all");
  const [query, setQuery] = useState("");
  const [target, setTarget] = useState<DrawerTarget>(null);
  const [chooserOpen, setChooserOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [policiesOpen, setPoliciesOpen] = useState(false);
  const [preferred, setPreferred] = useState<{ templateId: string; eventKey: string } | null>(null);
  const [syncing, startSync] = useTransition();

  const counts = useMemo(() => ({
    all: messages.length,
    meta_template: messages.filter((message) => message.kind === "meta_template").length,
    free_message: messages.filter((message) => message.kind === "free_message").length,
    quick_reply: messages.filter((message) => message.kind === "quick_reply").length,
    team_quick_reply: messages.filter((message) => message.kind === "team_quick_reply").length,
    inUse: messages.filter((message) => message.usages.length).length,
  }), [messages]);
  const needle = normalize(query.trim());
  const rows = (filter === "all" ? messages : messages.filter((message) => message.kind === filter)).filter((message) => !needle || normalize(message.name).includes(needle) || normalize(message.teamQuickReply?.shortcut ?? "").includes(needle));
  const pages = useEnsinarPages(rows, 15);

  const refresh = () => router.refresh();
  const current = target?.mode === "view" ? messages.find((message) => message.id === target.message.id) : null;
  const drawerTarget: DrawerTarget = target?.mode === "view" ? (current ? { mode: "view", message: current } : null) : target;

  const sync = () => startSync(async () => {
    const response = await fetch("/api/integrations/whatsapp/templates/sync", { method: "POST" }).catch(() => null);
    if (!response?.ok) { toast.error("Não foi possível sincronizar com a Meta agora."); return; }
    toast.success("Templates sincronizados com a Meta.");
    refresh();
  });

  const choose = (id: (typeof NEW_OPTIONS)[number]["id"]) => {
    setChooserOpen(false);
    if (id === "free") setTarget({ mode: "new_free" });
    else if (id === "team") setTarget({ mode: "new_team_quick_reply" });
    else setWizardOpen(true);
  };

  const columns: EnsinarColumn<LibraryMessage>[] = [
    { id: "name", label: "Mensagem", render: (message) => <span><span className={e.t}>{message.name}</span><span className={e.s} title={message.text || undefined}>{message.text || "Sem texto sincronizado"}</span></span> },
    { id: "kind", label: "Tipo", nowrap: true, render: (message) => <EnsinarBadge tone={message.kind === "meta_template" ? "info" : undefined}>{message.kindLabel}</EnsinarBadge> },
    { id: "channel", label: "Canal", render: (message) => channelLabels(message).join(" · ") },
    { id: "usages", label: "Em uso", render: (message) => usageLabel(message) ?? <span className={e.muted}>Não usada</span> },
    { id: "status", label: "Status", nowrap: true, render: (message) => <span className={e.muted}>{message.status}</span> },
  ];

  return (
    <div className={e.page}>
      <EnsinarStrip
        cells={[
          { label: "Mensagens", value: counts.all.toLocaleString("pt-BR"), hint: "tudo o que sai para clientes e equipe" },
          { label: "Em uso", value: counts.inUse.toLocaleString("pt-BR"), hint: counts.all - counts.inUse > 0 ? `${counts.all - counts.inUse} sem uso` : "todas em uso" },
          { label: "Templates Meta", value: counts.meta_template.toLocaleString("pt-BR"), hint: "aprovados ou em análise" },
          { label: "Respostas da equipe", value: counts.team_quick_reply.toLocaleString("pt-BR"), hint: "atalho / na conversa" },
        ]}
      />

      <section className={e.card} aria-labelledby="messages-title">
        <div className={e.head}>
          <div className={e.headText}>
            <h2 id="messages-title" className={e.title}>Mensagens</h2>
            <p className={e.desc}>Abra uma mensagem para ver onde vale, onde é usada e por qual canal sai.</p>
          </div>
          <div className={e.end}>
            <LiteMenu triggerClassName={e.menuIcon}
              label="Configurações das mensagens"
              items={[
                { id: "policies", label: "Mensagem de cada situação", onSelect: () => setPoliciesOpen(true) },
                { id: "sync", label: syncing ? "Sincronizando templates…" : "Sincronizar templates da Meta", onSelect: sync, disabled: syncing },
              ]}
            />
            <button type="button" className={`${e.btn} ${e.primary}`} aria-label="Nova mensagem" onClick={() => setChooserOpen(true)}>
              <EnsinarPlus />
              <span className={e.btnLong}>Nova mensagem</span>
              <span className={e.btnShort}>Nova</span>
            </button>
          </div>
        </div>
        <div className={e.tools}>
          <EnsinarSearch label="Buscar mensagem" value={query} onChange={(value) => { setQuery(value); pages.reset(); }} />
          <EnsinarSeg<KindFilter>
            label="Filtrar por tipo"
            value={filter}
            onChange={(id) => { setFilter(id); pages.reset(); }}
            options={[
              { id: "all", label: "Todas", count: counts.all },
              { id: "meta_template", label: "Templates Meta", short: "Templates", count: counts.meta_template },
              { id: "free_message", label: "Textos livres", short: "Textos", count: counts.free_message },
              { id: "quick_reply", label: "Respostas da IA", short: "IA", count: counts.quick_reply },
              { id: "team_quick_reply", label: "Da equipe", short: "Equipe", count: counts.team_quick_reply },
            ]}
          />
        </div>
        <EnsinarTable
          caption="Mensagens do atendimento"
          columns={columns}
          rows={pages.pageRows}
          rowKey={(message) => message.id}
          onOpen={(message) => setTarget({ mode: "view", message })}
          openLabel={(message) => `Abrir mensagem ${message.name}`}
          mobile={(message) => ({ title: message.name, sub: [message.kindLabel, usageLabel(message) ?? "Não usada"].join(" · "), end: <EnsinarBadge tone={channelShort(message) === "Meta" ? "info" : undefined}>{channelShort(message)}</EnsinarBadge> })}
          empty={{ title: needle ? "Nenhuma mensagem encontrada" : "Nenhuma mensagem ainda", text: needle ? "Tente outra busca." : "Crie a primeira em Nova mensagem." }}
        />
        <EnsinarPager {...pages.pager} label="Páginas das mensagens" />
      </section>

      <MessageDrawer
        className={ensinarGaveta}
        target={drawerTarget}
        dutyReminderEnabled={dutyReminderEnabled}
        onClose={() => setTarget(null)}
        onChanged={refresh}
        onUseInSituation={(templateId, eventKey) => {
          setTarget(null);
          setPreferred({ templateId, eventKey });
          setPoliciesOpen(true);
        }}
      />

      <LiteSidePanel open={chooserOpen} onOpenChange={setChooserOpen} title="Nova mensagem" description="Escolha o tipo de mensagem.">
        <section className={e.block} style={{ gap: 8 }}>
          {NEW_OPTIONS.map((option) => (
            <button key={option.id} type="button" className={e.option} onClick={() => choose(option.id)}>
              <span className={e.grow}>
                <span className={e.t}>{option.title}</span>
                <span className={e.s}>{option.sub}</span>
              </span>
              <EnsinarChevron />
            </button>
          ))}
        </section>
      </LiteSidePanel>

      <LiteSidePanel open={policiesOpen} onOpenChange={setPoliciesOpen} title="Mensagem de cada situação" description="Qual template ou texto sai em cada momento do atendimento, com a contingência. Vale depois de salvar e publicar.">
        <div className={compat.compat}>
          <MessagePoliciesPanel
            canManage
            preferredMetaTemplateId={preferred?.templateId ?? null}
            preferredEventKey={preferred?.eventKey ?? null}
            onPreferredMetaTemplateApplied={() => setPreferred(null)}
          />
        </div>
      </LiteSidePanel>

      {wizardOpen ? <TemplateBuilderWizard open={wizardOpen} onClose={() => setWizardOpen(false)} onSuccess={() => { setWizardOpen(false); refresh(); }} /> : null}
    </div>
  );
}
