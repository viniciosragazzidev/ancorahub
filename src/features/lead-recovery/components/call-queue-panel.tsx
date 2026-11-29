"use client";

/**
 * Fila de ligação "Sem resposta" por unidade (plano §6, fase 4), no funil de recuperação. Cópia 1:1 do artifact
 * "Crescimento · Configurar IA" (29/11/2026, prancheta Recuperação). Fixo: unidade, quantos, há quanto tempo e quantos
 * são perfil A. A ação em lote ("Mandar segurados frios para a fila") mora no ⋯, só para o diretor; é nível 1 do
 * FEEDBACK.md (confirma depois do servidor, falha com "Tentar de novo").
 */
import { useState } from "react";
import { useRouter } from "next/navigation";

import { Card, cf, MoreMenu } from "@/app/(dashboard)/qualificacao/_components/configurar/configurar-kit";
import { ActionNoticeLine, useActionNotice } from "@/components/lite/feedback/action-notice";
import { cm } from "@/features/comercial-lite/comercial-kit";
import { useDevLab } from "@/lib/dev-lab";
import { cn } from "@/lib/utils";

import { moveHeldColdToCallQueueAction } from "../actions";
import type { RecoveryFunnelData } from "../metrics-core";

type QueueRow = NonNullable<RecoveryFunnelData["callQueue"]>[number];

const n = (value: number) => value.toLocaleString("pt-BR");
const COLUMNS = "minmax(0, 1.4fr) 120px 180px 120px";

function age(hours: number | null) {
  if (hours === null) return "—";
  if (hours < 24) return `${hours} h`;
  const days = Math.round(hours / 24);
  return days === 1 ? "1 dia" : `${days} dias`;
}

export function CallQueuePanel({ rows, heldCold, enabled, canEdit }: { rows: QueueRow[]; heldCold: number; enabled: boolean; canEdit: boolean }) {
  const router = useRouter();
  const lab = useDevLab();
  const notice = useActionNotice();
  const [held, setHeld] = useState(heldCold);
  const [extra, setExtra] = useState(0);
  const total = rows.reduce((sum, row) => sum + row.total, 0) + extra;

  const move = async () => {
    notice.tap();
    const result = await (lab?.recoveryCallQueue?.moveHeld ?? moveHeldColdToCallQueueAction)().catch(() => ({ ok: false as const, error: "Sem conexão agora." }));
    if (!result.ok) {
      notice.fail(result.error, { keeps: "Os leads continuam como estavam.", retry: () => void move() });
      return;
    }
    setHeld((value) => Math.max(0, value - result.moved));
    setExtra((value) => value + result.moved);
    notice.succeed(result.moved ? `${n(result.moved)} frios segurados entraram na fila de ligação.` : "Nenhum frio segurado para mandar agora.");
    if (!lab) router.refresh();
  };

  return (
    <Card
      id="call-queue-title"
      title={`Fila de ligação (${n(total)})`}
      description={`Quem terminou os lembretes sem responder. O Call Âncora liga para esta fila primeiro, pela pontuação (A4 antes de D1).${enabled ? "" : " A fila está desligada: ligue em Qualificação turbo › Configurar recuperação para o Call Âncora usar a ordem da fila."}`}
      aside={canEdit ? <MoreMenu label="Ações da fila de ligação" items={[{ label: `Mandar ${n(Math.min(held, 300))} segurados frios para a fila`, onSelect: () => void move(), disabled: held === 0 }]} /> : undefined}
    >
      <div style={{ padding: "0 24px" }}><ActionNoticeLine notice={notice.notice} /></div>
      {rows.length ? (
        <>
          <div className={cm.desktopOnly}>
            <div className={cn(cm.row, cm.th, cf.thMuted)} style={{ gridTemplateColumns: COLUMNS }}>
              <span>Unidade</span><span className={cf.right}>Na fila</span><span className={cf.right}>Tempo médio na fila</span><span className={cf.right}>Perfil A</span>
            </div>
            {rows.map((row) => (
              <div key={row.branchId ?? row.branch} className={cn(cm.row, cm.num, cf.static)} style={{ gridTemplateColumns: COLUMNS }}>
                <span className={cm.t1}>{row.branch}</span>
                <span className={cf.right}>{n(row.total)}</span>
                <span className={cf.right}>{age(row.avgHours)}</span>
                <span className={cf.right}>{n(row.profileA)}</span>
              </div>
            ))}
          </div>
          <div className={cm.mobileOnly}>
            {rows.map((row) => (
              <div key={row.branchId ?? row.branch} className={cm.mRow} style={{ cursor: "default" }}>
                <div className={cm.mBody}><span className={cm.t1}>{row.branch}</span><span className={cm.sub}>{age(row.avgHours)} na fila · {n(row.profileA)} perfil A</span></div>
                <span className={cm.num}>{n(row.total)}</span>
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className={cm.empty}><p className={cm.emptyText}>Ninguém na fila de ligação.</p></div>
      )}
      {canEdit && held > 0 ? <div className={cf.foot}><span>{n(held)} frios segurados sem dono podem entrar na fila (menu ⋯).</span></div> : null}
    </Card>
  );
}
