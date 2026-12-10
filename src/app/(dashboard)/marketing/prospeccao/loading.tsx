import { ListHeaderStatic, TableSkeleton } from "@/features/prospecting/components/states";
import s from "@/features/prospecting/components/prospeccao.module.css";

/** Carregando (quadro Estados): linhas em cinza, sem pular de lugar. */
export default function ProspeccaoLoading() {
  return (
    <div className={s.page} role="status" aria-label="Carregando as prospecções">
      <ListHeaderStatic />
      <TableSkeleton />
    </div>
  );
}
