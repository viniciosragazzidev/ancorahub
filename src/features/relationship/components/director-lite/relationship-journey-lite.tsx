"use client";

/**
 * /relacionamento no visual Lite (30/11/2026, estilo vivo, artifact https://claude.ai/artifact/WgyMj3LJuJLJuD4bpCzkHU):
 * faixa com os números das mensagens, o segmentado com o fundo que desliza (Mensagens, Jornada da equipe e Aviso do
 * Início não estão no menu lateral, então continuam aqui) e as mesmas telas e Server Actions de antes.
 * O título "Central de relacionamento" fica no topo da moldura; aqui não se repete.
 */
import { useState } from "react";

import page from "@/components/lite/page/lite-page.module.css";
import { SegmentedIndicator } from "@/components/lite/vivo";
import type { DirectorJourneyActions, DirectorJourneyData } from "@/features/journey/components/director/director-journey-panel";
import { HomeAnnouncementEditor } from "@/features/home-announcement/components/home-announcement-editor";
import type { HomeAnnouncement } from "@/features/home-announcement/announcement";

import type { AudienceOptions } from "../../audience";
import { DirectorJourneyLite } from "./journey-lite";
import { RelationshipMessagesVivo, RelationshipStrip, type HistoryItem } from "./messages-vivo";
import s from "./relacionamento-vivo.module.css";

type Tab = "messages" | "journey" | "announcement";

export function RelationshipJourneyLite({ relationshipEnabled, journeyEnabled, options, history, data, actions, today, announcement }: {
  relationshipEnabled: boolean;
  journeyEnabled: boolean;
  options: AudienceOptions | null;
  history: HistoryItem[];
  data: DirectorJourneyData | null;
  actions: DirectorJourneyActions;
  /** Dia de hoje em São Paulo ("AAAA-MM-DD"), calculado no servidor. */
  today: string;
  /** Aviso do Início (só diretor): a aba aparece quando vem. */
  announcement?: { initial: HomeAnnouncement | null } | null;
}) {
  const [tab, setTab] = useState<Tab>("messages");
  const tabs = [
    { value: "messages", label: "Mensagens" },
    ...(journeyEnabled && data ? [{ value: "journey", label: "Jornada da equipe" }] : []),
    ...(announcement ? [{ value: "announcement", label: "Aviso do Início" }] : []),
  ];
  return (
    <div className={s.page}>
      {relationshipEnabled && options ? <RelationshipStrip history={history} /> : null}
      {tabs.length > 1 ? (
        <SegmentedIndicator className={s.tabs} label="Central de relacionamento" options={tabs} active={tab} onSelect={(value) => setTab(value as Tab)} />
      ) : null}
      {tab === "messages" ? (
        relationshipEnabled && options ? <RelationshipMessagesVivo options={options} history={history} /> : (
          <div className={page.empty}>
            <p className={page.emptyTitle}>Central desligada</p>
            <p className={page.emptyText}>A Central de relacionamento ainda não está ligada nesta empresa.</p>
          </div>
        )
      ) : null}
      {tab === "journey" && journeyEnabled && data ? <DirectorJourneyLite data={data} actions={actions} today={today} /> : null}
      {tab === "announcement" && announcement ? <HomeAnnouncementEditor initial={announcement.initial} today={today} /> : null}
    </div>
  );
}
