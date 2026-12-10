"use client";

/**
 * /settings no visual Lite (Onda 6). As mesmas seções que a tela atual monta para o papel de quem abre (a lista vem
 * pronta do servidor, com as mesmas regras de acesso), no padrão do LightSettings: no desktop, a lista de seções à
 * esquerda e a seção aberta ao lado; no celular, a lista primeiro e a seção em tela própria com "Voltar". A seção
 * ativa segue o ?tab= (tab=passkey abre Segurança e rola até as chaves de acesso), como hoje.
 */
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  Accessibility, Bell, Building2, Circle, ChevronLeft, Clock, Hash, ListChecks, Lock, MapPin, MessageCircle, Mic, Phone,
  Plug, Puzzle, ShieldCheck, SlidersHorizontal, Tag, Timer, Trophy, UserRound, WalletCards, type LucideIcon,
} from "@/components/icons";

import { IconTile, RowChevron, type VivoTone } from "@/components/lite/vivo";

import styles from "./settings-lite.module.css";

/** Um tile de uma cor de categoria por seção (Ajustes vivo, 29/11/2026); seção nova cai no neutro. */
const SECTION_TILE: Record<string, { tone: VivoTone; icon: LucideIcon }> = {
  conta: { tone: "blue", icon: UserRound },
  empresa: { tone: "violet", icon: Building2 },
  unidade: { tone: "teal", icon: MapPin },
  disponibilidade: { tone: "amber", icon: Clock },
  atendimento: { tone: "pink", icon: MessageCircle },
  whatsapp: { tone: "live", icon: MessageCircle },
  integracoes: { tone: "orange", icon: Plug },
  seguranca: { tone: "violet", icon: Lock },
  extensao: { tone: "blue", icon: Puzzle },
  "voz-sasa": { tone: "pink", icon: Mic },
  propostas: { tone: "amber", icon: WalletCards },
  "sequencia-pos-venda": { tone: "teal", icon: ListChecks },
  recursos: { tone: "teal", icon: SlidersHorizontal },
  etiquetas: { tone: "pink", icon: Tag },
  lgpd: { tone: "violet", icon: ShieldCheck },
  "numeros-internos": { tone: "orange", icon: Hash },
  "sem-resposta": { tone: "amber", icon: Timer },
  notificacoes: { tone: "orange", icon: Bell },
  acessibilidade: { tone: "blue", icon: Accessibility },
  placar: { tone: "amber", icon: Trophy },
  telefone: { tone: "teal", icon: Phone },
};
const FALLBACK_TILE = { tone: "neutral" as VivoTone, icon: Circle };

export type SettingsLiteSection = {
  id: string;
  title: string;
  description: string;
  node: ReactNode;
};

function resolveTab(requested: string | null, sections: SettingsLiteSection[]) {
  const id = requested === "passkey" ? "seguranca" : requested;
  return sections.some((section) => section.id === id) ? id : null;
}

export function SettingsLite({ sections, links = [] }: { sections: SettingsLiteSection[]; links?: Array<{ label: string; href: string }> }) {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const requested = searchParams.get("tab");
  const [chosen, setChosen] = useState<string | null>(() => resolveTab(requested, sections));
  const wantsPasskey = requested === "passkey";

  // O ?tab= mudou por fora (link, voltar do navegador): a seção acompanha.
  // Dependência estável: os ids das seções (a lista de nós muda de identidade a cada render do servidor).
  const sectionIds = sections.map((section) => section.id).join(",");
  useEffect(() => {
    const id = requested === "passkey" ? "seguranca" : requested;
    if (id && sectionIds.split(",").includes(id)) setChosen(id);
  }, [requested, sectionIds]);

  useEffect(() => {
    if (!wantsPasskey) return;
    const timer = window.setTimeout(() => document.getElementById("passkey-section")?.scrollIntoView({ behavior: "smooth" }), 100);
    return () => window.clearTimeout(timer);
  }, [wantsPasskey]);

  const activeId = chosen ?? sections[0]?.id ?? null;
  const active = sections.find((section) => section.id === activeId) ?? null;

  function writeUrl(tab: string | null) {
    try {
      const params = new URLSearchParams(searchParams.toString());
      if (tab) params.set("tab", tab);
      else params.delete("tab");
      const query = params.toString();
      window.history.replaceState(null, "", query ? `${pathname}?${query}` : pathname);
    } catch {
      // Sem histórico (ambiente de teste): a seção troca do mesmo jeito.
    }
  }

  function select(id: string) {
    setChosen(id);
    writeUrl(id);
  }

  function back() {
    setChosen(null);
    writeUrl(null);
  }

  return (
    <div className={styles.layout} data-open={chosen ? "true" : undefined}>
      <nav aria-label="Seções das configurações" className={styles.nav}>
        <ul className={styles.navList}>
          {sections.map((section) => {
            const current = section.id === activeId;
            const tile = SECTION_TILE[section.id] ?? FALLBACK_TILE;
            const TileIcon = tile.icon;
            return (
              <li key={section.id}>
                <button type="button" className={styles.navItem} aria-current={current ? "page" : undefined} onClick={() => select(section.id)}>
                  <IconTile tone={tile.tone}><TileIcon aria-hidden="true" /></IconTile>
                  <span className={styles.navText}>
                    <span className={styles.navTitle}>{section.title}</span>
                    <span className={styles.navDescription}>{section.description}</span>
                  </span>
                  <RowChevron className={styles.navChevron} />
                </button>
              </li>
            );
          })}
        </ul>
        {links.length ? (
          <ul className={styles.links}>
            {links.map((link) => <li key={link.href}><Link href={link.href}>{link.label}</Link></li>)}
          </ul>
        ) : null}
      </nav>
      {active ? (
        <section className={styles.content} aria-labelledby={`settings-${active.id}-title`}>
          <button type="button" className={styles.back} onClick={back}>
            <ChevronLeft aria-hidden="true" size={18} />
            Todas as configurações
          </button>
          <header className={styles.head}>
            <h2 id={`settings-${active.id}-title`} className={styles.title} title={active.description}>{active.title}</h2>
          </header>
          <div key={active.id} className={styles.body}>{active.node}</div>
        </section>
      ) : null}
    </div>
  );
}
