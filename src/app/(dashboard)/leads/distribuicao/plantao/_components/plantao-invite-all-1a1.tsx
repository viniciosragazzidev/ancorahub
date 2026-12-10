"use client";

/**
 * "Enviar convite para todos" (29/11/2026), no cabeçalho da escala do plantão: manda o convite de confirmar a
 * presença pelo WhatsApp a todos os escalados da ocorrência, online e presencial. Quem já confirmou, tem falta ou não
 * tem telefone fica de fora; a confirmação mostra a conta antes de disparar. O sucesso só aparece depois do servidor
 * (FEEDBACK.md); a falha mostra a causa e "Tentar de novo".
 */
import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Send } from "@/components/icons";

import {
  previewDutyPresenceInvitesAction,
  sendDutyPresenceInvitesToAllAction,
} from "@/features/lead-distribution/duty-actions";
import { cn } from "@/lib/utils";

import { plantaoDone, plantaoFailed, plantaoTap } from "./plantao-feedback";
import { PlConfirm, pl } from "./plantoes-1a1-kit";

type Preview = { total: number; toSend: number; confirmed: number; absent: number; noPhone: number };

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

function previewText(preview: Preview): ReactNode {
  const left: string[] = [];
  if (preview.confirmed) left.push(`${plural(preview.confirmed, "já confirmou", "já confirmaram")}`);
  if (preview.absent) left.push(`${plural(preview.absent, "está com falta", "estão com falta")}`);
  if (preview.noPhone) left.push(`${plural(preview.noPhone, "está sem telefone", "estão sem telefone")}`);
  if (!preview.toSend) {
    return `Ninguém precisa receber agora: ${left.length ? left.join(", ") : "não há plantonistas nesta ocorrência"}.`;
  }
  return (
    <>
      O convite para confirmar presença vai pelo WhatsApp para {plural(preview.toSend, "plantonista", "plantonistas")}, online e presencial.
      {left.length ? ` Ficam de fora: ${left.join(", ")}.` : ""}
    </>
  );
}

export function PlantaoInviteAll1a1({ scheduleId }: { scheduleId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, startLoading] = useTransition();
  const [sending, startSending] = useTransition();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  function openDialog() {
    plantaoTap();
    setOpen(true);
    setPreview(null);
    setProblem(null);
    startLoading(async () => {
      try {
        const result = await previewDutyPresenceInvitesAction(scheduleId);
        if (result.ok) setPreview(result);
        else setProblem(result.reason);
      } catch {
        setProblem("Não consegui conferir os plantonistas agora.");
      }
    });
  }

  function send() {
    startSending(async () => {
      try {
        const result = await sendDutyPresenceInvitesToAllAction(scheduleId);
        if (!result.ok) {
          plantaoFailed(result.reason, "Não consegui enviar os convites agora.", { keeps: "Nada foi enviado.", retry: send });
          return;
        }
        setOpen(false);
        if (result.failed > 0) {
          plantaoFailed(result.firstFailure ?? "", `${plural(result.failed, "convite falhou", "convites falharam")}.`, {
            keeps: result.sent ? `${plural(result.sent, "plantonista recebeu", "plantonistas receberam")} o convite.` : undefined,
            retry: send,
          });
        } else {
          plantaoDone(result.sent ? `Convite enviado para ${plural(result.sent, "plantonista", "plantonistas")}.` : "Ninguém precisava receber o convite agora.");
        }
        router.refresh();
      } catch {
        plantaoFailed("", "Não consegui enviar os convites agora.", { keeps: "Nada foi enviado.", retry: send });
      }
    });
  }

  const ready = Boolean(preview && preview.toSend > 0);
  return (
    <>
      <button type="button" className={cn(pl.pill, pl.pillQuiet)} onClick={openDialog} aria-haspopup="dialog">
        <Send aria-hidden="true" />
        <span>Enviar convite para todos</span>
      </button>
      <PlConfirm
        open={open}
        onOpenChange={(next) => { if (!sending) setOpen(next); }}
        title="Enviar convite de presença?"
        description={loading || (!preview && !problem) ? "Conferindo quem está na escala…" : problem ?? (preview ? previewText(preview) : "")}
        confirmLabel={sending ? "Enviando…" : preview?.toSend ? `Enviar para ${preview.toSend}` : "Enviar convite"}
        onConfirm={send}
        pending={sending}
        confirmDisabled={loading || !ready}
      />
    </>
  );
}
