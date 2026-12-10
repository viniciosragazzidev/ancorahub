"use client";

/** Estados da tela inteira (quadro Estados do artifact "Marketing · Prospecção"). */
import Link from "next/link";

import s from "./prospeccao.module.css";

export function ListHeaderStatic() {
  return (
    <div className={s.head}>
      <div className={s.headText}>
        <h1 className={s.title}>Prospecção</h1>
        <p className={s.lede}>Empresas do Rio que podem contratar plano PME. Você aprova cada uma antes da Sasá falar com ela.</p>
      </div>
      <Link href="/marketing/prospeccao?nova=1" className={`${s.primary} ${s.w176}`}>Nova prospecção</Link>
    </div>
  );
}

export function TableSkeleton() {
  return (
    <div className={s.card}>
      {[180, 220, 150, 200, 170].map((width, index) => (
        <div key={index} className={s.skelRow}>
          <span className={s.bar} style={{ width }} />
          <span className={s.bar} style={{ width: 40, marginLeft: "auto" }} />
        </div>
      ))}
    </div>
  );
}

export function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className={s.card}>
      <div className={s.errorBox} role="alert">
        <h2 className={`${s.emptyTitleSm} ${s.bad}`}>Não consegui carregar as prospecções</h2>
        <p className={s.text}>Nada foi perdido. As conversas da Sasá continuam saindo normalmente.</p>
        <button type="button" className={`${s.ghost} ${s.ghostStrong}`} style={{ alignSelf: "flex-start", marginTop: 4 }} onClick={onRetry}>Tentar de novo</button>
      </div>
    </div>
  );
}

export function ProspectingUnavailable() {
  return (
    <div className={s.card}>
      <div className={`${s.empty} ${s.emptySmall}`}>
        <h2 className={s.emptyTitleSm}>A Prospecção ainda não está ligada</h2>
        <p className={s.emptyText}>Falta rodar a migração 0261 neste servidor.</p>
      </div>
    </div>
  );
}
