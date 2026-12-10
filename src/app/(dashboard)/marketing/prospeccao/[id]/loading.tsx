import { TableSkeleton } from "@/features/prospecting/components/states";
import s from "@/features/prospecting/components/prospeccao.module.css";

export default function ProspeccaoCampanhaLoading() {
  return (
    <div className={s.page} role="status" aria-label="Carregando a prospecção">
      <span className={s.bar} style={{ width: 320, height: 28 }} />
      <TableSkeleton />
    </div>
  );
}
