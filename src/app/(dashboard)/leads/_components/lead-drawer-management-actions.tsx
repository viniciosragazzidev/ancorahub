"use client";

import { startTransition, useActionState, useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/components/ui/sonner";

import { ArrowRight, ChatCircleText, RotateCcw, Sparkle, UserSwitch } from "@/components/huge-icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ConfirmDialog } from "@/components/foundations/confirm-dialog";
import { Dialog, DialogClose, DialogDescription, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { getLeadCallAncoraBrokerStates, getLeadDutyReassignmentOptions, reassignLeadAction, assumeLeadForInvestigationAction, assumeLeadForMessagingAction, removeLeadAssignmentAction, resendLeadToSameBrokerAction } from "@/features/leads/management-actions";
import { manuallyChangeQualificationStageAction } from "@/features/leads/qualification-tab-actions";
import { useActionDialogLifecycle } from "@/hooks/use-action-dialog-lifecycle";
import { ManualQualificationDialog } from "./manual-qualification-dialog";
import { LeadAttendanceFlowStarter } from "./lead-attendance-flow-starter";
import { LeadDistributionRemoval, LeadDistributionRemovedTag } from "./lead-distribution-removal";
import a1 from "../leads-1a1.module.css";

type Broker = { id: string; name: string; branchId: string | null; branchName?: string | null };
type Branch = { id: string; name: string };
type DutyReassignmentLookup = {
  leadId: string;
  status: "loading" | "ready" | "error";
  hasActiveDuty: boolean;
  isPostSale: boolean;
  /** Pós Venda: qualquer unidade do tenant, sem filtro de ativa/aceitando leads. */
  postSaleBranches: Branch[];
  brokers: Array<Broker & { scheduleId?: string }>;
};
type ManagementMode = "reassign" | "investigate";
type ManagementCommit = {
  entity?: {
    leadId: string;
    branchId?: string | null;
    corretorId?: string | null;
    status?: string;
    distributionStatus?: string;
    distributionRemovalReason?: string | null;
    distributionRemovalNote?: string | null;
  };
};

export function LeadDrawerManagementActions({
  leadId,
  leadName,
  brokers,
  branches,
  leadBranchId,
  contextRole,
  currentStatus,
  currentDistributionStatus,
  qualificationStatus,
  qualificationState,
  currentOwner,
  distributionRemovalReason,
  distributionRemovalNote,
  onSuccess,
  onReassignOptimistic,
  onReassignRollback,
  manualAssignmentChoiceEnabled = true,
  skin1a1 = false,
}: {
  leadId: string;
  leadName?: string;
  brokers: Broker[];
  branches?: Branch[];
  leadBranchId?: string | null;
  contextRole?: string;
  currentStatus: string;
  currentDistributionStatus?: string;
  qualificationStatus?: string | null;
  qualificationState?: string | null;
  currentOwner: string | null;
  /** Set when the lead was removed from distribution (definitive until a manual assignment). */
  distributionRemovalReason?: string | null;
  distributionRemovalNote?: string | null;
  manualAssignmentChoiceEnabled?: boolean;
  onSuccess?: (result: ManagementCommit) => void;
  onReassignOptimistic?: (brokerId: string) => void;
  onReassignRollback?: () => void;
  /** Lite da gestão (27/11/2026): marcação do artifact "Leads da gestão", com os mesmos estados e Server Actions. */
  skin1a1?: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<ManagementMode>("reassign");
  const [brokerSelection, setBrokerSelection] = useState({ leadId, brokerId: "" });
  const brokerId = brokerSelection.leadId === leadId ? brokerSelection.brokerId : "";
  const setBrokerId = useCallback((nextBrokerId: string) => {
    setBrokerSelection({ leadId, brokerId: nextBrokerId });
  }, [leadId]);
  const [reason, setReason] = useState("");
  // Supervisor (1/12/2026): repassa só para a equipe, direto, com o motivo (o servidor confere tudo de novo).
  const [handoffReason, setHandoffReason] = useState("");
  const isSupervisor = contextRole === "supervisor";
  const [isAssuming, setIsAssuming] = useState(false);
  const [branchSelection, setBranchSelection] = useState({ leadId, branchId: leadBranchId ?? "" });
  const assignBranchId = branchSelection.leadId === leadId ? branchSelection.branchId : leadBranchId ?? "";
  const setAssignBranchId = useCallback((branchId: string) => {
    setBranchSelection({ leadId, branchId });
    setBrokerId("");
  }, [leadId, setBrokerId]);

  const [openQualifyDialog, setOpenQualifyDialog] = useState(false);
  const [isReverting, setIsReverting] = useState(false);
  const [removeAssignmentDialogOpen, setRemoveAssignmentDialogOpen] = useState(false);
  const [manualAssignmentDialogOpen, setManualAssignmentDialogOpen] = useState(false);
  // Estado ao vivo do Call Âncora: quem está em ligação agora (atualiza a cada 5 s com a gaveta aberta).
  const [callAncoraStates, setCallAncoraStates] = useState<Array<{ brokerId: string; inCall: boolean }>>([]);
  useEffect(() => {
    let current = true;
    const load = () => { void getLeadCallAncoraBrokerStates(leadId).then((result) => { if (current && result.success) setCallAncoraStates(result.states); }).catch(() => undefined); };
    load();
    const timer = setInterval(load, 5000);
    return () => { current = false; clearInterval(timer); };
  }, [leadId]);
  const [dutyReassignment, setDutyReassignment] = useState<DutyReassignmentLookup>({ leadId, status: "loading", hasActiveDuty: false, isPostSale: false, postSaleBranches: [], brokers: [] });

  useEffect(() => {
    let current = true;
    setDutyReassignment({ leadId, status: "loading", hasActiveDuty: false, isPostSale: false, postSaleBranches: [], brokers: [] });
    void getLeadDutyReassignmentOptions(leadId).then((result) => {
      if (!current) return;
      if (!result.success) {
        setDutyReassignment({ leadId, status: "error", hasActiveDuty: false, isPostSale: false, postSaleBranches: [], brokers: [] });
        return;
      }
      setDutyReassignment({
        leadId,
        status: "ready",
        hasActiveDuty: result.hasActiveDuty,
        isPostSale: result.isPostSale,
        postSaleBranches: result.branches,
        brokers: result.brokers,
      });
    }).catch(() => {
      if (current) setDutyReassignment({ leadId, status: "error", hasActiveDuty: false, isPostSale: false, postSaleBranches: [], brokers: [] });
    });
    return () => { current = false; };
  }, [leadId]);

  const isQualifiedOrDistributed =
    currentStatus === "distributed" ||
    ["in_contact", "contacted", "quote_sent", "negotiation", "converted", "lost"].includes(currentStatus) ||
    qualificationState === "QUALIFIED" ||
    qualificationState === "COMPLETED" ||
    (Boolean(qualificationStatus) && ["qualified", "hot", "warm", "cold", "disqualified", "not_qualified"].includes(qualificationStatus!));

  async function handleRevertToQualifying() {
    setIsReverting(true);
    const res = await manuallyChangeQualificationStageAction({
      leadId,
      targetStage: "qualificacoes",
    });
    setIsReverting(false);
    if (res.success) {
      toast.success("Lead movido de volta para a fila de qualificação!");
      router.refresh();
      onSuccess?.({});
    } else {
      toast.error(res.error ?? "Erro ao mover lead para qualificação.");
    }
  }

  const [reassignState, reassign, reassignPending] = useActionState(reassignLeadAction, {});
  const [assumeState, assume, assumePending] = useActionState(assumeLeadForInvestigationAction, {});
  const [removeAssignmentState, removeAssignment, removeAssignmentPending] = useActionState(removeLeadAssignmentAction, {});
  const [resendState, resend, resendPending] = useActionState(resendLeadToSameBrokerAction, {});
  const [resendDialogOpen, setResendDialogOpen] = useState(false);
  const handleResendSuccess = useCallback((result: typeof resendState) => {
    setResendDialogOpen(false);
    toast.success(result.message ?? "Lead reenviado ao mesmo corretor.");
    onSuccess?.(result);
  }, [onSuccess]);
  const handleResendError = useCallback((result: typeof resendState) => {
    setResendDialogOpen(false);
    if (result.error) toast.error(result.error);
    router.refresh();
  }, [router]);
  useActionDialogLifecycle({
    state: resendState,
    pending: resendPending,
    onSuccess: handleResendSuccess,
    onError: handleResendError,
  });

  const handleReassignSuccess = useCallback((result: typeof reassignState) => {
    toast.success(result.message ?? "Lead atribuído e aviso enviado ao corretor.");
    setBrokerId("");
    onSuccess?.(result);
  }, [onSuccess, setBrokerId]);
  const handleReassignError = useCallback((result: typeof reassignState) => {
    onReassignRollback?.();
    // The screen still showed an owner the lead no longer has: ask the mode now.
    if (result.needsAssignmentMode) {
      setManualAssignmentDialogOpen(true);
      return;
    }
    if (result.error) toast.error(result.error);
  }, [onReassignRollback]);
  useActionDialogLifecycle({
    state: reassignState,
    pending: reassignPending,
    onSuccess: handleReassignSuccess,
    onError: handleReassignError,
  });

  const handleAssumeSuccess = useCallback((result: typeof assumeState) => {
    toast.success("Lead assumido para investigação.");
    setReason("");
    onSuccess?.(result);
  }, [onSuccess]);
  const handleAssumeError = useCallback((result: typeof assumeState) => {
    if (result.error) toast.error(result.error);
  }, []);
  useActionDialogLifecycle({
    state: assumeState,
    pending: assumePending,
    onSuccess: handleAssumeSuccess,
    onError: handleAssumeError,
  });

  const handleRemoveAssignmentSuccess = useCallback((result: typeof removeAssignmentState) => {
    setRemoveAssignmentDialogOpen(false);
    toast.success("Atribuição removida. O lead aguardará uma nova ação manual.");
    onSuccess?.(result);
  }, [onSuccess]);
  const handleRemoveAssignmentError = useCallback((result: typeof removeAssignmentState) => {
    if (result.error) toast.error(result.error);
    // The rejection usually means the lead's real state has already moved on
    // (e.g. someone else already removed it) — refresh so the drawer stops
    // showing the stale owner/status that made the action look available.
    router.refresh();
  }, [router]);
  useActionDialogLifecycle({
    state: removeAssignmentState,
    pending: removeAssignmentPending,
    onSuccess: handleRemoveAssignmentSuccess,
    onError: handleRemoveAssignmentError,
  });

  const activeStatus = ["in_contact", "contacted", "quote_sent", "negotiation", "documentation_pending", "under_analysis", "awaiting_reply"].includes(currentStatus);
  const isDirectorOrManager = contextRole === "director" || contextRole === "manager";
  const dutyLookup = dutyReassignment.leadId === leadId ? dutyReassignment : { leadId, status: "loading" as const, hasActiveDuty: false, isPostSale: false, postSaleBranches: [], brokers: [] };
  const hasActiveDuty = dutyLookup.status === "ready" && dutyLookup.hasActiveDuty;
  const isPostSale = dutyLookup.status === "ready" && dutyLookup.isPostSale;
  const requiresBranchSelection = !hasActiveDuty && !isPostSale;
  const assignmentBrokers = hasActiveDuty || isPostSale
    ? dutyLookup.brokers
    : dutyLookup.status === "ready"
      ? brokers.filter((broker) => broker.branchId === assignBranchId)
      : [];
  // Fora do plantão e Call Âncora (09/12/2026): com plantão ativo, o diretor também pode escolher quem está fora da escala.
  const dutyIds = new Set(dutyLookup.brokers.map((broker) => broker.id));
  const callStateById = new Map(callAncoraStates.map((state) => [state.brokerId, state.inCall]));
  const outsideCandidates = hasActiveDuty ? brokers.filter((broker) => !dutyIds.has(broker.id) && broker.name !== currentOwner && Boolean(broker.branchId)) : [];
  const callAncoraBrokers = outsideCandidates.filter((broker) => callStateById.has(broker.id));
  const offDutyBrokers = outsideCandidates.filter((broker) => !callStateById.has(broker.id));
  const outsideBroker = hasActiveDuty ? outsideCandidates.find((broker) => broker.id === brokerId) : undefined;
  const callLabel = (broker: Broker) => `${broker.name}${callStateById.get(broker.id) ? " · em ligação" : " · em sessão"}`;
  const selectedDutyScheduleId = hasActiveDuty
    ? dutyLookup.brokers.find((broker) => broker.id === brokerId)?.scheduleId
    : undefined;
  const canSubmitReassignment = dutyLookup.status === "ready" && Boolean(brokerId) && brokerId !== "_none" && !reassignPending
    && (!isSupervisor || handoffReason.trim().length >= 5);
  const canRemoveAssignment = isDirectorOrManager && Boolean(currentOwner) && currentDistributionStatus === "assigned" &&
    currentStatus !== "lost" && currentStatus !== "converted";

  // Resend to the same broker (30/10): only while the broker has not started the service.
  const canResend = canRemoveAssignment && (currentStatus === "new" || currentStatus === "distributed");
  function confirmResend() {
    const data = new FormData();
    data.set("leadId", leadId);
    resend(data);
  }

  function confirmRemoveAssignment() {
    const data = new FormData();
    data.set("leadId", leadId);
    removeAssignment(data);
  }

  const handleAssumeMessaging = async () => {
    try {
      setIsAssuming(true);
      const res = await assumeLeadForMessagingAction(leadId);
      if (res.success) {
        toast.success("Você assumiu este atendimento.");
        onSuccess?.(res);
      } else if (res.error) {
        toast.error(res.error);
      }
    } catch {
      toast.error("Ocorreu um erro ao assumir o atendimento.");
    } finally {
      setIsAssuming(false);
    }
  };

  const selectedModeDescription = mode === "reassign"
    ? "Transfira a responsabilidade para outro corretor elegível. O atendimento e o SLA de primeiro contato serão reiniciados, mantendo o histórico."
    : "Assuma este caso para apurar uma exceção. Registre o motivo para manter a operação auditável.";

  const shouldAskAssignmentMode = manualAssignmentChoiceEnabled && !currentOwner && !activeStatus;
  function handleReassignSubmit(event: FormEvent<HTMLFormElement>) {
    if (shouldAskAssignmentMode) {
      event.preventDefault();
      setManualAssignmentDialogOpen(true);
      return;
    }
    onReassignOptimistic?.(brokerId);
  }

  function submitManualAssignment(assignmentMode: "direct" | "offer") {
    const data = new FormData();
    data.set("leadId", leadId);
    data.set("brokerId", brokerId);
    if (hasActiveDuty) {
      if (selectedDutyScheduleId) data.set("dutyScheduleId", selectedDutyScheduleId);
      if (outsideBroker) {
        data.set("outsideDuty", "1");
        data.set("branchId", outsideBroker.branchId ?? "");
      }
    } else if (requiresBranchSelection || (isPostSale && assignBranchId)) {
      data.set("branchId", assignBranchId);
    }
    data.set("assignmentMode", assignmentMode);
    onReassignOptimistic?.(brokerId);
    setManualAssignmentDialogOpen(false);
    startTransition(() => reassign(data));
  }

  // Diálogos de confirmação e escolha do modo: os mesmos nas duas marcações.
  const dialogs = (
    <>
      {canResend ? (
        <ConfirmDialog
          open={resendDialogOpen}
          onOpenChange={setResendDialogOpen}
          title={`Reenviar o lead para ${currentOwner}?`}
          description="O lead sai da carteira e volta na mesma hora para a mesma pessoa, com um aviso novo e um novo prazo de aceite. A oferta anterior é cancelada."
          confirmLabel="Reenviar"
          loading={resendPending}
          onConfirm={confirmResend}
        />
      ) : null}
      {canRemoveAssignment ? (
        <ConfirmDialog
          open={removeAssignmentDialogOpen}
          onOpenChange={setRemoveAssignmentDialogOpen}
          title="Remover atribuição deste lead?"
          description={`O lead deixará a carteira de ${currentOwner}. A etapa e o histórico serão preservados, e ele aguardará uma nova ação manual sem voltar à distribuição automática.`}
          confirmLabel="Remover atribuição"
          destructive
          loading={removeAssignmentPending}
          onConfirm={confirmRemoveAssignment}
        />
      ) : null}
      <ManualQualificationDialog
        open={openQualifyDialog}
        onOpenChange={setOpenQualifyDialog}
        leadId={leadId}
        leadName={leadName || "Lead"}
        brokers={brokers}
      />
      <Dialog open={manualAssignmentDialogOpen} onOpenChange={setManualAssignmentDialogOpen}>
        <DialogPopup key={manualAssignmentDialogOpen ? "manual-assignment-open" : "manual-assignment-closed"} className="sm:max-w-md">
          <DialogTitle>Como deseja atribuir este lead?</DialogTitle>
          <DialogDescription>
            Escolha se {brokerId ? assignmentBrokers.find((broker) => broker.id === brokerId)?.name ?? "o corretor selecionado" : "o corretor selecionado"} deve receber uma oferta para aceitar ou se a atribuição deve ser imediata.
          </DialogDescription>
          <div className="grid gap-2 pt-2">
            <Button type="button" disabled={!canSubmitReassignment || (requiresBranchSelection && !assignBranchId && !isSupervisor)} onClick={() => submitManualAssignment("offer")}>
              {reassignPending ? "Enviando oferta…" : "Sim, enviar oferta para aceite"}
            </Button>
            <Button type="button" variant="outline" disabled={!canSubmitReassignment || (requiresBranchSelection && !assignBranchId && !isSupervisor)} onClick={() => submitManualAssignment("direct")}>
              Atribuir direto, sem mensagem de aceite
            </Button>
            <DialogClose render={<Button type="button" variant="ghost" disabled={reassignPending}>Cancelar</Button>} />
          </div>
        </DialogPopup>
      </Dialog>
    </>
  );

  if (skin1a1) {
    const smallQuiet = `${a1.pill} ${a1.pillQuiet} ${a1.pillQuietFlat} ${a1.pillSmall}`;
    const quiet = `${a1.pill} ${a1.pillQuiet} ${a1.pillQuietFlat}`;
    const brokerPlaceholder = dutyLookup.status === "loading" ? "Consultando corretores…" : dutyLookup.status === "error" ? "Não foi possível consultar corretores" : hasActiveDuty ? "Selecione um corretor do plantão" : isPostSale || assignBranchId ? "Selecione um corretor" : "Selecione primeiro a unidade";
    const branchOptions = isPostSale ? dutyLookup.postSaleBranches : branches ?? [];
    const showBranch = !isSupervisor && !hasActiveDuty && (isPostSale || (dutyLookup.status === "ready" && requiresBranchSelection));
    const chevron = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>;
    return (
      <div className={a1.formStack}>
        {canRemoveAssignment ? (
          <div className={a1.actionRow}>
            <span title="Retira o responsável atual sem apagar a etapa nem os horários do atendimento. O lead aguardará uma nova ação manual.">Atribuição atual</span>
            <span className={a1.actionRowButtons}>
              {canResend ? (
                <button type="button" className={smallQuiet} disabled={resendPending || removeAssignmentPending} onClick={() => setResendDialogOpen(true)} aria-label={`Reenviar para ${currentOwner}`}>Reenviar</button>
              ) : null}
              <button type="button" className={`${smallQuiet} ${a1.dangerText}`} disabled={removeAssignmentPending || resendPending} onClick={() => setRemoveAssignmentDialogOpen(true)}>Remover atribuição</button>
            </span>
          </div>
        ) : null}

        {!currentOwner && isDirectorOrManager && distributionRemovalReason ? (
          <div className={a1.slot}>
            <div className={a1.actionRow}>
              <span>Fora da distribuição</span>
              <LeadDistributionRemovedTag reason={distributionRemovalReason} note={distributionRemovalNote} />
            </div>
            {distributionRemovalNote ? <p className={a1.hint} style={{ whiteSpace: "pre-line" }}>{distributionRemovalNote}</p> : null}
            <p className={a1.hint}>Não recebe ofertas automáticas. Para voltar, atribua manualmente a um corretor abaixo.</p>
          </div>
        ) : null}
        {!currentOwner && isDirectorOrManager && !distributionRemovalReason ? <LeadAttendanceFlowStarter leadId={leadId} /> : null}
        {!currentOwner && isDirectorOrManager && !distributionRemovalReason ? <LeadDistributionRemoval leadId={leadId} leadName={leadName} onSuccess={onSuccess} /> : null}

        {activeStatus || !isQualifiedOrDistributed ? (
          <div className={a1.grid2Actions}>
            {activeStatus ? (
              <button type="button" className={quiet} onClick={handleAssumeMessaging} disabled={isAssuming} title={`Atendimento ativo com ${currentOwner || "outro corretor"}. Você assume a conversa para si.`}>
                {isAssuming ? "Assumindo…" : "Assumir atendimento"}
              </button>
            ) : null}
            {!isQualifiedOrDistributed ? (
              <>
                <button type="button" className={quiet} disabled={isReverting} onClick={handleRevertToQualifying}>{isReverting ? "Movendo…" : "Mover p/ qualificação"}</button>
                <button type="button" className={quiet} onClick={() => setOpenQualifyDialog(true)}>Qualificar lead</button>
              </>
            ) : null}
          </div>
        ) : null}

        <div className={a1.seg} role="group" aria-label="Tipo de intervenção">
          <button type="button" className={a1.segbtn} aria-pressed={mode === "reassign"} onClick={() => setMode("reassign")}>Reatribuir</button>
          <button type="button" className={a1.segbtn} aria-pressed={mode === "investigate"} onClick={() => setMode("investigate")}>Investigar</button>
        </div>
        <p className={a1.hint}>{selectedModeDescription}</p>

        {mode === "reassign" ? (
          <form action={reassign} className={a1.formStack} onSubmit={handleReassignSubmit}>
            <input name="leadId" type="hidden" value={leadId} />
            <input name="brokerId" type="hidden" value={brokerId} />
            {hasActiveDuty ? <input name="dutyScheduleId" type="hidden" value={selectedDutyScheduleId ?? ""} /> : null}
            {outsideBroker ? <><input name="outsideDuty" type="hidden" value="1" /><input name="branchId" type="hidden" value={outsideBroker.branchId ?? ""} /></> : null}
            {showBranch ? (
              <>
                <input name="branchId" type="hidden" value={assignBranchId} />
                <label className={a1.field}>
                  Unidade de destino
                  <span className={a1.selectWrap}>
                    <select
                      className={a1.input}
                      value={assignBranchId}
                      onChange={(event) => (isPostSale ? setBranchSelection({ leadId, branchId: event.target.value }) : setAssignBranchId(event.target.value))}
                    >
                      <option value="">{isPostSale ? "Manter a unidade atual" : "Selecione uma unidade ativa"}</option>
                      {branchOptions.map((branch) => (
                        <option key={branch.id} value={branch.id}>{isPostSale && branch.id === leadBranchId ? `${branch.name} (atual)` : branch.name}</option>
                      ))}
                    </select>
                    {chevron}
                  </span>
                </label>
              </>
            ) : null}
            <label className={a1.field}>
              {hasActiveDuty ? "Corretor do plantão" : "Novo responsável"}
              <span className={a1.selectWrap}>
                <select className={a1.input} disabled={dutyLookup.status !== "ready"} value={brokerId} onChange={(event) => setBrokerId(event.target.value)}>
                  <option value="">{brokerPlaceholder}</option>
                  {assignmentBrokers.length === 0 ? (
                    <option value="_none" disabled>{isPostSale ? "Nenhum corretor ativo disponível" : hasActiveDuty ? "Nenhum corretor elegível neste plantão" : "Nenhum corretor ativo nesta unidade"}</option>
                  ) : (
                    assignmentBrokers.map((broker) => <option key={broker.id} value={broker.id}>{broker.name}</option>)
                  )}
                  {callAncoraBrokers.length > 0 ? <optgroup label="No Call Âncora agora">{callAncoraBrokers.map((broker) => <option key={broker.id} value={broker.id}>{callLabel(broker)}</option>)}</optgroup> : null}
                  {offDutyBrokers.length > 0 ? <optgroup label="Fora do plantão">{offDutyBrokers.map((broker) => <option key={broker.id} value={broker.id}>{broker.name}</option>)}</optgroup> : null}
                </select>
                {chevron}
              </span>
            </label>
            {isSupervisor ? (
              <label className={a1.field}>
                Motivo do repasse
                <input className={a1.input} name="reason" required minLength={5} maxLength={300} placeholder="Ex.: corretor de folga hoje" value={handoffReason} onChange={(event) => setHandoffReason(event.target.value)} />
              </label>
            ) : null}
            {isSupervisor ? <p className={a1.hint}>Só para corretores da sua equipe, na mesma unidade do lead.</p> : null}
            {isPostSale ? <p className={a1.hint}>Lead da Pós Venda: escolha qualquer unidade e qualquer corretor ativo, sem restrições. Na mesma unidade ele continua na fila Pós Venda.</p> : null}
            {dutyLookup.status === "error" ? <p role="alert" className={a1.errorText}>Não foi possível consultar os corretores desta fila. Atualize a gaveta e tente de novo.</p> : null}
            {hasActiveDuty && assignmentBrokers.length === 0 ? <p className={a1.hint}>A fila está vinculada a um plantão ativo, mas não há corretores elegíveis agora.</p> : null}
            <button type="submit" className={`${a1.pill} ${a1.pillPrimary} ${a1.fullWidth}`} disabled={!canSubmitReassignment || (requiresBranchSelection && !assignBranchId && !isSupervisor)}>
              {reassignPending ? "Reatribuindo…" : "Confirmar reatribuição"}
            </button>
          </form>
        ) : (
          <form action={assume} className={a1.formStack}>
            <input name="leadId" type="hidden" value={leadId} />
            <label className={a1.field}>
              Motivo da investigação
              <input className={a1.input} name="reason" onChange={(event) => setReason(event.target.value)} placeholder="Ex.: divergência na distribuição" value={reason} />
            </label>
            <button type="submit" className={`${a1.pill} ${a1.pillPrimary} ${a1.fullWidth}`} disabled={reason.trim().length < 3 || assumePending || currentStatus === "lost"}>
              {assumePending ? "Registrando…" : "Assumir investigação"}
            </button>
          </form>
        )}
        {dialogs}
      </div>
    );
  }

  return (
    <div className="space-y-4 pt-2">
      {canRemoveAssignment ? (
        <div className="rounded-[var(--radius-card)] border border-warning/25 bg-warning/[0.04] p-3 space-y-2">
          <div className="flex items-center gap-2">
            <UserSwitch className="size-4 text-warning" />
            <p className="text-xs font-semibold text-foreground">Atribuição atual</p>
          </div>
          <p className="text-xs leading-normal text-muted-foreground">
            Retira o responsável atual sem apagar a etapa nem os horários do atendimento. O lead aguardará uma nova ação manual.
          </p>
          {canResend ? (
            <Button
              className="w-full justify-center gap-2 text-xs"
              disabled={resendPending || removeAssignmentPending}
              onClick={() => setResendDialogOpen(true)}
              type="button"
              variant="outline"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Reenviar para {currentOwner}
            </Button>
          ) : null}
          <Button
            className="w-full justify-center gap-2 text-xs"
            disabled={removeAssignmentPending || resendPending}
            onClick={() => setRemoveAssignmentDialogOpen(true)}
            type="button"
            variant="outline"
          >
            Remover atribuição
          </Button>
          {canResend ? (
            <ConfirmDialog
              open={resendDialogOpen}
              onOpenChange={setResendDialogOpen}
              title={`Reenviar o lead para ${currentOwner}?`}
              description="O lead sai da carteira e volta na mesma hora para a mesma pessoa, com um aviso novo e um novo prazo de aceite. A oferta anterior é cancelada."
              confirmLabel="Reenviar"
              loading={resendPending}
              onConfirm={confirmResend}
            />
          ) : null}
          <ConfirmDialog
            open={removeAssignmentDialogOpen}
            onOpenChange={setRemoveAssignmentDialogOpen}
            title="Remover atribuição deste lead?"
            description={`O lead deixará a carteira de ${currentOwner}. A etapa e o histórico serão preservados, e ele aguardará uma nova ação manual sem voltar à distribuição automática.`}
            confirmLabel="Remover atribuição"
            destructive
            loading={removeAssignmentPending}
            onConfirm={confirmRemoveAssignment}
          />
        </div>
      ) : null}

      {!currentOwner && isDirectorOrManager && distributionRemovalReason ? (
        <div className="space-y-2 rounded-[var(--radius-card)] border border-border/70 bg-card p-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold text-foreground">Fora da distribuição</p>
            <LeadDistributionRemovedTag reason={distributionRemovalReason} note={distributionRemovalNote} />
          </div>
          {distributionRemovalNote ? <p className="whitespace-pre-line text-xs leading-normal text-muted-foreground">{distributionRemovalNote}</p> : null}
          <p className="text-xs leading-normal text-muted-foreground">Não recebe ofertas automáticas. Para voltar, atribua manualmente a um corretor abaixo.</p>
        </div>
      ) : null}
      {!currentOwner && isDirectorOrManager && !distributionRemovalReason ? <LeadAttendanceFlowStarter leadId={leadId} /> : null}
      {!currentOwner && isDirectorOrManager && !distributionRemovalReason ? <LeadDistributionRemoval leadId={leadId} leadName={leadName} onSuccess={onSuccess} /> : null}

      {/* Seção de assumir atendimento se já estiver ativo */}
      {activeStatus && (
        <div className="rounded-[var(--radius-card)] border border-primary/25 bg-primary/[0.02] p-3 space-y-2">
          <p className="text-xs text-muted-foreground leading-normal">
            Atendimento ativo com <strong className="text-foreground">{currentOwner || "outro corretor"}</strong>. Como gestor/diretor, você pode assumir a conversa para si.
          </p>
          <Button
            className="w-full justify-center text-xs h-9"
            onClick={handleAssumeMessaging}
            disabled={isAssuming}
            variant="outline"
          >
            <ChatCircleText className="size-4 mr-1.5" />
            {isAssuming ? "Assumindo..." : "Assumir atendimento (Conversa)"}
          </Button>
        </div>
      )}

      {/* Seção de Controle de Estágio e Qualificação */}
      {!isQualifiedOrDistributed && (
        <div className="rounded-[var(--radius-card)] border border-border/70 bg-card p-3 space-y-2">
          <p className="text-xs font-semibold text-foreground">Estágio & Qualificação do Lead</p>
          <p className="text-xs text-muted-foreground">
            Altere manualmente a etapa deste lead entre a fila de qualificação IA e o status de lead qualificado.
          </p>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-10 text-xs gap-1"
              disabled={isReverting}
              onClick={handleRevertToQualifying}
            >
              <RotateCcw className="size-3.5 text-amber-500" />
              {isReverting ? "Movendo..." : "Mover p/ Qualificação"}
            </Button>

            <Button
              type="button"
              variant="default"
              size="sm"
              className="h-10 text-xs gap-1 font-medium"
              onClick={() => setOpenQualifyDialog(true)}
            >
              <Sparkle className="size-3.5" />
              Qualificar Lead
            </Button>
          </div>
        </div>
      )}

      <ManualQualificationDialog
        open={openQualifyDialog}
        onOpenChange={setOpenQualifyDialog}
        leadId={leadId}
        leadName={leadName || "Lead"}
        brokers={brokers}
      />

      {/* Seletor de modo */}
      <div className="inline-flex w-full rounded-[var(--radius-card)] border border-border/80 bg-muted/50 p-1" role="group" aria-label="Tipo de intervenção">
        <Button className="h-10 flex-1 text-xs" onClick={() => setMode("reassign")} size="sm" type="button" variant={mode === "reassign" ? "secondary" : "ghost"}>Reatribuir</Button>
        <Button className="h-10 flex-1 text-xs" onClick={() => setMode("investigate")} size="sm" type="button" variant={mode === "investigate" ? "secondary" : "ghost"}>Investigar</Button>
      </div>

      <p className="text-xs leading-normal text-muted-foreground">{selectedModeDescription}</p>

      {mode === "reassign" ? (
        <form action={reassign} className="space-y-3" onSubmit={handleReassignSubmit}>
          <input name="leadId" type="hidden" value={leadId} />
          <input name="brokerId" type="hidden" value={brokerId} />
          {hasActiveDuty ? (
            <input name="dutyScheduleId" type="hidden" value={selectedDutyScheduleId ?? ""} />
          ) : isPostSale ? (
            <>
              <input name="branchId" type="hidden" value={assignBranchId} />
              <div className="space-y-1.5">
                <Label htmlFor="lead-reassign-branch-drawer" className="text-xs">Unidade de destino</Label>
                <Select onValueChange={(value) => setBranchSelection({ leadId, branchId: value ?? "" })} value={assignBranchId}>
                  <SelectTrigger id="lead-reassign-branch-drawer" className="h-9 text-xs" aria-label="Selecionar unidade de destino">
                    <SelectValue placeholder="Manter a unidade atual" />
                  </SelectTrigger>
                  <SelectContent>
                    {dutyLookup.postSaleBranches.map((branch) => (
                      <SelectItem key={branch.id} value={branch.id} className="text-xs">{branch.id === leadBranchId ? `${branch.name} (atual)` : branch.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </>
          ) : dutyLookup.status === "ready" && requiresBranchSelection ? (
            <>
              <input name="branchId" type="hidden" value={assignBranchId} />
              <div className="space-y-1.5">
                <Label htmlFor="lead-reassign-branch-drawer" className="text-xs">Unidade de destino</Label>
                <Select onValueChange={(value) => setAssignBranchId(value ?? "")} value={assignBranchId}>
                  <SelectTrigger id="lead-reassign-branch-drawer" className="h-9 text-xs" aria-label="Selecionar unidade de destino">
                    <SelectValue placeholder="Selecione uma unidade ativa" />
                  </SelectTrigger>
                  <SelectContent>
                    {branches?.map((branch) => (
                      <SelectItem key={branch.id} value={branch.id} className="text-xs">{branch.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="lead-reassign-broker-drawer" className="text-xs">
              {hasActiveDuty ? "Corretor do plantão" : "Novo responsável"}
            </Label>
            <Select disabled={dutyLookup.status !== "ready"} name="brokerId" onValueChange={(value) => setBrokerId(value ?? "")} value={brokerId}>
              <SelectTrigger id="lead-reassign-broker-drawer" className="h-9 text-xs">
                <SelectValue placeholder={dutyLookup.status === "loading" ? "Consultando corretores…" : dutyLookup.status === "error" ? "Não foi possível consultar corretores" : hasActiveDuty ? "Selecione um corretor do plantão" : isPostSale || assignBranchId ? "Selecione um corretor" : "Selecione primeiro a unidade"} />
              </SelectTrigger>
              <SelectContent>
                {assignmentBrokers.length === 0 ? (
                  <SelectItem value="_none" disabled>{isPostSale ? "Nenhum corretor ativo disponível" : hasActiveDuty ? "Nenhum corretor elegível neste plantão" : "Nenhum corretor ativo nesta unidade"}</SelectItem>
                ) : (
                  assignmentBrokers.map((broker) => (
                    <SelectItem key={broker.id} value={broker.id} className="text-xs">
                      {broker.name}
                    </SelectItem>
                  ))
                )}
                {callAncoraBrokers.map((broker) => <SelectItem key={broker.id} value={broker.id} className="text-xs">{callLabel(broker)}</SelectItem>)}
                {offDutyBrokers.map((broker) => <SelectItem key={broker.id} value={broker.id} className="text-xs">{broker.name} · fora do plantão</SelectItem>)}
              </SelectContent>
            </Select>
            {outsideBroker ? <><input name="outsideDuty" type="hidden" value="1" /><input name="branchId" type="hidden" value={outsideBroker.branchId ?? ""} /></> : null}
          </div>
          {isPostSale ? <p className="text-xs text-muted-foreground">Lead da Pós Venda: escolha qualquer unidade e qualquer corretor ativo, sem restrições. Na mesma unidade ele continua na fila Pós Venda.</p> : null}
          {dutyLookup.status === "error" ? <p role="alert" className="text-xs text-destructive">Não foi possível consultar os corretores desta fila. Atualize o drawer e tente novamente.</p> : null}
          {hasActiveDuty && assignmentBrokers.length === 0 ? <p className="text-xs text-muted-foreground">A fila está vinculada a um plantão ativo, mas não há corretores elegíveis agora.</p> : null}
          <Button className="w-full justify-between h-9 text-xs" disabled={!canSubmitReassignment || (requiresBranchSelection && !assignBranchId && !isSupervisor)} type="submit" variant="success">
            {reassignPending ? "Reatribuindo..." : "Confirmar reatribuição"}<ArrowRight className="size-4" />
          </Button>
        </form>
      ) : (
        <form action={assume} className="space-y-3">
          <input name="leadId" type="hidden" value={leadId} />
          <div className="space-y-1.5">
            <Label htmlFor="lead-investigation-reason-drawer" className="text-xs">Motivo da investigação</Label>
            <Input id="lead-investigation-reason-drawer" name="reason" onChange={(event) => setReason(event.target.value)} placeholder="Ex.: divergência na distribuição" value={reason} className="h-9 text-xs" />
          </div>
          <Button className="w-full justify-between h-9 text-xs" disabled={reason.trim().length < 3 || assumePending || currentStatus === "lost"} type="submit" variant="secondary">
            {assumePending ? "Registrando..." : "Assumir investigação"}<ArrowRight className="size-4" />
          </Button>
        </form>
      )}

      <Dialog open={manualAssignmentDialogOpen} onOpenChange={setManualAssignmentDialogOpen}>
        <DialogPopup key={manualAssignmentDialogOpen ? "manual-assignment-open" : "manual-assignment-closed"} className="sm:max-w-md">
          <DialogTitle>Como deseja atribuir este lead?</DialogTitle>
          <DialogDescription>
            Escolha se {brokerId ? assignmentBrokers.find((broker) => broker.id === brokerId)?.name ?? "o corretor selecionado" : "o corretor selecionado"} deve receber uma oferta para aceitar ou se a atribuição deve ser imediata.
          </DialogDescription>
          <div className="grid gap-2 pt-2">
            <Button type="button" disabled={!canSubmitReassignment || (requiresBranchSelection && !assignBranchId && !isSupervisor)} onClick={() => submitManualAssignment("offer")}>
              {reassignPending ? "Enviando oferta…" : "Sim, enviar oferta para aceite"}
            </Button>
            <Button type="button" variant="outline" disabled={!canSubmitReassignment || (requiresBranchSelection && !assignBranchId && !isSupervisor)} onClick={() => submitManualAssignment("direct")}>
              Atribuir direto, sem mensagem de aceite
            </Button>
            <DialogClose render={<Button type="button" variant="ghost" disabled={reassignPending}>Cancelar</Button>} />
          </div>
        </DialogPopup>
      </Dialog>
    </div>
  );
}
