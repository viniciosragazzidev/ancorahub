"use client";

import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Search } from "@/components/icons";

import { PlSheet } from "@/app/(dashboard)/leads/distribuicao/plantao/_components/plantoes-1a1-kit";
import { initialsOf } from "@/components/lite/vivo";
import { toast } from "@/components/ui/sonner";
import {
  cancelMyTeamInviteAction,
  inviteBrokerToMyTeamAction,
  removeBrokerFromMyTeamAction,
  saveMySupervisorTeamAction,
} from "@/features/supervisor-workspace/my-team-actions";
import type { SupervisorTeamPageData } from "@/features/supervisor-workspace/my-team-queries";

import s from "./team-edit-drawer.module.css";

const MAX_TEAM = 30;

function sinceLabel(iso: string) {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return "Convidado hoje";
  if (days === 1) return "Convidado ontem";
  return `Convidado há ${days} dias`;
}

/**
 * Editar equipe (1/12/2026), cópia 1:1 do artboard EditarEquipe: nome e foto, quem faz parte (tirar), convidar
 * corretor da unidade (busca + "+") e convites pendentes (cancelar). Ligada às ações de Minha equipe.
 */
export function TeamEditDrawer({ data }: { data: SupervisorTeamPageData }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(data.team?.name ?? "");
  const [image, setImage] = useState<string | null>(data.team?.imageUrl ?? null);
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const memberIds = useMemo(() => new Set(data.members.map((member) => member.id)), [data.members]);
  const invitedIds = useMemo(() => new Set(data.invites.map((invite) => invite.brokerId)), [data.invites]);
  const candidates = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("pt-BR");
    return data.brokers
      .filter((broker) => !memberIds.has(broker.id) && !invitedIds.has(broker.id))
      .filter((broker) => !q || broker.name.toLocaleLowerCase("pt-BR").includes(q))
      .slice(0, 8);
  }, [data.brokers, memberIds, invitedIds, query]);

  function run(id: string, task: () => Promise<{ ok: boolean; message: string }>) {
    setBusyId(id);
    startTransition(async () => {
      const result = await task().catch(() => ({ ok: false, message: "Não deu para salvar agora. Tente de novo." }));
      setBusyId(null);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(result.message);
      router.refresh();
    });
  }

  function pickImage(file: File | undefined) {
    if (!file) return;
    if (file.size > 150_000) {
      toast.error("Escolha uma imagem de até 150 KB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setImage(typeof reader.result === "string" ? reader.result : null);
    reader.readAsDataURL(file);
  }

  const save = () => run("save", () => saveMySupervisorTeamAction({ name, description: data.team?.description ?? "", imageUrl: image }));

  return (
    <>
      <button type="button" className={s.primary} onClick={() => setOpen(true)}>Editar equipe</button>
      <PlSheet
        open={open}
        onOpenChange={setOpen}
        title="Editar equipe"
        description={`Nome, foto e quem faz parte. Até ${MAX_TEAM} corretores da sua unidade.`}
        footer={(
          <div className={s.foot}>
            <Link href="/equipe/transferencia" className={s.link}>Pedir transferência de corretor</Link>
            <button type="button" className={s.primary} disabled={pending || name.trim().length < 2} onClick={save}>
              {busyId === "save" ? "Salvando…" : "Salvar equipe"}
            </button>
          </div>
        )}
      >
        <div className={s.body}>
          <section aria-label="Identidade da equipe" className={`${s.card} ${s.identity}`}>
            <span className={s.avatar} aria-hidden="true">
              {image ? <img src={image} alt="" /> : initialsOf(name || "Equipe").slice(0, 1)}
            </span>
            <div className={s.identityFields}>
              <label className={s.label}>Nome da equipe
                <input className={s.input} type="text" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} />
              </label>
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(event) => pickImage(event.target.files?.[0])} />
              <button type="button" className={s.quiet} onClick={() => fileRef.current?.click()}>Trocar foto</button>
            </div>
          </section>

          <section aria-label="Corretores da equipe" className={s.card}>
            <div className={s.head}>
              <h3 className={s.title}>Corretores</h3>
              <span className={s.count}>{data.members.length} de {MAX_TEAM}</span>
            </div>
            {data.members.length === 0 ? <p className={s.empty}>Nenhum corretor na equipe ainda.</p> : null}
            {data.members.map((member) => (
              <div key={member.id} className={s.row}>
                <span className={s.rowAvatar} aria-hidden="true">{initialsOf(member.name)}</span>
                <span className={s.rowName}>{member.name}</span>
                <button type="button" className={s.small} disabled={pending} onClick={() => run(member.id, () => removeBrokerFromMyTeamAction(member.id))}>
                  {busyId === member.id ? "Tirando…" : "Tirar"}
                </button>
              </div>
            ))}
          </section>

          <section aria-label="Convidar corretor" className={s.card}>
            <h3 className={s.title}>Convidar corretor</h3>
            <label className={s.search}>
              <Search size={16} aria-hidden="true" />
              <input type="search" aria-label="Buscar corretor da unidade" placeholder="Buscar corretor da unidade" value={query} onChange={(event) => setQuery(event.target.value)} />
            </label>
            {candidates.length === 0 ? <p className={s.empty}>Nenhum corretor livre encontrado.</p> : null}
            {candidates.map((broker) => (
              <div key={broker.id} className={s.row}>
                <span className={s.rowText}>
                  <span style={{ fontSize: 14 }}>{broker.name}</span>
                  <span className={s.rowHint}>{data.branchName ?? "Sua unidade"} · {broker.supervisorName ? `equipe de ${broker.supervisorName}` : "sem equipe"}</span>
                </span>
                <button type="button" className={s.plus} aria-label={`Convidar ${broker.name}`} disabled={pending} onClick={() => run(broker.id, () => inviteBrokerToMyTeamAction({ brokerId: broker.id }))}>
                  <Plus size={16} aria-hidden="true" />
                </button>
              </div>
            ))}
          </section>

          <section aria-label="Convites pendentes" className={s.card}>
            <h3 className={s.title}>Convites pendentes</h3>
            {data.invites.length === 0 ? <p className={s.empty}>Nenhum convite esperando resposta.</p> : null}
            {data.invites.map((invite) => (
              <div key={invite.id} className={s.row}>
                <span className={s.rowText}>
                  <span style={{ fontSize: 14 }}>{invite.brokerName}</span>
                  <span className={s.rowHint}>{sinceLabel(invite.createdAt)} · aguardando aceite</span>
                </span>
                <button type="button" className={s.small} disabled={pending} onClick={() => run(invite.id, () => cancelMyTeamInviteAction(invite.id))}>
                  {busyId === invite.id ? "Cancelando…" : "Cancelar"}
                </button>
              </div>
            ))}
          </section>
        </div>
      </PlSheet>
    </>
  );
}
