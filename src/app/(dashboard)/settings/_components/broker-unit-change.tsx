"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { AppSelect } from "@/components/ui/select";
import { changeOwnBranchAction } from "../actions";

type BranchOption = { id: string; name: string };

export function BrokerUnitChange({ currentBranchId, currentBranchName, branches }: { currentBranchId: string | null; currentBranchName: string | null; branches: BranchOption[] }) {
  const router = useRouter();
  const [branchId, setBranchId] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; error: boolean } | null>(null);
  const [pending, startTransition] = useTransition();
  const choices = currentBranchId ? branches.filter((branch) => branch.id !== currentBranchId) : [];
  const selected = choices.find((branch) => branch.id === branchId);

  function confirmChange() {
    if (!branchId) return;
    startTransition(async () => {
      const result = await changeOwnBranchAction(branchId);
      setConfirmOpen(false);
      if (!result.success) {
        setFeedback({ message: result.error, error: true });
        return;
      }
      setBranchId("");
      setFeedback({ message: `Sua unidade agora é ${result.branchName}.`, error: false });
      router.refresh();
    });
  }

  return (
    <div className="grid gap-4">
      <div className="rounded-[var(--radius-card)] border border-border/70 bg-muted/20 p-4">
        <p className="text-xs text-muted-foreground">Unidade atual</p>
        <p className="mt-1 text-sm font-medium">{currentBranchName ?? "Não identificada"}</p>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          Ao mudar, seu acesso passa a seguir a nova unidade. Seus leads e seu cargo permanecem; a equipe de supervisão da unidade atual é removida.
        </p>
      </div>
      {!currentBranchId ? <p className="text-sm text-muted-foreground">Seu cadastro está sem unidade atual. Peça à gestão para corrigir o vínculo antes de mudar.</p> : choices.length ? (
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <AppSelect aria-label="Nova unidade" placeholder="Escolha uma unidade" value={branchId} onValueChange={setBranchId} options={choices.map((branch) => ({ value: branch.id, label: branch.name }))} />
          <Button type="button" disabled={!selected || pending} onClick={() => { setFeedback(null); setConfirmOpen(true); }}>
            Mudar unidade
          </Button>
        </div>
      ) : <p className="text-sm text-muted-foreground">Não há outra unidade ativa disponível nesta corretora.</p>}
      {feedback ? <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "text-sm text-destructive" : "text-sm text-success"}>{feedback.message}</p> : null}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Mudar para {selected?.name}?</DialogTitle>
            <DialogDescription>Seu escopo de unidade será atualizado. A mudança não transfere seus leads nem altera seu cargo e remove a supervisão vinculada à unidade atual.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={() => setConfirmOpen(false)}>Cancelar</Button>
            <Button type="button" disabled={pending || !selected} onClick={confirmChange}>{pending ? "Atualizando…" : "Confirmar mudança"}</Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </div>
  );
}
