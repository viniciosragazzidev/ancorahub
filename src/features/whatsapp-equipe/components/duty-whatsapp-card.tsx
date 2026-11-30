"use client";

/**
 * "WhatsApp do plantão de hoje" (30/11/2026), no Painel e no topo da página do plantão. 1:1 com o artifact
 * https://claude.ai/artifact/BKcPK7ja51cQ7WUoErx7F8: escalados de hoje, conectados, sem WhatsApp (com o motivo) e
 * "Avisar para conectar", que avisa todos os sem WhatsApp de uma vez (no app e push; janela de 15 min).
 */
import { useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Bell, Check, MessageCircle } from "lucide-react";

import { LiteActionButton } from "@/components/lite/controls";
import { LiteSidePanel } from "@/components/lite/data/side-panel";
import { ChevronButton, IconTile, RowChevron } from "@/components/lite/vivo";

import { avisarPlantonistasSemWhatsappAction } from "../actions";
import type { PlantonistaWhatsApp, WhatsAppDoPlantao } from "../plantao-hoje";
import type { SituacaoWhatsApp } from "../situacao";

import s from "./duty-whatsapp-card.module.css";

const MOTIVO: Record<SituacaoWhatsApp, string> = { caiu: "Caiu", qr: "Escaneie o QR", nunca: "Nunca conectou", conectado: "Conectado" };
const TOM: Record<SituacaoWhatsApp, string> = { caiu: "caiu", qr: "qr", nunca: "nunca", conectado: "ok" };
const LISTA_NO_CARD = 5;
const n = (value: number) => value.toLocaleString("pt-BR");

function iniciais(nome: string) {
  return nome.split(/\s+/).filter(Boolean).map((parte) => parte[0]).join("").slice(0, 2).toLocaleUpperCase("pt-BR");
}

function dataDoPlantao(data: string) {
  const dia = new Date(`${data}T12:00:00-03:00`);
  const semana = new Intl.DateTimeFormat("pt-BR", { weekday: "long", timeZone: "America/Sao_Paulo" }).format(dia);
  return `${semana.charAt(0).toLocaleUpperCase("pt-BR")}${semana.slice(1).replace("-feira", "")}, ${data.slice(8, 10)}/${data.slice(5, 7)}`;
}

function Linha({ linha }: { linha: PlantonistaWhatsApp }) {
  const tom = TOM[linha.situacao];
  return (
    <li>
      <Link className={s.row} href={`/equipe/${encodeURIComponent(linha.corretorId)}`} title={`Abrir o perfil de ${linha.nome}`}>
        <span className={s.av} aria-hidden="true">{iniciais(linha.nome)}</span>
        <span className={s.who}>
          <b>{linha.nome}</b>
          <span>
            <span className={s.reasonInline} data-tone={tom}>{MOTIVO[linha.situacao]} · </span>
            {linha.plantoes.join(", ")}
          </span>
        </span>
        <span className={s.pill} data-tone={tom}><i className={s.dot} data-tone={tom} aria-hidden="true" />{MOTIVO[linha.situacao]}</span>
        <RowChevron />
      </Link>
    </li>
  );
}

type Resultado = { avisados: number; jaAvisados: number; em: string };

export function DutyWhatsAppCard({ data, scheduleId = null, className, style }: {
  data: WhatsAppDoPlantao;
  /** Na página do plantão: conta e avisa só os escalados deste plantão. */
  scheduleId?: string | null;
  className?: string;
  style?: React.CSSProperties;
}) {
  const [confirmando, setConfirmando] = useState(false);
  const [gaveta, setGaveta] = useState(false);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const sem = data.semWhatsApp;
  const total = data.total;
  const conectados = data.conectados.length;
  const contagem = (situacao: SituacaoWhatsApp) => sem.filter((linha) => linha.situacao === situacao).length;
  const escopo = scheduleId ? "este plantão" : data.plantoes === 1 ? "1 plantão" : `${n(data.plantoes)} plantões`;
  const largura = (valor: number) => `${total ? (valor / total) * 100 : 0}%`;
  const podeAvisar = sem.length > 0;

  const botao = (classe: string) => (
    <button type="button" className={`${s.btn} ${s.cta} ${classe}`} disabled={!podeAvisar} onClick={() => setConfirmando(true)} title={podeAvisar ? undefined : "Todos os plantonistas de hoje estão com o WhatsApp conectado"}>
      <Bell aria-hidden="true" />
      {classe === s.mobileButton && podeAvisar ? `Avisar ${n(sem.length)} para conectar` : "Avisar para conectar"}
    </button>
  );

  // A gaveta e a confirmação ficam fora do card: a animação de entrada do card usa transform, e um filho fixo
  // dentro dele ficaria preso à caixa do card.
  return (
    <>
    <article className={`${s.card} ${className ?? ""}`} style={style} aria-labelledby="whatsapp-plantao-hoje">
      <div className={s.head}>
        <IconTile tone="blue"><MessageCircle /></IconTile>
        <div className={s.titles}>
          <h2 id="whatsapp-plantao-hoje">WhatsApp do plantão de hoje</h2>
          <span>{dataDoPlantao(data.data)} · {escopo}</span>
        </div>
        {total ? botao(s.headButton) : null}
      </div>

      {total ? (
        <>
          <div className={s.figs}>
            <div className={s.fig}>
              <span className={s.fl}><span className={s.flLong}>De plantão hoje</span><span className={s.flShort}>De plantão</span></span>
              <span className={s.fv}>{n(total)}<small>{total === 1 ? "corretor" : "corretores"}</small></span>
            </div>
            <div className={s.fig}>
              <span className={s.fl}><i className={s.dot} data-tone="ok" aria-hidden="true" />Conectados</span>
              <span className={s.fv}>{n(conectados)}<small>de {n(total)}</small></span>
            </div>
            <div className={s.fig}>
              <span className={s.fl}><i className={s.dot} data-tone={sem.length ? "caiu" : "nunca"} aria-hidden="true" /><span className={s.flLong}>Sem WhatsApp</span><span className={s.flShort}>Sem</span></span>
              <span className={s.fv}>{n(sem.length)}<small>{sem.length ? "precisam conectar" : "ninguém"}</small></span>
            </div>
          </div>
          <div className={s.bar} role="img" aria-label={`${n(conectados)} conectados, ${n(contagem("caiu"))} caíram, ${n(contagem("qr"))} esperando o QR, ${n(contagem("nunca"))} nunca conectaram`}>
            <i data-tone="ok" style={{ width: largura(conectados) }} />
            <i data-tone="caiu" style={{ width: largura(contagem("caiu")) }} />
            <i data-tone="qr" style={{ width: largura(contagem("qr")) }} />
            <i data-tone="nunca" style={{ width: largura(contagem("nunca")) }} />
          </div>
          <div className={s.legend}>
            <span><i className={s.dot} data-tone="ok" aria-hidden="true" />Conectados {n(conectados)}</span>
            {contagem("caiu") ? <span><i className={s.dot} data-tone="caiu" aria-hidden="true" />Caiu {n(contagem("caiu"))}</span> : null}
            {contagem("qr") ? <span><i className={s.dot} data-tone="qr" aria-hidden="true" />Escaneie o QR {n(contagem("qr"))}</span> : null}
            {contagem("nunca") ? <span><i className={s.dot} data-tone="nunca" aria-hidden="true" />Nunca conectou {n(contagem("nunca"))}</span> : null}
          </div>

          {sem.length ? (
            <div>
              <p className={s.listTitle}>Sem WhatsApp agora</p>
              <ul className={s.rows}>{sem.slice(0, LISTA_NO_CARD).map((linha) => <Linha key={linha.corretorId} linha={linha} />)}</ul>
            </div>
          ) : (
            <p className={s.empty}>Todos os {n(total)} plantonistas de hoje estão com o WhatsApp conectado.</p>
          )}
          <ChevronButton className={s.more} onClick={() => setGaveta(true)} aria-haspopup="dialog">
            Ver todos os plantonistas ({n(total)})
          </ChevronButton>
          {resultado ? (
            <p className={s.done} role="status">
              <Check aria-hidden="true" />
              {resultado.avisados
                ? `Aviso enviado para ${n(resultado.avisados)} ${resultado.avisados === 1 ? "corretor" : "corretores"} às ${resultado.em}.${resultado.jaAvisados ? ` ${n(resultado.jaAvisados)} já tinham sido avisados há pouco.` : ""} Um novo aviso libera em 15 min.`
                : `Todos já tinham sido avisados há menos de 15 minutos. Um novo aviso libera depois disso.`}
            </p>
          ) : null}
          {botao(s.mobileButton)}
        </>
      ) : (
        <p className={s.empty}>Ninguém escalado hoje{scheduleId ? " neste plantão" : ""}.</p>
      )}

      {confirmando && typeof document !== "undefined" ? createPortal(
        <div className={`arc-venancor ${s.scrim}`} data-skin="diretor" onClick={(event) => { if (event.target === event.currentTarget) setConfirmando(false); }}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="avisar-titulo" aria-describedby="avisar-texto" className={s.dialog}>
            <h3 id="avisar-titulo">Avisar {n(sem.length)} {sem.length === 1 ? "corretor" : "corretores"}?</h3>
            <p id="avisar-texto">{sem.length === 1 ? "Ele recebe" : "Eles recebem"} um aviso no app e no celular pedindo para conectar o WhatsApp agora. Quem já foi avisado nos últimos 15 minutos não recebe de novo.</p>
            <div className={s.chips}>{sem.map((linha) => <span key={linha.corretorId} className={s.chip}>{linha.nome}</span>)}</div>
            <div className={s.actions}>
              <button type="button" className={`${s.btn} ${s.quiet}`} onClick={() => setConfirmando(false)}>Cancelar</button>
              <LiteActionButton
                busyLabel="Avisando…"
                doneLabel="Avisados"
                icon={<Bell aria-hidden="true" />}
                feedback="milestone"
                errorFallback="Não deu para mandar o aviso agora."
                keeps="Ninguém foi avisado ainda."
                onAction={async () => {
                  const resposta = await avisarPlantonistasSemWhatsappAction({ scheduleId });
                  if (!resposta.success) return { ok: false, message: resposta.error };
                  setResultado({ avisados: resposta.avisados, jaAvisados: resposta.jaAvisados, em: new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date()) });
                  return { ok: true };
                }}
                onDone={() => window.setTimeout(() => setConfirmando(false), 900)}
              >
                Avisar {n(sem.length)}
              </LiteActionButton>
            </div>
          </div>
        </div>,
        document.body,
      ) : null}
    </article>

      <LiteSidePanel open={gaveta} onOpenChange={setGaveta} title="Plantonistas de hoje" description={`${n(total)} de plantão · ${n(conectados)} com WhatsApp conectado`}>
        <div className={s.sheetList}>
          {sem.length ? (
            <>
              <h4 className={s.sheetGroup}>Sem WhatsApp ({n(sem.length)})</h4>
              <ul className={s.rows}>{sem.map((linha) => <Linha key={linha.corretorId} linha={linha} />)}</ul>
            </>
          ) : null}
          {conectados ? (
            <>
              <h4 className={s.sheetGroup}>Conectados ({n(conectados)})</h4>
              <ul className={s.rows}>{data.conectados.map((linha) => <Linha key={linha.corretorId} linha={linha} />)}</ul>
            </>
          ) : null}
        </div>
      </LiteSidePanel>
    </>
  );
}
