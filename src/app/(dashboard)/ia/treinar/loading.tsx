import { TreinarHeader } from "@/features/conversation-intelligence/components/treinar-workspace";
import t from "@/features/conversation-intelligence/components/treinar.module.css";

/** Carregando (artifact "IA · Treinar a IA", quadro Estados): as linhas da tabela em cinza, sem pular de lugar. */
export default function TreinarIaLoading() {
  return (
    <div className={t.page} role="status" aria-label="Carregando os casos">
      <TreinarHeader />
      <div className={t.card}>
        <div className={t.skelHead}>
          <span className={t.bar} style={{ width: 200, height: 36 }} />
          <span className={t.bar} style={{ width: 140, height: 14, marginLeft: "auto", marginTop: 11 }} />
        </div>
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <div key={index} className={t.skelRow}>
            <span className={t.bar} style={{ width: 120 }} />
            <span className={t.bar} style={{ width: 140 }} />
            <span className={t.bar} style={{ width: 40, marginLeft: "auto" }} />
          </div>
        ))}
      </div>
    </div>
  );
}
