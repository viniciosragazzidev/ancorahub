"use client";

import { CalendarDays, ShieldAlert } from "@/components/icons";
import { VivoStrip } from "@/components/lite/vivo";
import { DutyPassPicker } from "./duty-pass-picker";
import { plantaoDone, plantaoFailed } from "./plantao-feedback";
import { toast } from "@/components/ui/sonner";
import { Suspense, useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowSquareOut,
  CalendarCheck,
  ChevronDownIcon,
  Copy,
  Loader2Icon,
  PencilSimple,
  Plus,
  Trash,
} from "@/components/huge-icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { defaultPresencePhotoRequired, resolvePresencePhotoRequired, type SchedulePresencePhotoChoice, type UnitPresencePhotoDefault } from "@/features/lead-distribution/duty-presence-domain";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatCard } from "@/components/dashboard/metric-card";
import { AppSelect } from "@/components/ui/select";
import { assignmentShift, DEFAULT_SHIFT_SPLIT_AT, dutyShifts, worksInShift, type DutyShiftKey } from "@/features/lead-distribution/duty-shifts";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPopup,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetSection,
  SheetSectionHeader,
  SheetSectionLabel,
  SheetTitle,
} from "@/components/ui/sheet";
import { PersonInitials } from "@/components/ui/person-chip";
import type { DutyRosterSnapshot } from "@/features/lead-distribution/roster-queries";
import {
  archiveDutyScheduleAction,
  createDutyScheduleAction,
  deleteDutyScheduleAction,
  duplicateDutyScheduleAction,
  restoreDutyScheduleAction,
  toggleDutyScheduleAction,
  updateDutyScheduleAction,
  type DutyActionState,
} from "@/features/lead-distribution/duty-actions";
import {
  createRosterAssignmentAction,
  moveRosterAssignmentAction,
  removeRosterAssignmentAction,
} from "@/features/lead-distribution/roster-actions";
import {
  addPendingRosterEntryAction,
  listPendingRosterForScheduleAction,
  removePendingRosterEntryAction,
} from "@/features/lead-distribution/duty-roster-pending-actions";
import { cn } from "@/lib/utils";
import { getDutyCoverage } from "@/features/lead-distribution/domain";
import { monthCoverage, monthShiftProgress, summarizeDutyDays } from "@/features/lead-distribution/monthly-duty-plan";
import { DutyMonthCalendar } from "./duty-month-calendar";
import { MonthlyDutyPlanner, monthLabel, useMonthlyDutyPlans } from "./monthly-duty-planner";
import { DutyTypeDialog, DutyTypesSheet, DutyTypeTag, MODALITY_LABEL, typeUnitsLabel } from "./duty-type-ui";
import { getOperationalMonthKey } from "./duty-schedule-month-groups";
import { DutyQueueOrderBoard, DutyQueueOrderBoardLoading, StreamedDutyQueueOrderBoard } from "./duty-queue-order-board";
import type { DutyQueueOrderPreview } from "@/features/lead-distribution/duty-queue-order-queries";
import { useDirectorLitePage } from "@/components/arc/use-director-lite-page";
import directorLiteStyles from "./director-duty-operations.module.css";
import { UNIT_PHOTO_OPTIONS, UnitPhotoDefaultsButton, UnitPhotoDefaultsSheet } from "./unit-photo-defaults-dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { LiteActionButton } from "@/components/lite/controls/action-button";
import { ChevronIcon, CloseIcon, DotsIcon, PlConfirm, PlField, PlInfo, PlMenu, PlSection, PlSegmented, PlSelect, PlSheet, PlSwitch, PlusIcon, SearchIcon, TypeDot, initials, pl } from "./plantoes-1a1-kit";

type Snapshot = DutyRosterSnapshot;
type Schedule = Snapshot["schedules"][number];
type DutyAction = (previous: DutyActionState, formData: FormData) => Promise<DutyActionState>;

const DAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;
const DAYS_FULL = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"] as const;
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

function dateInputValue(value: Date | null) {
  if (!value) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(value);
}

/**
 * The one date a plantão happens on, when it has a single one (the default
 * kind: "PME 25/09"). A rule whose period holds no date of its weekday (a
 * broken edit) resolves to its first possible date so it can be fixed with one
 * field. Weekly rules (two or more dates, or no end) return null.
 */
function singleDutyDate(schedule: Pick<Schedule, "validFrom" | "validUntil" | "dayOfWeek">) {
  if (!schedule.validUntil) return null;
  const from = dateInputValue(schedule.validFrom);
  const last = dateInputValue(lastIncludedDay(schedule.validUntil));
  const dates: string[] = [];
  for (let key = from; key <= last && dates.length < 2; key = addDaysKey(key, 1)) {
    if (new Date(`${key}T12:00:00Z`).getUTCDay() === schedule.dayOfWeek) dates.push(key);
  }
  if (dates.length === 1) return dates[0];
  if (dates.length === 0) {
    let key = from;
    while (new Date(`${key}T12:00:00Z`).getUTCDay() !== schedule.dayOfWeek) key = addDaysKey(key, 1);
    return key;
  }
  return null;
}

function isSingleDaySchedule(schedule: Pick<Schedule, "validFrom" | "validUntil" | "dayOfWeek">) {
  return singleDutyDate(schedule) !== null;
}

function addDaysKey(dateKey: string, days: number) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** Every date in [from, until] whose weekday is selected (capped to keep a batch sane). */
function datesInRange(from: string, until: string, weekdays: number[], limit = 93) {
  const dates: string[] = [];
  if (!from || !until || until < from) return dates;
  for (let key = from; key <= until && dates.length <= limit; key = addDaysKey(key, 1)) {
    if (weekdays.includes(new Date(`${key}T12:00:00Z`).getUTCDay())) dates.push(key);
  }
  return dates;
}

function dateTag(dateKey: string) {
  return `${DAYS[new Date(`${dateKey}T12:00:00Z`).getUTCDay()]} ${dateKey.slice(8, 10)}/${dateKey.slice(5, 7)}`;
}

/** `validUntil` is the exclusive instant after the last day: show that last day. */
function lastIncludedDay(value: Date | null) {
  return value ? new Date(value.getTime() - 1) : null;
}

function dateLabel(value: Date | null) {
  if (!value) return "Sem término";
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeZone: "America/Sao_Paulo",
  }).format(value);
}

type RosterEntry = { id: string; brokerId: string; brokerName: string; dayOfWeek: number; startsAt: string; endsAt: string; published: boolean };

/**
 * Everyone on the plantão, as one list: the brokers added here plus the ones
 * the month's escala placed on it (from today on). A broker appears once.
 */
function plantaoRoster(snapshot: Snapshot, scheduleId: string): RosterEntry[] {
  const today = dateInputValue(new Date());
  const plantao = snapshot.schedules.find((schedule) => schedule.id === scheduleId);
  const entries: RosterEntry[] = [
    ...snapshot.assignments.filter((row) => row.scheduleId === scheduleId).map((row) => ({ ...row, published: false })),
    // Monthly-plan rows follow the plantão's own hours.
    ...snapshot.publishedAssignments.filter((row) => row.scheduleId === scheduleId && row.dutyDate >= today).map((row) => ({
      ...row, published: true, dayOfWeek: plantao?.dayOfWeek ?? 0, startsAt: plantao?.startsAt ?? "", endsAt: plantao?.endsAt ?? "",
    })),
  ].map((row) => ({ id: row.id, brokerId: row.brokerId, brokerName: row.brokerName, dayOfWeek: row.dayOfWeek, startsAt: row.startsAt, endsAt: row.endsAt, published: row.published }));
  // Weekly and published add up (2026-10-09): everyone listed is on duty.
  const seen = new Set<string>();
  return entries.filter((entry) => !seen.has(entry.brokerId) && seen.add(entry.brokerId));
}

function coverageLabel(schedule: Schedule, snapshot: Snapshot) {
  return getDutyCoverage(plantaoRoster(snapshot, schedule.id).length, schedule.minimumBrokers);
}

function actionLabel(action: string) {
  const labels: Record<string, string> = {
    "duty_schedule.created": "Plantão criado",
    "duty_schedule.updated": "Regra atualizada",
    "duty_schedule.activated": "Plantão ativado",
    "duty_schedule.deactivated": "Plantão desativado",
    "duty_schedule.archived": "Plantão arquivado",
    "duty_schedule.restored": "Plantão restaurado",
    "duty_schedule.duplicated": "Plantão duplicado",
  };
  return labels[action] ?? action;
}

function StatusBadge({ status }: { status: string }) {
  if (status === "active") return <Badge variant="success">Ativo</Badge>;
  if (status === "archived") return <Badge variant="outline">Arquivado</Badge>;
  return <Badge variant="secondary">Inativo</Badge>;
}

type PendingPerson = { id: string; name: string; internalCode: string | null; branchName: string | null };

const UNIT_PHOTO_LABEL = Object.fromEntries(UNIT_PHOTO_OPTIONS.map((option) => [option.value, option.label])) as Record<UnitPresencePhotoDefault, string>;
const PHOTO_EFFECT = (required: boolean) => (required ? "exige foto" : "sem foto");

/**
 * O que a opção "Padrão" do plantão vai valer de fato (25/11): a regra da unidade ou, sem ela, a modalidade.
 * Plantão de todas as unidades: cada corretor segue a regra da unidade dele.
 */
function presencePhotoDefaultSummary(snapshot: Snapshot, branchId: string | null, mode: "online" | "presencial") {
  const byMode = defaultPresencePhotoRequired(mode);
  const unitDefaults: Record<string, UnitPresencePhotoDefault> = snapshot.unitPhotoDefaults ?? {};
  const modeHint = `segue a modalidade (${mode === "presencial" ? "presencial com foto" : "online com um toque"})`;
  if (branchId) {
    const unit = unitDefaults[branchId] ?? null;
    const required = resolvePresencePhotoRequired(mode, null, unit);
    return {
      label: `Padrão da unidade: ${PHOTO_EFFECT(required)}`,
      hint: unit ? `A unidade está em "${UNIT_PHOTO_LABEL[unit]}". Mudou lá, muda aqui.` : `A unidade não tem regra própria: ${modeHint}.`,
    };
  }
  const configured = snapshot.branches.filter((branch) => unitDefaults[branch.id]);
  if (!configured.length) return { label: `Padrão da unidade: ${PHOTO_EFFECT(byMode)}`, hint: `Nenhuma unidade tem regra própria: ${modeHint}.` };
  const names = (value: UnitPresencePhotoDefault) => configured.filter((branch) => unitDefaults[branch.id] === value).map((branch) => branch.name).join(", ");
  const always = names("always");
  const never = names("never");
  return {
    label: "Padrão da unidade de cada corretor",
    hint: [always ? `Exige foto: ${always}.` : "", never ? `Sem foto: ${never}.` : "", `As outras unidades: ${PHOTO_EFFECT(byMode)}.`].filter(Boolean).join(" "),
  };
}

function DutyFormSheet({
  open,
  onOpenChange,
  schedule,
  snapshot,
  queues,
  defaultStartDate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  schedule: Schedule | null;
  snapshot: Snapshot;
  queues: QueueOption[];
  /** YYYY-MM-DD used as "a partir de" when creating from a month view. */
  defaultStartDate?: string;
}) {
  const router = useRouter();
  const directorLite = useDirectorLitePage();
  const [pending, startTransition] = useTransition();
  const activeTypes =snapshot.types.filter((type) => type.status === "active" || type.id === schedule?.typeId);
  // The type comes first (DEC-138): it fills name, modality, hours and coverage.
  const [typeId, setTypeId] = useState<string>(() => schedule?.typeId ?? "");
  const [typeDialogOpen, setTypeDialogOpen] = useState(false);
  const selectedType = snapshot.types.find((type) => type.id === typeId) ?? null;
  const [fields, setFields] = useState(() => ({
    name: schedule?.name ?? "",
    attendanceMode: (schedule?.attendanceMode === "presencial" ? "presencial" : "online") as "online" | "presencial",
    startsAt: schedule?.startsAt.slice(0, 5) ?? "09:00",
    endsAt: schedule?.endsAt.slice(0, 5) ?? "19:00",
    minimumBrokers: String(schedule?.minimumBrokers ?? 1),
    maximumBrokers: schedule?.maximumBrokers == null ? "" : String(schedule.maximumBrokers),
  }));
  const setField = (patch: Partial<typeof fields>) => setFields((current) => ({ ...current, ...patch }));
  // "Exigir foto na confirmação" (25/11): plantão > unidade > modalidade. "Padrão" segue a unidade.
  const [photoChoice, setPhotoChoice] = useState<SchedulePresencePhotoChoice>(() => schedule?.presencePhotoChoice ?? "default");
  const [autoApprove, setAutoApprove] = useState<boolean>(() => schedule?.presenceAutoApprove ?? true);
  const photoDefault = presencePhotoDefaultSummary(snapshot, schedule?.branchId ?? (snapshot.branches.length === 1 ? snapshot.branches[0].id : null), fields.attendanceMode);
  function chooseType(id: string) {
    setTypeId(id);
    const type = snapshot.types.find((item) => item.id === id);
    if (!type || schedule) return;
    setFields((current) => ({
      name: !current.name || snapshot.types.some((item) => item.name === current.name) ? type.name : current.name,
      attendanceMode: type.attendanceMode,
      startsAt: type.defaultStartsAt,
      endsAt: type.defaultEndsAt,
      minimumBrokers: String(type.defaultMinimumBrokers),
      maximumBrokers: type.defaultMaximumBrokers == null ? "" : String(type.defaultMaximumBrokers),
    }));
  }
  // A type just created shows up after the refresh: select it then.
  const [pendingTypeId, setPendingTypeId] = useState<string | null>(null);
  useEffect(() => {
    if (pendingTypeId && snapshot.types.some((type) => type.id === pendingTypeId)) {
      const id = pendingTypeId;
      queueMicrotask(() => { setPendingTypeId(null); chooseType(id); });
    }
  });
  // "Possui turnos": two plantões per day (start-13:30 and 13:30-end).
  const [twoShifts, setTwoShifts] = useState(false);
  const shiftsFit = fields.startsAt < DEFAULT_SHIFT_SPLIT_AT && fields.endsAt > DEFAULT_SHIFT_SPLIT_AT;
  // New plantões are one-day plantões by default: a range becomes one per date.
  const [mode, setMode] = useState<"dates" | "weekly">(() => (schedule && !isSingleDaySchedule(schedule) ? "weekly" : "dates"));
  const [selectedDays, setSelectedDays] = useState<number[]>(() => (schedule ? [schedule.dayOfWeek] : [1, 2, 3, 4, 5]));
  const initialDate = schedule ? singleDutyDate(schedule) ?? dateInputValue(schedule.validFrom) : defaultStartDate ?? dateInputValue(new Date());
  const [rangeFrom, setRangeFrom] = useState(initialDate);
  const [rangeUntil, setRangeUntil] = useState(initialDate);
  const rangeDates = useMemo(() => (mode === "dates" && !schedule ? datesInRange(rangeFrom, rangeUntil, selectedDays) : []), [mode, rangeFrom, rangeUntil, schedule, selectedDays]);
  // Dias tirados antes de criar (feriado, reunião...): esses dias não ganham plantão.
  const [excludedDates, setExcludedDates] = useState<string[]>([]);
  const plannedDates = useMemo(() => rangeDates.filter((date) => !excludedDates.includes(date)), [excludedDates, rangeDates]);
  const excludedInRange = useMemo(() => rangeDates.filter((date) => excludedDates.includes(date)), [excludedDates, rangeDates]);
  const toggleExcludedDate = (date: string) => setExcludedDates((current) => (current.includes(date) ? current.filter((item) => item !== date) : [...current, date]));
  // Only offered at creation: picking a queue here is a shortcut for the same
  // "Exclusividade de Plantão" checklist the queue editor already has.
  // The queue that receives this plantão (kept in sync with Filas → Exclusividade de Plantão).
  const [queueIds, setQueueIds] = useState<string[]>(() => schedule?.linkedQueues?.map((queue) => queue.id) ?? (schedule?.linkedQueueId ? [schedule.linkedQueueId] : []));
  // Morning/afternoon shifts: brokers are put on one of them (or the whole day).
  const [splitOn, setSplitOn] = useState(Boolean(schedule?.shiftSplitAt));
  const [splitAt, setSplitAt] = useState(schedule?.shiftSplitAt ?? DEFAULT_SHIFT_SPLIT_AT);
  const toggleQueue = (id: string, checked: boolean) => setQueueIds((current) => (checked ? [...new Set([...current, id])] : current.filter((item) => item !== id)));
  // A linked queue that is no longer active still shows by name.
  const queueChoices = [
    ...queues,
    ...(schedule?.linkedQueues ?? []).filter((linked) => !queues.some((queue) => queue.id === linked.id)),
  ];
  const tooManyDates = plannedDates.length > 93;
  const needsType = !schedule && !typeId;
  const canSubmit = !needsType && (!twoShifts || shiftsFit) && (mode === "dates" && !schedule ? plannedDates.length > 0 && !tooManyDates : selectedDays.length > 0);
  const createdCount = (mode === "dates" ? plannedDates.length : selectedDays.length) * (twoShifts ? 2 : 1);
  const title = schedule ? "Editar plantão" : "Novo plantão";

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    if (typeId) formData.set("typeId", typeId);
    if (!schedule && twoShifts) formData.set("splitIntoShifts", "true");
    if (schedule) {
      formData.set("scheduleId", schedule.id);
      formData.set("receivingQueueIds", JSON.stringify(queueIds));
      if (mode === "dates") {
        // A one-day plantão moved to another date: its weekday follows the date.
        formData.set("validFrom", rangeFrom);
        formData.set("validUntil", rangeFrom);
        formData.set("dayOfWeek", String(new Date(`${rangeFrom}T12:00:00Z`).getUTCDay()));
      } else {
        formData.set("dayOfWeek", String(selectedDays[0] ?? schedule.dayOfWeek));
      }
    } else {
      if (mode === "dates") {
        formData.set("dates", JSON.stringify(plannedDates));
        formData.set("validFrom", rangeFrom);
        formData.delete("validUntil");
      }
      formData.set("daysOfWeek", JSON.stringify(mode === "dates" ? [...new Set(plannedDates.map((date) => new Date(`${date}T12:00:00Z`).getUTCDay()))] : selectedDays));
      // The queues that receive the new plantão(s): linked with it on the
      // server, which also scopes the same-time check by queue.
      if (queueIds.length) formData.set("responsibleQueueIds", JSON.stringify(queueIds));
    }
    const action: DutyAction = schedule ? updateDutyScheduleAction : createDutyScheduleAction;
    startTransition(async () => {
      const result = await action({}, formData);
      if (!result.success) {
        plantaoFailed(result.error, "Não foi possível salvar o plantão.");
        return;
      }
      plantaoDone(
        schedule
          ? "Plantão atualizado."
          : queueIds.length
            ? `${result.scheduleIds?.length ?? 1} plantão(ões) criado(s) e vinculado(s) a ${queueIds.length === 1 ? "1 fila" : `${queueIds.length} filas`}.`
            : `${result.scheduleIds?.length ?? 1} plantão(ões) ${selectedType?.name ?? ""} criado(s).`.replace("  ", " "),
      );
      if (result.message?.startsWith("Esta fila também está no plantão")) toast.info(result.message);
      router.refresh();
      onOpenChange(false);
    });
  }

  const submitLabel = pending
    ? "Salvando…"
    : schedule
      ? "Salvar alterações"
      : mode === "dates"
        ? `Criar ${createdCount || ""} ${createdCount === 1 ? "plantão" : "plantões"}`.replace("  ", " ")
        : twoShifts ? "Criar plantões semanais" : "Criar plantão semanal";

  // Lite (27/11/2026): Novo e Editar plantão no molde de gaveta do artifact "Distribuição · Plantões".
  if (directorLite) {
    const formId = "duty-form-lite";
    return (
      <>
        <PlSheet
          open={open}
          onOpenChange={onOpenChange}
          title={title}
          description={schedule
            ? "Edite a data, o horário, a fila que recebe e a cobertura deste plantão."
            : "Escolha o tipo, o período e os dias da semana: cada dia vira um plantão daquele tipo."}
          footer={<button type="submit" form={formId} className={cn(pl.pill, pl.pillPrimary, pl.pillWide)} disabled={pending || !canSubmit}>{submitLabel}</button>}
        >
          <form id={formId} className={pl.section} style={{ gap: 20 }} onSubmit={submit}>
            <PlField label="Tipo de plantão" htmlFor="duty-type" hint={selectedType
              ? `${MODALITY_LABEL[selectedType.attendanceMode]} · ${typeUnitsLabel(selectedType, snapshot.branches)}`
              : "O tipo é o grupo do plantão (PME, Premium, Extra). Não existe? Crie em Novo tipo."}>
              <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {selectedType ? <TypeDot hue={selectedType.colorHue} name={selectedType.name} /> : null}
                <PlSelect
                  id="duty-type"
                  value={typeId}
                  onChange={chooseType}
                  options={[
                    ...(!typeId ? [{ value: "", label: activeTypes.length ? "Escolha o tipo" : "Nenhum tipo ainda" }] : []),
                    ...(schedule && !schedule.typeId && typeId ? [{ value: "", label: "Sem tipo" }] : []),
                    ...activeTypes.map((type) => ({ value: type.id, label: type.name })),
                  ]}
                />
                <button type="button" className={cn(pl.pill, pl.pillQuiet, pl.flexNone)} onClick={() => setTypeDialogOpen(true)}><PlusIcon />Novo tipo</button>
              </span>
            </PlField>
            {!typeId ? <input type="hidden" name="typeName" value={schedule?.typeName ?? ""} /> : null}
            <PlField label="Nome" htmlFor="duty-name" hint={!schedule && twoShifts ? `Vira ${fields.name || "Nome"} · Manhã e ${fields.name || "Nome"} · Tarde.` : undefined}>
              <input id="duty-name" name="name" className={pl.input} value={fields.name} onChange={(event) => setField({ name: event.target.value })} placeholder="Ex.: PME" required />
            </PlField>
            <PlField as="p" label="Modalidade" hint="No presencial, o gestor confirma cada corretor na unidade antes de ele receber leads.">
              <input type="hidden" name="attendanceMode" value={fields.attendanceMode} />
              <PlSegmented label="Modalidade" value={fields.attendanceMode} onChange={(value) => setField({ attendanceMode: value })}
                options={(["presencial", "online"] as const).map((item) => ({ value: item, label: MODALITY_LABEL[item] }))} />
            </PlField>
            <input type="hidden" name="presencePhotoChoice" value={photoChoice} />
            <PlField label="Exigir foto na confirmação" htmlFor="duty-photo-choice" hint={!snapshot.photoSettingReady
              ? "Disponível depois da atualização do banco. Até lá, presencial pede foto e online não."
              : photoChoice === "default"
                ? photoDefault.hint
                : photoChoice === "always"
                  ? "O corretor confirma com uma foto do local e é liberado depois de aprovado, mesmo se a unidade mudar."
                  : "O corretor confirma a presença com um toque, sem foto, mesmo se a unidade mudar."}>
              <PlSelect id="duty-photo-choice" value={photoChoice} disabled={!snapshot.photoSettingReady}
                onChange={(value) => setPhotoChoice(value === "always" || value === "never" ? value : "default")}
                options={[{ value: "default", label: photoDefault.label }, { value: "always", label: "Sempre exigir foto" }, { value: "never", label: "Nunca exigir foto" }]} />
            </PlField>
            <input type="hidden" name="presenceAutoApprove" value={autoApprove ? "true" : "false"} />
            <PlField as="p" label="Auto aprovar" hint={autoApprove
              ? "Ao confirmar a presença, o corretor já fica aprovado e recebe leads. A foto fica salva para consulta."
              : "No presencial, a foto espera a aprovação da gestão antes de o corretor receber leads."}>
              <PlSwitch checked={autoApprove} onChange={setAutoApprove} label="Aprovar quem confirma presença" />
            </PlField>

            <div className={pl.box}>
              <div className={pl.sectionRow}>
                <p className={pl.label} style={{ margin: 0 }}>Quando</p>
                {!schedule || !isSingleDaySchedule(schedule) ? (
                  <PlSwitch checked={mode === "weekly"} disabled={Boolean(schedule)} onChange={(checked) => setMode(checked ? "weekly" : "dates")} label="Repetir toda semana" />
                ) : null}
              </div>
              {mode === "dates" ? (
                schedule ? (
                  <PlField label="Data" htmlFor="duty-date" hint="Este plantão vale só neste dia.">
                    <input id="duty-date" type="date" className={pl.input} value={rangeFrom} onChange={(event) => setRangeFrom(event.target.value)} required />
                  </PlField>
                ) : (
                  <>
                    <div className={pl.grid2}>
                      <PlField label="De" htmlFor="duty-range-from">
                        <input id="duty-range-from" type="date" className={pl.input} value={rangeFrom} onChange={(event) => { setRangeFrom(event.target.value); if (event.target.value > rangeUntil) setRangeUntil(event.target.value); }} required />
                      </PlField>
                      <PlField label="Até" htmlFor="duty-range-until">
                        <input id="duty-range-until" type="date" className={pl.input} value={rangeUntil} min={rangeFrom} onChange={(event) => setRangeUntil(event.target.value)} required />
                      </PlField>
                    </div>
                    <div className={pl.choice} role="group" aria-label="Dias da semana">
                      {WEEKDAY_ORDER.map((index) => {
                        const selected = selectedDays.includes(index);
                        const inRange = datesInRange(rangeFrom, rangeUntil, [index]);
                        const count = inRange.length;
                        return (
                          <button key={index} type="button" className={pl.daychip} aria-pressed={selected && count > 0} disabled={count === 0}
                            onClick={() => setSelectedDays((current) => (selected ? current.filter((day) => day !== index) : [...current, index].sort((a, b) => a - b)))}>
                            {DAYS[index]}{count ? ` · ${count === 1 ? `${inRange[0].slice(8, 10)}/${inRange[0].slice(5, 7)}` : `${count}×`}` : ""}
                          </button>
                        );
                      })}
                    </div>
                    <p className={pl.small}>
                      {tooManyDates ? "Escolha no máximo 93 dias (cerca de 3 meses) por vez." : plannedDates.length ? `Serão criados ${plannedDates.length} ${plannedDates.length === 1 ? "plantão de um dia" : "plantões de um dia cada"}:` : rangeDates.length ? "Todos os dias do período foram tirados." : "Nenhum dia selecionado no período."}
                    </p>
                    {rangeDates.length && !tooManyDates ? (
                      <>
                        <div className={pl.dates} role="group" aria-label="Dias que terão plantão">
                          {rangeDates.map((date) => {
                            const excluded = excludedDates.includes(date);
                            return (
                              <button key={date} type="button" className={cn(pl.daychip, excluded && pl.daychipOff)} aria-pressed={!excluded}
                                aria-label={`${dateTag(date)}: ${excluded ? "fora, sem plantão" : "com plantão"}`}
                                title={excluded ? "Clique para devolver o plantão neste dia" : "Clique para tirar este dia (feriado, reunião...)"}
                                onClick={() => toggleExcludedDate(date)}>
                                {dateTag(date)}
                              </button>
                            );
                          })}
                        </div>
                        <p className={pl.small}>
                          {excludedInRange.length
                            ? `${excludedInRange.length} ${excludedInRange.length === 1 ? "dia fora" : "dias fora"}, sem plantão: ${excludedInRange.map(dateTag).join(", ")}.`
                            : "Tem feriado, reunião ou outro dia sem plantão? Clique no dia para tirá-lo antes de criar."}
                        </p>
                      </>
                    ) : null}
                  </>
                )
              ) : (
                <>
                  <PlField as="p" label="Dias da semana" hint={schedule ? "Esta regra vale para um único dia." : "Selecione um ou mais dias."}>
                    <div className={pl.choice} role="group" aria-label="Dias da semana">
                      {WEEKDAY_ORDER.map((index) => {
                        const selected = selectedDays.includes(index);
                        return (
                          <button key={index} type="button" className={pl.daychip} aria-pressed={selected} disabled={Boolean(schedule) || (selected && selectedDays.length === 1)}
                            onClick={() => setSelectedDays((current) => (selected ? (current.length === 1 ? current : current.filter((day) => day !== index)) : [...new Set([...current, index])].sort((a, b) => a - b)))}>
                            {DAYS_FULL[index]}
                          </button>
                        );
                      })}
                    </div>
                  </PlField>
                  <div className={pl.grid2}>
                    <PlField label="Repete toda semana a partir de" htmlFor="duty-valid-from">
                      <input id="duty-valid-from" name="validFrom" type="date" className={pl.input} defaultValue={schedule ? dateInputValue(schedule.validFrom) : defaultStartDate ?? dateInputValue(new Date())} required />
                    </PlField>
                    <PlField label="Até (opcional)" htmlFor="duty-valid-until" hint="Em branco: repete sem data para acabar. O dia informado entra.">
                      <input id="duty-valid-until" name="validUntil" type="date" className={pl.input} defaultValue={dateInputValue(lastIncludedDay(schedule?.validUntil ?? null))} />
                    </PlField>
                  </div>
                </>
              )}
            </div>

            <div className={pl.grid2}>
              <PlField label="Início" htmlFor="duty-start">
                <input id="duty-start" name="startsAt" type="time" className={pl.input} value={fields.startsAt} onChange={(event) => setField({ startsAt: event.target.value })} required />
              </PlField>
              <PlField label="Fim" htmlFor="duty-end">
                <input id="duty-end" name="endsAt" type="time" className={pl.input} value={fields.endsAt} onChange={(event) => setField({ endsAt: event.target.value })} required />
              </PlField>
            </div>
            {!schedule ? (
              <div className={pl.field}>
                <PlSwitch checked={twoShifts} onChange={setTwoShifts} label="Possui turnos (manhã e tarde)" />
                <p className={pl.small}>
                  {twoShifts
                    ? shiftsFit
                      ? `Cada dia vira 2 plantões do mesmo tipo e modalidade: ${fields.startsAt} às ${DEFAULT_SHIFT_SPLIT_AT} e ${DEFAULT_SHIFT_SPLIT_AT} às ${fields.endsAt}. Cada turno tem a própria escala.`
                      : `Para ter turnos, o plantão precisa começar antes das ${DEFAULT_SHIFT_SPLIT_AT} e terminar depois.`
                    : `O corte entre os turnos é sempre às ${DEFAULT_SHIFT_SPLIT_AT}.`}
                </p>
              </div>
            ) : null}
            <div className={pl.grid2}>
              <PlField label="Mínimo de corretores" htmlFor="duty-minimum" hint="Abaixo do mínimo, o plantão vira uma pendência; a distribuição não é bloqueada.">
                <input id="duty-minimum" name="minimumBrokers" type="number" min={1} max={99} className={pl.input} value={fields.minimumBrokers} onChange={(event) => setField({ minimumBrokers: event.target.value })} required />
              </PlField>
              <PlField label="Máximo (opcional)" htmlFor="duty-maximum" hint="Em branco, sem limite. Não pode ser menor que o mínimo.">
                <input id="duty-maximum" name="maximumBrokers" type="number" min={1} max={99} className={pl.input} value={fields.maximumBrokers} onChange={(event) => setField({ maximumBrokers: event.target.value })} />
              </PlField>
            </div>
            <PlField label="Limite de leads por corretor neste plantão (opcional)" htmlFor="duty-max-leads"
              hint="Quantos leads cada corretor pode receber em cada dia deste plantão. Quem atinge o limite para de receber até o próximo dia do plantão; oferta expirada ou recusada não conta. Em branco, sem limite.">
              <input id="duty-max-leads" name="maxLeadsPerBroker" type="number" min={1} max={500} className={pl.input} defaultValue={schedule?.maxLeadsPerBroker ?? ""} />
            </PlField>
            {schedule?.shiftSplitAt ? (
              <div className={pl.field}>
                <PlSwitch checked={splitOn} onChange={setSplitOn} label="Dividir em turnos (manhã e tarde)" />
                <input type="hidden" name="shiftSplitAt" value={splitOn ? splitAt : ""} />
                {splitOn ? (
                  <PlField label="A tarde começa às" htmlFor="duty-split-at" hint="Cada corretor fica na manhã, na tarde ou no dia todo. Ele só recebe leads e só é chamado para confirmar presença no turno dele.">
                    <input id="duty-split-at" type="time" className={pl.input} style={{ maxWidth: 160 }} value={splitAt} onChange={(event) => setSplitAt(event.target.value)} />
                  </PlField>
                ) : null}
              </div>
            ) : null}
            <PlSection id="duty-queues" title="Filas que recebem este plantão"
              hint={`${queueIds.length === 0
                ? schedule ? "Nenhuma fila: o plantão não recebe leads de fila." : "Nenhuma agora: dá para vincular depois."
                : `Os leads ${queueIds.length === 1 ? "dessa fila" : `dessas ${queueIds.length} filas`} vão para os corretores deste plantão.`} Fica sincronizado com Filas → Exclusividade de Plantão.`}>
              {queueChoices.length ? (
                <div className={pl.rows}>
                  {queueChoices.map((queue) => (
                    <label key={queue.id} className={pl.checkRow}>
                      <input type="checkbox" className={pl.checkBox} checked={queueIds.includes(queue.id)} onChange={(event) => toggleQueue(queue.id, event.target.checked)} aria-label={queue.name} />
                      <span className={pl.rowName}>{queue.name}</span>
                    </label>
                  ))}
                </div>
              ) : <p className={pl.emptyBox}>Nenhuma fila ativa.</p>}
            </PlSection>
            <PlField label="Origem de entrada" htmlFor="duty-credential"
              hint="A origem representa a Página ou integração que recebe o lead. Campanhas da mesma Página seguem este plantão; regras específicas de campanha continuam na Matriz de Roteamento.">
              <select id="duty-credential" name="webhookCredentialId" className={pl.select} defaultValue={schedule?.webhookCredentialId ?? ""}>
                <option value="">Todas as origens</option>
                {snapshot.credentials.map((credential) => <option key={credential.id} value={credential.id}>{credential.name}</option>)}
              </select>
            </PlField>
            <section aria-labelledby="duty-review" className={cn(pl.box, pl.boxAction)}>
              <h3 id="duty-review" className={pl.h4}>Resumo da criação</h3>
              <p className={pl.p}>
                {schedule
                  ? "As mudanças valem para este plantão. Editar o tipo não muda os plantões já criados."
                  : `${createdCount} ${createdCount === 1 ? "plantão será criado" : "plantões serão criados"}${selectedType ? ` do tipo ${selectedType.name}` : ""}. Na escala, só entram corretores das unidades do tipo.`}
              </p>
              <span className={pl.badges}>
                {selectedType ? <span className={pl.badge}><TypeDot hue={selectedType.colorHue} name={selectedType.name} />{selectedType.name}</span> : null}
                <span className={pl.badge}>{MODALITY_LABEL[fields.attendanceMode]}</span>
                {twoShifts && !schedule ? <span className={pl.badge}>2 turnos por dia</span> : null}
                <span className={pl.badge}>{selectedType ? typeUnitsLabel(selectedType, snapshot.branches) : "Todas as unidades"}</span>
              </span>
            </section>
            <p className={pl.small}>Fuso operacional: America/Sao_Paulo. A fila de entrada seleciona os leads; a escala do plantão reúne corretores de todas as unidades.</p>
            {needsType ? <p className={cn(pl.small, pl.warnText)}>Escolha o tipo do plantão para continuar.</p> : null}
          </form>
        </PlSheet>
        {typeDialogOpen ? (
          <DutyTypeDialog open onOpenChange={setTypeDialogOpen} branches={snapshot.branches} usedHues={snapshot.types.map((type) => type.colorHue)} onSaved={(id) => setPendingTypeId(id)} />
        ) : null}
      </>
    );
  }

  return (
    <>
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>
            {schedule
              ? "Edite a data, o horário, a fila que recebe e a cobertura deste plantão."
              : "Escolha o tipo, o período e os dias da semana: cada dia vira um plantão daquele tipo."}
          </SheetDescription>
        </SheetHeader>
        <SheetBody>
          <form className="grid gap-5" onSubmit={submit}>
            <div className="grid gap-2">
              <Label htmlFor="duty-type">Tipo de plantão</Label>
              <div className="flex items-center gap-2">
                <AppSelect
                  id="duty-type"
                  className="min-w-0 flex-1"
                  value={typeId}
                  onValueChange={chooseType}
                  placeholder={activeTypes.length ? "Escolha o tipo" : "Nenhum tipo ainda"}
                  options={[
                    ...(schedule && !schedule.typeId ? [{ value: "", label: "Sem tipo" }] : []),
                    ...activeTypes.map((type) => ({ value: type.id, label: <DutyTypeTag name={type.name} hue={type.colorHue} /> })),
                  ]}
                />
                <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => setTypeDialogOpen(true)}>
                  <Plus className="size-3.5" /> Novo tipo
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {selectedType
                  ? `${MODALITY_LABEL[selectedType.attendanceMode]} · ${typeUnitsLabel(selectedType, snapshot.branches)}`
                  : "O tipo é o grupo do plantão (PME, Premium, Extra). Não existe? Crie em Novo tipo."}
              </p>
            </div>
            {/* Legacy free-text type: kept for plantões saved before types had their own record. */}
            {!typeId ? <input type="hidden" name="typeName" value={schedule?.typeName ?? ""} /> : null}
            <div className="grid gap-2">
              <Label htmlFor="duty-name">Nome</Label>
              <Input
                id="duty-name"
                name="name"
                value={fields.name}
                onChange={(event) => setField({ name: event.target.value })}
                placeholder="Ex.: PME"
                required
              />
              {!schedule && twoShifts ? <p className="text-xs text-muted-foreground">Vira {fields.name || "Nome"} · Manhã e {fields.name || "Nome"} · Tarde.</p> : null}
            </div>
            <div className="grid gap-2">
              <p className="text-sm font-medium">Modalidade</p>
              <input type="hidden" name="attendanceMode" value={fields.attendanceMode} />
              <div role="radiogroup" aria-label="Modalidade" className="grid grid-cols-2 rounded-[var(--radius-card)] border border-border bg-muted/40 p-0.5">
                {(["presencial", "online"] as const).map((item) => (
                  <button
                    key={item}
                    type="button"
                    role="radio"
                    aria-checked={fields.attendanceMode === item}
                    onClick={() => setField({ attendanceMode: item })}
                    className={cn("rounded-full px-2 py-1.5 text-xs font-medium", fields.attendanceMode === item ? "bg-background text-foreground" : "text-muted-foreground hover:text-foreground")}
                  >
                    {MODALITY_LABEL[item]}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">No presencial, o gestor confirma cada corretor na unidade antes de ele receber leads.</p>
              <input type="hidden" name="presencePhotoChoice" value={photoChoice} />
              <div className="mt-1 grid gap-1.5 rounded-[var(--radius-card)] border border-border p-3">
                <Label htmlFor="duty-photo-choice" className="text-sm font-medium">Exigir foto na confirmação</Label>
                <AppSelect
                  id="duty-photo-choice"
                  value={photoChoice}
                  disabled={!snapshot.photoSettingReady}
                  onValueChange={(value) => setPhotoChoice(value === "always" || value === "never" ? value : "default")}
                  options={[
                    { value: "default", label: photoDefault.label },
                    { value: "always", label: "Sempre exigir foto" },
                    { value: "never", label: "Nunca exigir foto" },
                  ]}
                />
                <span className="text-xs text-muted-foreground">
                  {!snapshot.photoSettingReady
                    ? "Disponível depois da atualização do banco. Até lá, presencial pede foto e online não."
                    : photoChoice === "default"
                      ? photoDefault.hint
                      : photoChoice === "always"
                        ? "O corretor confirma com uma foto do local e é liberado depois de aprovado, mesmo se a unidade mudar."
                        : "O corretor confirma a presença com um toque, sem foto, mesmo se a unidade mudar."}
                </span>
              </div>
            </div>
            <div className="grid gap-3 rounded-[var(--radius-card)] border border-border p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium">Quando</p>
                {!schedule || !isSingleDaySchedule(schedule) ? (
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Checkbox checked={mode === "weekly"} disabled={Boolean(schedule)} onCheckedChange={(checked) => setMode(checked === true ? "weekly" : "dates")} />
                    Repetir toda semana
                  </label>
                ) : null}
              </div>
              {mode === "dates" ? (
                schedule ? (
                  <div className="grid gap-1.5">
                    <Label htmlFor="duty-date">Data</Label>
                    <Input id="duty-date" type="date" value={rangeFrom} onChange={(event) => setRangeFrom(event.target.value)} required />
                    <p className="text-[11px] text-muted-foreground">Este plantão vale só neste dia.</p>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="grid gap-1.5">
                        <Label htmlFor="duty-range-from">De</Label>
                        <Input id="duty-range-from" type="date" value={rangeFrom} onChange={(event) => { setRangeFrom(event.target.value); if (event.target.value > rangeUntil) setRangeUntil(event.target.value); }} required />
                      </div>
                      <div className="grid gap-1.5">
                        <Label htmlFor="duty-range-until">Até</Label>
                        <Input id="duty-range-until" type="date" value={rangeUntil} min={rangeFrom} onChange={(event) => setRangeUntil(event.target.value)} required />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Dias da semana">
                      {WEEKDAY_ORDER.map((index) => {
                        const selected = selectedDays.includes(index);
                        const count = datesInRange(rangeFrom, rangeUntil, [index]).length;
                        return (
                          <button
                            key={index}
                            type="button"
                            aria-pressed={selected}
                            disabled={count === 0}
                            onClick={() => setSelectedDays((current) => (selected ? current.filter((day) => day !== index) : [...current, index].sort((a, b) => a - b)))}
                            className={`rounded-full border px-2.5 py-1 text-xs transition-colors disabled:opacity-40 ${selected && count ? "border-primary/25 bg-primary/8 text-primary" : "border-border bg-card text-muted-foreground hover:text-foreground"}`}
                          >
                            {DAYS[index]}{count ? ` · ${count === 1 ? datesInRange(rangeFrom, rangeUntil, [index])[0].slice(8, 10) + "/" + datesInRange(rangeFrom, rangeUntil, [index])[0].slice(5, 7) : `${count}×`}` : ""}
                          </button>
                        );
                      })}
                    </div>
                    <div className="grid gap-1.5">
                      <p className="text-xs text-muted-foreground">
                        {tooManyDates ? "Escolha no máximo 93 dias (cerca de 3 meses) por vez." : plannedDates.length ? `Serão criados ${plannedDates.length} ${plannedDates.length === 1 ? "plantão de um dia" : "plantões de um dia cada"}:` : rangeDates.length ? "Todos os dias do período foram tirados." : "Nenhum dia selecionado no período."}
                      </p>
                      {rangeDates.length && !tooManyDates ? (
                        <>
                          <div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto" role="group" aria-label="Dias que terão plantão">
                            {rangeDates.map((date) => {
                              const excluded = excludedDates.includes(date);
                              return (
                                <button
                                  key={date}
                                  type="button"
                                  aria-pressed={!excluded}
                                  aria-label={`${dateTag(date)}: ${excluded ? "fora, sem plantão" : "com plantão"}`}
                                  title={excluded ? "Clique para devolver o plantão neste dia" : "Clique para tirar este dia (feriado, reunião...)"}
                                  onClick={() => toggleExcludedDate(date)}
                                  className={cn("rounded-full border px-2 py-0.5 text-xs tabular-nums transition-colors", excluded ? "border-dashed border-border bg-muted/40 text-muted-foreground line-through" : "border-border bg-card text-foreground hover:bg-muted/40")}
                                >
                                  {dateTag(date)}
                                </button>
                              );
                            })}
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            {excludedInRange.length
                              ? `${excludedInRange.length} ${excludedInRange.length === 1 ? "dia fora" : "dias fora"}, sem plantão: ${excludedInRange.map(dateTag).join(", ")}.`
                              : "Tem feriado, reunião ou outro dia sem plantão? Clique no dia para tirá-lo antes de criar."}
                          </p>
                        </>
                      ) : null}
                    </div>
                  </>
                )
              ) : null}
              {mode === "weekly" ? (
              <fieldset className="grid gap-2">
                <legend className="text-sm font-medium">Dias da semana</legend>
                <p className="text-xs text-muted-foreground">
                  {schedule ? "Esta regra vale para um único dia." : "Selecione um ou mais dias."}
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {WEEKDAY_ORDER.map((index) => {
                    const day = DAYS_FULL[index];
                    const selected = selectedDays.includes(index);
                    return (
                      <label
                        key={day}
                        className="flex cursor-pointer items-center gap-2 rounded-[var(--radius-card)] border border-border/70 bg-card px-2.5 py-2 text-xs has-[:checked]:border-primary has-[:checked]:bg-primary/8"
                      >
                        <Checkbox
                          checked={selected}
                          disabled={Boolean(schedule) || (selected && selectedDays.length === 1)}
                          onCheckedChange={(checked) =>
                            setSelectedDays((current) => {
                              if (checked === true)
                                return [...new Set([...current, index])].sort((a, b) => a - b);
                              if (current.length === 1) return current;
                              return current.filter((dayIndex) => dayIndex !== index);
                            })
                          }
                        />
                        <span>{day}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              ) : null}
              {mode === "weekly" ? (
                <div className="grid grid-cols-2 gap-3">
                  <div className="grid gap-2">
                    <Label htmlFor="duty-valid-from">Repete toda semana a partir de</Label>
                    <Input
                      id="duty-valid-from"
                      name="validFrom"
                      type="date"
                      defaultValue={schedule ? dateInputValue(schedule.validFrom) : defaultStartDate ?? dateInputValue(new Date())}
                      required
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="duty-valid-until">Até (opcional)</Label>
                    <Input
                      id="duty-valid-until"
                      name="validUntil"
                      type="date"
                      defaultValue={dateInputValue(lastIncludedDay(schedule?.validUntil ?? null))}
                    />
                    <p className="text-[11px] text-muted-foreground">Em branco: repete sem data para acabar. O dia informado entra.</p>
                  </div>
                </div>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-2">
                <Label htmlFor="duty-start">Início</Label>
                <Input
                  id="duty-start"
                  name="startsAt"
                  type="time"
                  value={fields.startsAt}
                  onChange={(event) => setField({ startsAt: event.target.value })}
                  required
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="duty-end">Fim</Label>
                <Input
                  id="duty-end"
                  name="endsAt"
                  type="time"
                  value={fields.endsAt}
                  onChange={(event) => setField({ endsAt: event.target.value })}
                  required
                />
              </div>
            </div>
            {!schedule ? (
              <div className="grid gap-1.5 rounded-[var(--radius-card)] border border-border p-3">
                <label className="flex items-center gap-2 text-sm font-medium">
                  <Checkbox checked={twoShifts} onCheckedChange={(checked) => setTwoShifts(checked === true)} aria-label="Possui turnos" />
                  Possui turnos (manhã e tarde)
                </label>
                <p className="text-xs text-muted-foreground">
                  {twoShifts
                    ? shiftsFit
                      ? `Cada dia vira 2 plantões do mesmo tipo e modalidade: ${fields.startsAt}–${DEFAULT_SHIFT_SPLIT_AT} e ${DEFAULT_SHIFT_SPLIT_AT}–${fields.endsAt}. Cada turno tem a própria escala.`
                      : `Para ter turnos, o plantão precisa começar antes das ${DEFAULT_SHIFT_SPLIT_AT} e terminar depois.`
                    : `O corte entre os turnos é sempre às ${DEFAULT_SHIFT_SPLIT_AT}.`}
                </p>
              </div>
            ) : null}
            <div className="grid gap-2">
              <Label htmlFor="duty-minimum">Mínimo de corretores</Label>
              <Input
                id="duty-minimum"
                name="minimumBrokers"
                type="number"
                min={1}
                max={99}
                value={fields.minimumBrokers}
                onChange={(event) => setField({ minimumBrokers: event.target.value })}
                required
              />
              <p className="text-xs text-muted-foreground">
                Abaixo deste mínimo, o plantão vira uma pendência; a distribuição não é bloqueada.
              </p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="duty-maximum">Máximo de corretores (opcional)</Label>
              <Input
                id="duty-maximum"
                name="maximumBrokers"
                type="number"
                min={1}
                max={99}
                value={fields.maximumBrokers}
                onChange={(event) => setField({ maximumBrokers: event.target.value })}
              />
              <p className="text-xs text-muted-foreground">Deixe em branco para não limitar a capacidade. Quando definido, não pode ser menor que o mínimo.</p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="duty-max-leads">Limite de leads por corretor neste plantão (opcional)</Label>
              <Input
                id="duty-max-leads"
                name="maxLeadsPerBroker"
                type="number"
                min={1}
                max={500}
                defaultValue={schedule?.maxLeadsPerBroker ?? ""}
              />
              <p className="text-xs text-muted-foreground">
                Quantos leads cada corretor pode receber em cada dia deste plantão. Quem atinge o limite para de receber até o próximo dia do plantão; oferta expirada ou recusada não conta. Em branco, sem limite.
              </p>
            </div>
            {schedule?.shiftSplitAt ? (
            <div className="grid gap-2">
              <label className="flex items-center gap-2 text-sm font-medium">
                <Checkbox checked={splitOn} onCheckedChange={(checked) => setSplitOn(checked === true)} aria-label="Dividir em turnos" />
                Dividir em turnos (manhã e tarde)
              </label>
              <input type="hidden" name="shiftSplitAt" value={splitOn ? splitAt : ""} />
              {splitOn ? (
                <div className="grid gap-1.5 pl-6">
                  <Label htmlFor="duty-split-at">A tarde começa às</Label>
                  <Input id="duty-split-at" type="time" value={splitAt} onChange={(event) => setSplitAt(event.target.value)} className="w-32" />
                  <p className="text-xs text-muted-foreground">
                    Cada corretor fica na manhã, na tarde ou no dia todo. Ele só recebe leads e só é chamado para confirmar presença no turno dele.
                  </p>
                </div>
              ) : null}
            </div>
            ) : null}
            <fieldset className="grid gap-2">
              <legend className="text-sm font-medium">Filas que recebem este plantão</legend>
              {queueChoices.length ? (
                <div className="grid max-h-48 gap-1 overflow-y-auto rounded-[var(--radius-card)] border border-border p-2">
                  {queueChoices.map((queue) => (
                    <label key={queue.id} className="flex cursor-pointer items-center gap-2 rounded-[var(--radius-card)] px-2 py-1.5 text-sm hover:bg-accent/40">
                      <Checkbox checked={queueIds.includes(queue.id)} onCheckedChange={(checked) => toggleQueue(queue.id, checked === true)} aria-label={queue.name} />
                      <span className="truncate">{queue.name}</span>
                    </label>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Nenhuma fila ativa.</p>
              )}
              <p className="text-xs text-muted-foreground">
                {queueIds.length === 0
                  ? schedule ? "Nenhuma fila: o plantão não recebe leads de fila." : "Nenhuma agora: dá para vincular depois."
                  : `Os leads ${queueIds.length === 1 ? "dessa fila" : `dessas ${queueIds.length} filas`} vão para os corretores deste plantão.`} Fica sincronizado com Filas → Exclusividade de Plantão.
              </p>
            </fieldset>
            <div className="grid gap-2">
              <Label htmlFor="duty-credential">Origem de entrada</Label>
              <AppSelect
                id="duty-credential"
                name="webhookCredentialId"
                defaultValue={schedule?.webhookCredentialId ?? ""}
                options={[
                  { value: "", label: "Todas as origens" },
                  ...snapshot.credentials.map((c) => ({ value: c.id, label: c.name })),
                ]}
              />
              <p className="text-xs leading-relaxed text-muted-foreground">
                A origem representa a Página ou integração que recebe o lead. Campanhas da mesma
                Página seguem este plantão; regras específicas de campanha continuam na Matriz de
                Roteamento.
              </p>
            </div>
            <section
              aria-labelledby="duty-review"
              className="rounded-[var(--radius-card)] border border-primary/20 bg-primary/8 p-4"
            >
              <h3 id="duty-review" className="text-sm font-semibold">
                Resumo da criação
              </h3>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                {schedule
                  ? "As mudanças valem para este plantão. Editar o tipo não muda os plantões já criados."
                  : `${createdCount} ${createdCount === 1 ? "plantão será criado" : "plantões serão criados"}${selectedType ? ` do tipo ${selectedType.name}` : ""}. Na escala, só entram corretores das unidades do tipo.`}
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                {selectedType ? <Badge variant="outline"><DutyTypeTag name={selectedType.name} hue={selectedType.colorHue} /></Badge> : null}
                <Badge variant="outline">{MODALITY_LABEL[fields.attendanceMode]}</Badge>
                {twoShifts && !schedule ? <Badge variant="outline">2 turnos por dia</Badge> : null}
                <Badge variant="outline">{selectedType ? typeUnitsLabel(selectedType, snapshot.branches) : "Todas as unidades"}</Badge>
              </div>
            </section>
            <p className="rounded-[var(--radius-card)] border border-muted bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              Fuso operacional: America/Sao_Paulo. A fila de entrada seleciona os leads; a escala
              do plantão reúne corretores de todas as unidades.
            </p>
            {needsType ? <p className="text-xs text-warning">Escolha o tipo do plantão para continuar.</p> : null}
            <Button type="submit" disabled={pending || !canSubmit}>
              {pending
                ? "Salvando…"
                : schedule
                  ? "Salvar alterações"
                  : mode === "dates"
                    ? `Criar ${createdCount || ""} ${createdCount === 1 ? "plantão" : "plantões"}`.replace("  ", " ")
                    : twoShifts ? "Criar plantões semanais" : "Criar plantão semanal"}
            </Button>
          </form>
        </SheetBody>
      </SheetContent>
    </Sheet>
    {typeDialogOpen ? (
      <DutyTypeDialog
        open
        onOpenChange={setTypeDialogOpen}
        branches={snapshot.branches}
        usedHues={snapshot.types.map((type) => type.colorHue)}
        onSaved={(id) => setPendingTypeId(id)}
      />
    ) : null}
    </>
  );
}

function DutyInspector({
  schedule,
  open,
  onOpenChange,
  snapshot,
  onEdit,
}: {
  schedule: Schedule | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  snapshot: Snapshot;
  onEdit: (schedule: Schedule) => void;
}) {
  const router = useRouter();
  const directorLite = useDirectorLitePage();
  const [pending, startTransition] = useTransition();
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [brokerSearch, setBrokerSearch] = useState("");
  // Every eligible broker is already in `snapshot`, so filtering is instant —
  // the brief "searching" window below is purely to give typing a search
  // feel (results settling a beat after the last keystroke) rather than
  // results snapping in on every character.
  const [searchingBrokers, setSearchingBrokers] = useState(false);
  const [addingBrokerId, setAddingBrokerId] = useState<string | null>(null);
  const assignments = schedule ? plantaoRoster(snapshot, schedule.id) : [];
  const shifts = schedule ? dutyShifts(schedule) : null;
  const [addShift, setAddShift] = useState<DutyShiftKey>("manha");
  // Every broker can be found; one whose unit is outside the type asks for a confirmation.
  const eligibleBrokers = schedule
    ? snapshot.brokers.filter(
        (broker) =>
          (schedule.branchId === null || broker.branchId === schedule.branchId) &&
          !assignments.some((assignment) => assignment.brokerId === broker.id),
      )
    : [];
  const outsideType = (broker: { branchId: string | null }) => Boolean(schedule?.typeBranchIds.length) && !schedule!.typeBranchIds.includes(broker.branchId ?? "");
  const [confirmOutside, setConfirmOutside] = useState<{ id: string; name: string; branchName: string | null } | null>(null);
  const filteredEligibleBrokers = eligibleBrokers.filter((broker) => {
    const query = brokerSearch.trim().toLocaleLowerCase("pt-BR");
    if (!query) return true;
    return `${broker.name} ${broker.internalCode ?? ""}`.toLocaleLowerCase("pt-BR").includes(query);
  });
  const history = schedule
    ? snapshot.history.filter((event) => event.scheduleId === schedule.id).slice(0, 6)
    : [];
  // Invited brokers who have not created the account yet (29/10): found by the same search and put
  // on the plantão as "Convite pendente"; they join the roster on their own when they accept.
  const [invites, setInvites] = useState<{ scheduleId: string; entries: Array<PendingPerson & { entryId: string }>; candidates: PendingPerson[] } | null>(null);
  const [invitesVersion, setInvitesVersion] = useState(0);
  const scheduleId = schedule?.id ?? null;
  useEffect(() => {
    if (!open || !scheduleId) return;
    let cancelled = false;
    void listPendingRosterForScheduleAction({ scheduleId }).then((result) => {
      if (!cancelled && result.success) setInvites({ scheduleId, entries: result.entries, candidates: result.candidates });
    });
    return () => { cancelled = true; };
  }, [open, scheduleId, invitesVersion]);
  const pendingInvites = invites && invites.scheduleId === scheduleId ? invites : null;
  const filteredInvited = (pendingInvites?.candidates ?? []).filter((person) => {
    const query = brokerSearch.trim().toLocaleLowerCase("pt-BR");
    return Boolean(query) && `${person.name} ${person.internalCode ?? ""}`.toLocaleLowerCase("pt-BR").includes(query);
  });

  function addInvited(person: PendingPerson) {
    if (!schedule) return;
    setAddingBrokerId(person.id);
    startTransition(async () => {
      const result = await addPendingRosterEntryAction({ scheduleId: schedule.id, brokerProfileId: person.id });
      setAddingBrokerId(null);
      if (!result.success) {
        plantaoFailed(result.error, "Não consegui atualizar o plantão agora.");
        return;
      }
      setBrokerSearch("");
      plantaoDone(`${person.name} escalado. Entra no plantão quando criar a conta.`);
      setInvitesVersion((value) => value + 1);
      router.refresh();
    });
  }

  function removeInvited(entry: PendingPerson & { entryId: string }) {
    if (!schedule) return;
    startTransition(async () => {
      const result = await removePendingRosterEntryAction({ scheduleId: schedule.id, entryId: entry.entryId });
      if (!result.success) {
        plantaoFailed(result.error, "Não consegui atualizar o plantão agora.");
        return;
      }
      plantaoDone(`${entry.name} saiu do plantão.`);
      setInvitesVersion((value) => value + 1);
      router.refresh();
    });
  }

  useEffect(() => {
    // Nothing to flag once the query is empty — the results panel itself is
    // only rendered while there's a query, so a stale `true` here never shows.
    if (!brokerSearch.trim()) return;
    setSearchingBrokers(true);
    const timer = setTimeout(() => setSearchingBrokers(false), 220);
    return () => clearTimeout(timer);
  }, [brokerSearch]);

  function runAction(action: DutyAction, successMessage: string, close = false) {
    if (!schedule) return;
    const formData = new FormData();
    formData.set("scheduleId", schedule.id);
    startTransition(async () => {
      const result = await action({}, formData);
      if (!result.success) {
        plantaoFailed(result.error, "Não foi possível atualizar o plantão.");
        return;
      }
      plantaoDone(successMessage);
      if (result.message?.startsWith("Esta fila também está no plantão")) toast.info(result.message);
      setConfirmArchive(false);
      router.refresh();
      if (close) onOpenChange(false);
    });
  }

  function assignBroker(brokerId: string) {
    if (!schedule) return;
    const formData = new FormData();
    formData.set("scheduleId", schedule.id);
    formData.set("brokerId", brokerId);
    formData.set("dayOfWeek", String(schedule.dayOfWeek));
    const shift = shifts?.find((item) => item.key === addShift);
    formData.set("startsAt", shift?.startsAt ?? schedule.startsAt.slice(0, 5));
    formData.set("endsAt", shift?.endsAt ?? schedule.endsAt.slice(0, 5));
    setAddingBrokerId(brokerId);
    startTransition(async () => {
      const result = await createRosterAssignmentAction({}, formData);
      setAddingBrokerId(null);
      if (!result.success) {
        plantaoFailed(result.error, "Não foi possível escalar o corretor.");
        return;
      }
      setBrokerSearch("");
      plantaoDone("Corretor adicionado à escala.");
      if (result.message) toast.info(result.message);
      router.refresh();
    });
  }

  function changeShift(assignment: RosterEntry, key: DutyShiftKey) {
    const shift = shifts?.find((item) => item.key === key);
    if (!schedule || !shift) return;
    const formData = new FormData();
    formData.set("assignmentId", assignment.id);
    formData.set("scheduleId", schedule.id);
    formData.set("brokerId", assignment.brokerId);
    formData.set("dayOfWeek", String(assignment.dayOfWeek));
    formData.set("startsAt", shift.startsAt);
    formData.set("endsAt", shift.endsAt);
    startTransition(async () => {
      const result = await moveRosterAssignmentAction({}, formData);
      if (!result.success) {
        plantaoFailed(result.error, "Não foi possível trocar o turno.");
        return;
      }
      plantaoDone(`${assignment.brokerName}: ${shift.label}.`);
      if (result.message) toast.info(result.message);
      router.refresh();
    });
  }

  // Plantão avulso (um dia só): "Passar" tira quem está e põe outra pessoa naquele dia (23/11).
  const passDate = schedule && isSingleDaySchedule(schedule) ? singleDutyDate(schedule) : null;
  const [passingBrokerId, setPassingBrokerId] = useState<string | null>(null);

  function removeAssignment(assignment: RosterEntry) {
    const formData = new FormData();
    formData.set("assignmentId", assignment.id);
    startTransition(async () => {
      const result = await removeRosterAssignmentAction({}, formData);
      if (!result.success) {
        plantaoFailed(result.error, "Não foi possível remover o corretor.");
        return;
      }
      router.refresh();
      plantaoDone("Corretor removido da escala.");
    });
  }

  const coverage = schedule ? coverageLabel(schedule, snapshot) : null;

  // Lite (27/11/2026): a gaveta do plantão no molde do artifact "Distribuição · Plantões".
  if (directorLite) {
    const single = schedule ? isSingleDaySchedule(schedule) : false;
    const archived = schedule?.status === "archived";
    const query = brokerSearch.trim();
    const sections = schedule
      ? (shifts ? shifts.filter((shift) => shift.key !== "dia").map((shift) => ({
          key: shift.key,
          label: shift.label as string | null,
          entries: assignments.filter((assignment) => worksInShift(assignmentShift(schedule, assignment), shift.key as "manha" | "tarde")),
        })) : [{ key: "todos", label: null as string | null, entries: assignments }])
      : [];
    const statusBadge = schedule?.status === "active"
      ? <span className={cn(pl.badge, pl.bGood)}>Ativo</span>
      : archived ? <span className={pl.badge}>Arquivado</span> : <span className={pl.badge}>Inativo</span>;
    const units = schedule ? (schedule.typeBranchIds.length ? typeUnitsLabel({ branchIds: schedule.typeBranchIds }, snapshot.branches) : schedule.branchName ?? "Todas as unidades") : "";
    return (
      <>
        <PlSheet
          open={open}
          onOpenChange={onOpenChange}
          title={schedule?.name ?? "Plantão"}
          badges={schedule ? (
            <>
              <span className={pl.badge}><TypeDot hue={schedule.typeHue} name={schedule.typeName ?? null} />{schedule.typeName ?? "Sem tipo"}</span>
              {statusBadge}
              <span className={cn(pl.badge, pl.num)}>{single ? dateTag(singleDutyDate(schedule)!) : "↻ Toda semana"}</span>
              <span className={pl.badge}>{MODALITY_LABEL[schedule.attendanceMode === "presencial" ? "presencial" : "online"]}</span>
            </>
          ) : null}
          footer={schedule ? (
            <>
              {archived ? (
                <button type="button" className={cn(pl.pill, pl.pillPrimary, pl.pillWide)} disabled={pending} onClick={() => runAction(restoreDutyScheduleAction, "Plantão restaurado como inativo.")}>
                  {pending ? "Restaurando…" : "Restaurar"}
                </button>
              ) : (
                <button type="button" className={cn(pl.pill, pl.pillPrimary, pl.pillWide)} disabled={pending} onClick={() => onEdit(schedule)}>Editar plantão</button>
              )}
              <PlMenu
                side="top"
                triggerClassName={pl.iconbtn}
                triggerLabel="Mais ações"
                trigger={<DotsIcon />}
                items={archived ? [
                  { label: "Excluir", danger: true, onSelect: () => setConfirmDelete(true), disabled: pending },
                ] : [
                  { label: "Duplicar", onSelect: () => runAction(duplicateDutyScheduleAction, "Cópia criada como inativa."), disabled: pending },
                  { label: schedule.status === "active" ? "Desativar" : "Ativar", onSelect: () => runAction(toggleDutyScheduleAction, schedule.status === "active" ? "Plantão desativado." : "Plantão ativado."), disabled: pending },
                  { label: "Arquivar", danger: true, onSelect: () => setConfirmArchive(true), disabled: pending },
                  { label: "Excluir", danger: true, onSelect: () => setConfirmDelete(true), disabled: pending },
                ]}
              />
            </>
          ) : null}
        >
          {schedule ? (
            <>
              {/* Volta do atalho para a página do plantão (27/11/2026): dia a dia, presença, leads e histórico completo. */}
              <Link href={`/leads/distribuicao/plantao/${schedule.id}`} className={cn(pl.pill, pl.pillQuiet)} style={{ alignSelf: "flex-start" }}>
                Abrir página do plantão
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8" /></svg>
              </Link>
              <dl className={pl.dl}>
                <dt>Unidades</dt><dd>{units}</dd>
                <dt>Fila</dt><dd>{schedule.queueName}</dd>
                <dt>Origem dos leads</dt><dd>{schedule.credentialName ?? "Todas as origens"}</dd>
                <dt>{single ? "Data" : "Repete toda semana"}</dt>
                <dd>{single ? dateTag(singleDutyDate(schedule)!) : `${DAYS_FULL[schedule.dayOfWeek]} · ${dateLabel(schedule.validFrom)} a ${dateLabel(lastIncludedDay(schedule.validUntil))}`}</dd>
                <dt>Horário</dt><dd>{schedule.startsAt.slice(0, 5)} às {schedule.endsAt.slice(0, 5)}</dd>
                <dt>Corretores</dt><dd>mínimo {schedule.minimumBrokers}{schedule.maximumBrokers ? ` · máximo ${schedule.maximumBrokers}` : ""}</dd>
                <dt>Limite por corretor</dt><dd>{schedule.maxLeadsPerBroker ? `${schedule.maxLeadsPerBroker} leads por dia de plantão` : "Sem limite"}</dd>
                <dt>Fuso</dt><dd>{schedule.timezone}</dd>
              </dl>

              <PlSection
                id="plantao-escalados"
                title="Escalados"
                aside={<span className={cn(pl.badge, coverage?.covered ? pl.bGood : pl.bWarn, pl.num)}>{coverage?.assigned} de {coverage?.minimum} mín.</span>}
                hint={coverage?.covered ? "Mínimo de corretores atendido. A escala não bloqueia a distribuição." : `Faltam ${(coverage?.minimum ?? 0) - (coverage?.assigned ?? 0)} corretor(es) para o mínimo. A distribuição não é bloqueada.`}
              >
                {shifts ? (
                  <PlSegmented
                    label="Turno de quem você adicionar"
                    value={addShift}
                    onChange={setAddShift}
                    options={shifts.map((shift) => ({ value: shift.key, label: shift.label.split(" · ")[0], sub: shift.label.split(" · ")[1] }))}
                  />
                ) : null}
                <label className={pl.searchField}>
                  <SearchIcon />
                  <span className={pl.srOnly}>Adicionar corretor por nome ou código</span>
                  <input type="search" value={brokerSearch} onChange={(event) => setBrokerSearch(event.target.value)} placeholder="Adicionar corretor por nome ou código" disabled={pending || schedule.status !== "active"} />
                </label>
                {query && schedule.status === "active" ? (
                  <div className={pl.results}>
                    {searchingBrokers ? (
                      <p className={cn(pl.small, pl.row)} role="status">Buscando corretores…</p>
                    ) : filteredEligibleBrokers.length || filteredInvited.length ? (
                      <>
                        {filteredInvited.map((person) => (
                          <div key={`invite:${person.id}`} className={pl.row}>
                            <span className={pl.av} aria-hidden="true">{initials(person.name)}</span>
                            <span className={pl.rowBody}>
                              <span className={pl.rowName}>{person.name}</span>
                              <span className={pl.rowMeta}>{person.internalCode ? `${person.internalCode} · ` : ""}{person.branchName ? `${person.branchName} · ` : ""}<span className={pl.warnText}>Ainda sem conta: entra com convite pendente</span></span>
                            </span>
                            <button type="button" className={cn(pl.iconbtn, pl.iconbtnGhost)} aria-label={`Adicionar ${person.name} a este plantão com convite pendente`} disabled={pending} onClick={() => addInvited(person)}>
                              {addingBrokerId === person.id ? <Loader2Icon className="animate-spin" /> : <PlusIcon />}
                            </button>
                          </div>
                        ))}
                        {filteredEligibleBrokers.map((broker) => (
                          <div key={broker.id} className={pl.row}>
                            <span className={pl.av} aria-hidden="true">{initials(broker.name)}</span>
                            <span className={pl.rowBody}>
                              <span className={pl.rowName}>{broker.name}</span>
                              <span className={pl.rowMeta}>
                                {broker.internalCode ? `${broker.internalCode} · ` : ""}{broker.branchName ? `${broker.branchName} · ` : ""}{broker.availabilityStatus === "available" ? "Disponível" : "Pausado"}
                                {outsideType(broker) ? <span className={pl.warnText}> · fora das unidades do tipo</span> : null}
                              </span>
                            </span>
                            <button type="button" className={cn(pl.iconbtn, pl.iconbtnGhost)} aria-label={`Adicionar ${broker.name} a este plantão`} disabled={pending}
                              onClick={() => (outsideType(broker) ? setConfirmOutside({ id: broker.id, name: broker.name, branchName: broker.branchName }) : assignBroker(broker.id))}>
                              {addingBrokerId === broker.id ? <Loader2Icon className="animate-spin" /> : <PlusIcon />}
                            </button>
                          </div>
                        ))}
                      </>
                    ) : (
                      <p className={cn(pl.small, pl.row)}>Nenhum corretor elegível encontrado.</p>
                    )}
                  </div>
                ) : null}
                {sections.map((section) => (
                  <div key={section.key} className={pl.section} style={{ gap: 4 }}>
                    {section.label ? <p className={cn(pl.subhead, pl.num)}>{section.label} · {section.entries.length}</p> : null}
                    <ul className={pl.rows}>
                      {section.entries.map((assignment) => (
                        <li key={`${section.key}:${assignment.id}`} className={pl.row}>
                          <span className={pl.av} aria-hidden="true">{initials(assignment.brokerName)}</span>
                          <span className={pl.rowBody}>
                            <span className={pl.rowName}>{assignment.brokerName}</span>
                            <span className={pl.rowMeta}>
                              {shifts ? (shifts.find((shift) => shift.key === assignmentShift(schedule, assignment))?.label ?? `${assignment.startsAt.slice(0, 5)} às ${assignment.endsAt.slice(0, 5)}`) : "Escalado neste horário"}
                              {assignment.published ? " · escala do mês" : ""}
                            </span>
                          </span>
                          {shifts && !assignment.published ? (
                            <PlSelect
                              aria-label={`Turno de ${assignment.brokerName}`}
                              style={{ width: 116, flex: "none" }}
                              value={assignmentShift(schedule, assignment) ?? ""}
                              disabled={pending}
                              onChange={(value) => { if (value) changeShift(assignment, value as DutyShiftKey); }}
                              options={shifts.map((shift) => ({ value: shift.key, label: shift.label.split(" · ")[0] }))}
                            />
                          ) : null}
                          {passDate ? (
                            <button type="button" className={cn(pl.pill, pl.pillGhost, pl.pillSm)} aria-label={`Passar o plantão de ${assignment.brokerName} para outra pessoa`} aria-expanded={passingBrokerId === assignment.brokerId} disabled={pending}
                              onClick={() => setPassingBrokerId(passingBrokerId === assignment.brokerId ? null : assignment.brokerId)}>
                              Passar
                            </button>
                          ) : null}
                          <button type="button" className={cn(pl.iconbtn, pl.iconbtnGhost)} aria-label={`Tirar ${assignment.brokerName} do plantão`} disabled={pending} onClick={() => removeAssignment(assignment)}>
                            <CloseIcon />
                          </button>
                        </li>
                      ))}
                    </ul>
                    {passDate && passingBrokerId && section.entries.some((entry) => entry.brokerId === passingBrokerId) ? (
                      <DutyPassPicker
                        key={passingBrokerId}
                        occurrenceId={`${schedule.id}:${passDate}`}
                        fromBrokerId={passingBrokerId}
                        onCancel={() => setPassingBrokerId(null)}
                        onDone={() => { setPassingBrokerId(null); router.refresh(); }}
                      />
                    ) : null}
                    {!section.entries.length ? <p className={pl.emptyBox}>{section.label ? "Ninguém neste turno." : "Nenhum corretor escalado."}</p> : null}
                  </div>
                ))}
                {pendingInvites?.entries.length ? (
                  <div className={pl.section} style={{ gap: 4 }}>
                    <p className={cn(pl.subhead, pl.num)}>Convite pendente · {pendingInvites.entries.length}</p>
                    <ul className={pl.rows}>
                      {pendingInvites.entries.map((entry) => (
                        <li key={entry.entryId} className={cn(pl.row, pl.rowDashed)}>
                          <span className={pl.av} aria-hidden="true">{initials(entry.name)}</span>
                          <span className={pl.rowBody}>
                            <span className={pl.rowName}>{entry.name}</span>
                            <span className={pl.rowMeta}>Ainda sem conta: não recebe leads até aceitar o convite.</span>
                          </span>
                          <span className={cn(pl.badge, pl.bWarn)}>Convite pendente</span>
                          <button type="button" className={cn(pl.iconbtn, pl.iconbtnGhost)} aria-label={`Tirar ${entry.name} do plantão`} disabled={pending} onClick={() => removeInvited(entry)}>
                            <CloseIcon />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </PlSection>

              <PlSection
                id="plantao-historico"
                title="Histórico"
                aside={<Link href={`/leads/distribuicao/plantao/${schedule.id}`} className={cn(pl.pill, pl.pillGhost, pl.pillSm)} style={{ color: "var(--d-action-text)" }}>Ver tudo</Link>}
              >
                {history.length ? history.map((event, index) => (
                  <p key={`${event.action}-${event.createdAt.toISOString()}-${index}`} className={cn(pl.p, pl.num)}>
                    {actionLabel(event.action)}{event.actorName ? ` por ${event.actorName}` : ""} · {new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(event.createdAt).replace(", ", " às ")}
                  </p>
                )) : <p className={pl.small}>Nenhum evento de histórico disponível.</p>}
              </PlSection>
            </>
          ) : null}
        </PlSheet>
        <PlConfirm
          open={Boolean(confirmOutside)}
          onOpenChange={(next) => { if (!next) setConfirmOutside(null); }}
          title={`Escalar ${confirmOutside?.name ?? ""} mesmo assim?`}
          description={`A unidade dele (${confirmOutside?.branchName ?? "sem unidade"}) não participa do tipo ${schedule?.typeName ?? "deste plantão"}. Ele vai receber os leads do plantão normalmente.`}
          confirmLabel="Escalar mesmo assim"
          pending={pending}
          onConfirm={() => { if (confirmOutside) assignBroker(confirmOutside.id); setConfirmOutside(null); }}
        />
        <PlConfirm
          open={confirmArchive}
          onOpenChange={setConfirmArchive}
          title="Arquivar este plantão?"
          description={`Ele sairá da distribuição e os ${assignments.length} corretor(es) da escala ficarão inativos neste plantão. O histórico será preservado e a regra poderá ser restaurada.`}
          confirmLabel={pending ? "Arquivando…" : "Arquivar plantão"}
          danger
          hold
          pending={pending}
          onConfirm={() => runAction(archiveDutyScheduleAction, "Plantão arquivado.", true)}
        />
        <PlConfirm
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          title="Excluir este plantão permanentemente?"
          description="Esta ação remove a regra e a escala de corretores de forma definitiva. O registro de auditoria será preservado, mas o plantão não poderá ser restaurado."
          confirmLabel={pending ? "Excluindo…" : "Excluir plantão"}
          danger
          hold
          pending={pending}
          onConfirm={() => runAction(deleteDutyScheduleAction, "Plantão excluído permanentemente.", true)}
        />
      </>
    );
  }

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent>
          <SheetHeader>
            {schedule && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={schedule.status} />
                  <DutyTypeTag name={schedule.typeName} hue={schedule.typeHue} />
                  <Badge variant="outline">{MODALITY_LABEL[schedule.attendanceMode === "presencial" ? "presencial" : "online"]}</Badge>
                  <span className="text-xs text-muted-foreground">{schedule.typeBranchIds.length ? typeUnitsLabel({ branchIds: schedule.typeBranchIds }, snapshot.branches) : schedule.branchName ?? "Todas as unidades"}</span>
                </div>
                <SheetTitle className="flex flex-wrap items-center gap-2">
                  {schedule.name}
                  <Badge variant="outline" className="font-normal tabular-nums">
                    {isSingleDaySchedule(schedule) ? dateTag(singleDutyDate(schedule)!) : `↻ ${DAYS[schedule.dayOfWeek]}`}
                  </Badge>
                </SheetTitle>
                <SheetDescription>
                  {schedule.queueName} · {DAYS_FULL[schedule.dayOfWeek]} ·{" "}
                  {schedule.startsAt.slice(0, 5)}–{schedule.endsAt.slice(0, 5)}
                </SheetDescription>
                <Button
                  className="mt-1 w-fit gap-2 text-xs"
                  render={<Link href={`/leads/distribuicao/plantao/${schedule.id}`} />}
                  size="sm"
                  variant="outline"
                >
                  <ArrowSquareOut className="size-4" />
                  Ver plantão e histórico
                </Button>
              </>
            )}
          </SheetHeader>
          {schedule && (
            <>
              <SheetBody contentClassName="grid gap-4">
                <SheetSection>
                  <SheetSectionHeader>
                    <div>
                      <SheetSectionLabel>Cobertura</SheetSectionLabel>
                      <p className="text-xs text-muted-foreground">
                        A escala não bloqueia a distribuição enquanto estiver incompleta.
                      </p>
                    </div>
                    <Badge variant={coverage?.covered ? "success" : "warning"}>
                      {coverage?.assigned}/{coverage?.minimum}
                    </Badge>
                  </SheetSectionHeader>
                  <div className="p-4">
                    {coverage?.covered ? (
                      <p className="text-sm text-success">Mínimo de corretores atendido.</p>
                    ) : (
                      <p className="text-sm text-warning">
                        Faltam {(coverage?.minimum ?? 0) - (coverage?.assigned ?? 0)} corretor(es)
                        para atingir o mínimo.
                      </p>
                    )}
                  </div>
                </SheetSection>
                <SheetSection>
                  <SheetSectionHeader>
                    <div>
                      <SheetSectionLabel>Regra</SheetSectionLabel>
                      <p className="text-xs text-muted-foreground">
                        Detalhes que definem a entrada do plantão.
                      </p>
                    </div>
                  </SheetSectionHeader>
                  <dl className="grid gap-3 p-4 text-sm">
                    <div className="flex justify-between gap-4">
                      <dt className="text-muted-foreground">Origem</dt>
                      <dd className="text-right">
                        {schedule.credentialName ?? "Todas as origens"}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-muted-foreground">{isSingleDaySchedule(schedule) ? "Data" : "Repete toda semana"}</dt>
                      <dd className="text-right">
                        {isSingleDaySchedule(schedule)
                          ? dateTag(singleDutyDate(schedule)!)
                          : `${dateLabel(schedule.validFrom)} · ${dateLabel(lastIncludedDay(schedule.validUntil))}`}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-muted-foreground">Limite por corretor</dt>
                      <dd className="text-right">{schedule.maxLeadsPerBroker ? `${schedule.maxLeadsPerBroker} leads por dia de plantão` : "Sem limite"}</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-muted-foreground">Timezone</dt>
                      <dd>{schedule.timezone}</dd>
                    </div>
                  </dl>
                </SheetSection>
                <SheetSection>
                  <SheetSectionHeader>
                    <div>
                      <SheetSectionLabel>Escala de corretores</SheetSectionLabel>
                      <p className="text-xs text-muted-foreground">
                        Adicione ou remova pessoas do plantão.
                      </p>
                    </div>
                  </SheetSectionHeader>
                  <div className="grid gap-3 p-4">
                    {shifts ? (
                      <div className="grid gap-1.5">
                        <p className="text-xs font-medium text-muted-foreground">Turno de quem você adicionar</p>
                        <div className="grid grid-cols-3 rounded-[var(--radius-card)] border border-border bg-muted/40 p-0.5" role="radiogroup" aria-label="Turno de quem você adicionar">
                          {shifts.map((shift) => (
                            <button
                              key={shift.key}
                              type="button"
                              role="radio"
                              aria-checked={addShift === shift.key}
                              onClick={() => setAddShift(shift.key)}
                              className={cn(
                                "rounded-full px-2 py-1.5 text-xs font-medium",
                                addShift === shift.key ? "bg-background text-foreground shadow-none" : "text-muted-foreground hover:text-foreground",
                              )}
                            >
                              {shift.label.split(" · ")[0]}
                              <span className="block text-[10px] font-normal text-muted-foreground">{shift.label.split(" · ")[1]}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}
                    <div className="grid gap-2">
                      <Input
                        value={brokerSearch}
                        onChange={(event) => setBrokerSearch(event.target.value)}
                        placeholder="Pesquisar corretor por nome ou código"
                        aria-label="Pesquisar corretor por nome ou código"
                        disabled={pending || schedule.status !== "active"}
                      />
                      {brokerSearch.trim() && schedule.status === "active" ? (
                        <div className="rounded-[var(--radius-card)] border border-border/70 bg-card">
                          {searchingBrokers ? (
                            <p className="flex items-center gap-2 px-3 py-2.5 text-xs text-muted-foreground">
                              <Loader2Icon className="size-3.5 animate-spin" />
                              Buscando corretores…
                            </p>
                          ) : filteredEligibleBrokers.length || filteredInvited.length ? (
                            <div className="max-h-52 divide-y divide-border/60 overflow-y-auto">
                              {filteredInvited.map((person) => (
                                <div key={`invite:${person.id}`} className="flex items-center justify-between gap-2 px-3 py-2">
                                  <div className="min-w-0">
                                    <p className="truncate text-sm font-medium">{person.name}</p>
                                    <p className="truncate text-[11px] text-muted-foreground">
                                      {person.internalCode ? `${person.internalCode} · ` : ""}
                                      {person.branchName ? `${person.branchName} · ` : ""}
                                      <span className="text-warning">Ainda sem conta: entra com convite pendente</span>
                                    </p>
                                  </div>
                                  <Button
                                    type="button"
                                    size="icon-sm"
                                    variant="outline"
                                    className="shrink-0"
                                    aria-label={`Adicionar ${person.name} a este plantão com convite pendente`}
                                    title={`Adicionar ${person.name}`}
                                    disabled={pending}
                                    onClick={() => addInvited(person)}
                                  >
                                    {addingBrokerId === person.id ? <Loader2Icon className="size-4 animate-spin" /> : <Plus className="size-4" />}
                                  </Button>
                                </div>
                              ))}
                              {filteredEligibleBrokers.map((broker) => (
                                <div
                                  key={broker.id}
                                  className="flex items-center justify-between gap-2 px-3 py-2"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate text-sm font-medium">{broker.name}</p>
                                    <p className="truncate text-[11px] text-muted-foreground">
                                      {broker.internalCode ? `${broker.internalCode} · ` : ""}
                                      {broker.branchName ? `${broker.branchName} · ` : ""}
                                      {broker.availabilityStatus === "available" ? "Disponível" : "Pausado"}
                                      {outsideType(broker) ? <span className="text-warning"> · fora das unidades do tipo</span> : null}
                                    </p>
                                  </div>
                                  <Button
                                    type="button"
                                    size="icon-sm"
                                    variant="outline"
                                    className="shrink-0"
                                    aria-label={`Adicionar ${broker.name} a este plantão`}
                                    title={`Adicionar ${broker.name}`}
                                    disabled={pending}
                                    onClick={() => (outsideType(broker) ? setConfirmOutside({ id: broker.id, name: broker.name, branchName: broker.branchName }) : assignBroker(broker.id))}
                                  >
                                    {addingBrokerId === broker.id ? (
                                      <Loader2Icon className="size-4 animate-spin" />
                                    ) : (
                                      <Plus className="size-4" />
                                    )}
                                  </Button>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="px-3 py-2.5 text-xs text-muted-foreground">
                              Nenhum corretor elegível encontrado.
                            </p>
                          )}
                        </div>
                      ) : null}
                    </div>
                    {(shifts ? shifts.filter((shift) => shift.key !== "dia").map((shift) => ({
                      key: shift.key,
                      label: shift.label as string | null,
                      entries: assignments.filter((assignment) => worksInShift(assignmentShift(schedule, assignment), shift.key as "manha" | "tarde")),
                    })) : [{ key: "todos", label: null as string | null, entries: assignments }]).map((section) => (
                    <div key={section.key} className="grid gap-2">
                      {section.label ? <p className="text-xs font-semibold text-muted-foreground">{section.label} · {section.entries.length}</p> : null}
                      {section.entries.map((assignment) => (
                        <div
                          key={`${section.key}:${assignment.id}`}
                          className="flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-border/70 bg-muted/20 px-3 py-2"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium">
                              {assignment.brokerName}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              {shifts ? (shifts.find((shift) => shift.key === assignmentShift(schedule, assignment))?.label ?? `${assignment.startsAt.slice(0, 5)}–${assignment.endsAt.slice(0, 5)}`) : "Escalado neste horário"}
                            </span>
                          </span>
                          {shifts && !assignment.published ? (
                            <AppSelect
                              aria-label={`Turno de ${assignment.brokerName}`}
                              className="w-28 shrink-0"
                              value={assignmentShift(schedule, assignment) ?? ""}
                              onValueChange={(value) => { if (value) changeShift(assignment, value as DutyShiftKey); }}
                              options={shifts.map((shift) => ({ value: shift.key, label: shift.label.split(" · ")[0] }))}
                              disabled={pending}
                            />
                          ) : null}
                          {passDate ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Passar o plantão de ${assignment.brokerName} para outra pessoa`}
                              aria-expanded={passingBrokerId === assignment.brokerId}
                              onClick={() => setPassingBrokerId(passingBrokerId === assignment.brokerId ? null : assignment.brokerId)}
                              disabled={pending}
                            >
                              Passar
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Remover ${assignment.brokerName} da escala`}
                            onClick={() => removeAssignment(assignment)}
                            disabled={pending}
                          >
                            <Trash className="size-4" />
                          </Button>
                        </div>
                      ))}
                      {passDate && passingBrokerId && section.entries.some((entry) => entry.brokerId === passingBrokerId) ? (
                        <DutyPassPicker
                          key={passingBrokerId}
                          occurrenceId={`${schedule.id}:${passDate}`}
                          fromBrokerId={passingBrokerId}
                          onCancel={() => setPassingBrokerId(null)}
                          onDone={() => { setPassingBrokerId(null); router.refresh(); }}
                        />
                      ) : null}
                      {!section.entries.length && (
                        <p className="rounded-[var(--radius-card)] border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                          {section.label ? "Ninguém neste turno." : "Nenhum corretor escalado."}
                        </p>
                      )}
                    </div>
                    ))}
                    {pendingInvites?.entries.length ? (
                      <div className="grid gap-2">
                        <p className="text-xs font-semibold text-muted-foreground">Convite pendente · {pendingInvites.entries.length}</p>
                        {pendingInvites.entries.map((entry) => (
                          <div key={entry.entryId} className="flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-dashed border-border px-3 py-2">
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-medium">{entry.name}</span>
                              <span className="block text-xs text-muted-foreground">Ainda sem conta: não recebe leads até aceitar o convite.</span>
                            </span>
                            <span className="flex shrink-0 items-center gap-1">
                              <Badge variant="warning">Convite pendente</Badge>
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label={`Remover ${entry.name} do plantão`}
                                onClick={() => removeInvited(entry)}
                                disabled={pending}
                              >
                                <Trash className="size-4" />
                              </Button>
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </SheetSection>
                <SheetSection>
                  <SheetSectionHeader>
                    <div>
                      <SheetSectionLabel>Histórico</SheetSectionLabel>
                      <p className="text-xs text-muted-foreground">
                        Alterações auditadas deste plantão.
                      </p>
                    </div>
                  </SheetSectionHeader>
                  <div className="grid gap-2 p-4">
                    {history.map((event, index) => (
                      <div
                        key={`${event.action}-${event.createdAt.toISOString()}-${index}`}
                        className="flex justify-between gap-3 text-xs"
                      >
                        <span>
                          {actionLabel(event.action)} · {event.actorName ? <PersonInitials name={event.actorName} className="mr-1 align-middle" /> : null}{event.actorName}
                        </span>
                        <time className="shrink-0 text-muted-foreground">
                          {new Intl.DateTimeFormat("pt-BR", {
                            dateStyle: "short",
                            timeStyle: "short",
                          }).format(event.createdAt)}
                        </time>
                      </div>
                    ))}
                    {!history.length && (
                      <p className="text-xs text-muted-foreground">
                        Nenhum evento de histórico disponível.
                      </p>
                    )}
                  </div>
                </SheetSection>
              </SheetBody>
              <SheetFooter>
                {schedule.status === "archived" ? (
                  <>
                    <Button
                      variant="outline"
                      onClick={() =>
                        runAction(restoreDutyScheduleAction, "Plantão restaurado como inativo.")
                      }
                      disabled={pending}
                    >
                      Restaurar
                    </Button>
                    <Button
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      onClick={() => setConfirmDelete(true)}
                      disabled={pending}
                    >
                      Excluir
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      variant="outline"
                      onClick={() =>
                        runAction(
                          toggleDutyScheduleAction,
                          schedule.status === "active" ? "Plantão desativado." : "Plantão ativado.",
                        )
                      }
                      disabled={pending}
                    >
                      {schedule.status === "active" ? "Desativar" : "Ativar"}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() =>
                        runAction(duplicateDutyScheduleAction, "Cópia criada como inativa.")
                      }
                      disabled={pending}
                    >
                      <Copy />
                      Duplicar
                    </Button>
                    <Button variant="outline" onClick={() => onEdit(schedule)} disabled={pending}>
                      <PencilSimple />
                      Editar
                    </Button>
                    <Button
                      variant="destructive"
                      onClick={() => setConfirmArchive(true)}
                      disabled={pending}
                    >
                      <Trash />
                      Arquivar
                    </Button>
                    <Button
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      onClick={() => setConfirmDelete(true)}
                      disabled={pending}
                    >
                      Excluir
                    </Button>
                  </>
                )}
              </SheetFooter>
            </>
          )}
        </SheetContent>
      </Sheet>
      <Dialog open={Boolean(confirmOutside)} onOpenChange={(next) => { if (!next) setConfirmOutside(null); }}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Escalar {confirmOutside?.name} mesmo assim?</DialogTitle>
            <DialogDescription>
              A unidade dele ({confirmOutside?.branchName ?? "sem unidade"}) não participa do tipo {schedule?.typeName ?? "deste plantão"}. Ele vai receber os leads do plantão normalmente.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOutside(null)} disabled={pending}>Cancelar</Button>
            <Button onClick={() => { if (confirmOutside) assignBroker(confirmOutside.id); setConfirmOutside(null); }} disabled={pending}>Escalar mesmo assim</Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
      <Dialog open={confirmArchive} onOpenChange={setConfirmArchive}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Arquivar este plantão?</DialogTitle>
            <DialogDescription>
              Ele sairá da distribuição e os {assignments.length} corretor(es) da escala ficarão
              inativos neste plantão. O histórico será preservado e a regra poderá ser restaurada.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmArchive(false)} disabled={pending}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              onClick={() => runAction(archiveDutyScheduleAction, "Plantão arquivado.", true)}
              disabled={pending}
            >
              Arquivar plantão
            </Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Excluir este plantão permanentemente?</DialogTitle>
            <DialogDescription>
              Esta ação remove a regra e a escala de corretores de forma definitiva. O registro de auditoria será preservado, mas o plantão não poderá ser restaurado.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(false)} disabled={pending}>Cancelar</Button>
            <Button variant="destructive" onClick={() => runAction(deleteDutyScheduleAction, "Plantão excluído permanentemente.", true)} disabled={pending}>Excluir plantão</Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </>
  );
}

type QueueOption = { id: string; name: string; offerIntervalMinutes?: number | null };

function shiftMonth(key: string, offset: number) {
  const [year, month] = key.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function lastDayOfMonth(monthKey: string) {
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

function outsideLabel(schedule: Schedule, reason: "ends_before" | "starts_after" | "no_weekday" | "empty_range") {
  if (reason === "empty_range") return "Não tem nenhuma data válida: abra e escolha a data";
  if (reason === "ends_before") return `Terminou em ${dateLabel(lastIncludedDay(schedule.validUntil))}`;
  if (reason === "starts_after") return `Começa em ${dateLabel(schedule.validFrom)}`;
  return "Não cai neste mês";
}

function isPreviewPromise(value: unknown): value is Promise<DutyQueueOrderPreview[] | null> {
  return typeof (value as { then?: unknown } | null)?.then === "function";
}

export function DutyOperationsWorkspace({ snapshot, queues = [], queueOrders = [], monthlySchedulingEnabled = false, canPlanMonthlySchedule = false, initialMonthlyScheduleMonth = null }: { snapshot: Snapshot; queues?: QueueOption[]; queueOrders?: DutyQueueOrderPreview[] | null | Promise<DutyQueueOrderPreview[] | null>; monthlySchedulingEnabled?: boolean; canPlanMonthlySchedule?: boolean; initialMonthlyScheduleMonth?: string | null }) {
  const router = useRouter();
  const directorLite = useDirectorLitePage();
  const currentMonthKey = getOperationalMonthKey();
  // One month drives the whole tab: the plantões shown, the scale and "Novo plantão".
  const [month, setMonth] = useState(() => initialMonthlyScheduleMonth ?? currentMonthKey);
  const [plannerOpen, setPlannerOpen] = useState(Boolean(initialMonthlyScheduleMonth));
  const [showArchived, setShowArchived] = useState(false);
  const [typesOpen, setTypesOpen] = useState(false);
  // Calendar filter by plantão type (empty = all).
  const [typeFilter, setTypeFilter] = useState<string[]>([]);
  const [selectedSchedule, setSelectedSchedule] = useState<Schedule | null>(null);
  const [formSchedule, setFormSchedule] = useState<Schedule | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  // "Novo plantão" from inside the scale: swap drawers, then come back to it.
  const [returnToPlanner, setReturnToPlanner] = useState(false);
  // Day clicked in the calendar: "Novo plantão" opens on that date.
  const [createDate, setCreateDate] = useState<string | null>(null);
  const plansState = useMonthlyDutyPlans(monthlySchedulingEnabled);
  const { load: loadPlan } = plansState;
  // Lite 1:1: "N plantões não acontecem" abre e fecha; "Foto na confirmação por unidade" abre pela gaveta.
  const [outsideOpen, setOutsideOpen] = useState(false);
  const [unitPhotoOpen, setUnitPhotoOpen] = useState(false);

  useEffect(() => {
    // The previous month's escala may run into this month (a period that crosses it).
    if (monthlySchedulingEnabled) queueMicrotask(() => { void loadPlan(month); void loadPlan(shiftMonth(month, -1)); });
  }, [loadPlan, month, monthlySchedulingEnabled]);

  // Month arrows stop at the first and last month that have a plantão
  // (open-ended weekly rules: at most 12 months ahead).
  const { firstMonth, lastMonth } = useMemo(() => {
    const cap = shiftMonth(currentMonthKey, 12);
    let first = currentMonthKey;
    let last = currentMonthKey;
    for (const schedule of snapshot.schedules) {
      if (schedule.status === "archived") continue;
      const from = dateInputValue(schedule.validFrom).slice(0, 7);
      const until = schedule.validUntil ? dateInputValue(lastIncludedDay(schedule.validUntil)).slice(0, 7) : cap;
      if (until < from) continue;
      if (from < first) first = from;
      if (until > last) last = until;
    }
    return { firstMonth: first, lastMonth: last > cap ? cap : last };
  }, [currentMonthKey, snapshot.schedules]);
  const visibleSchedules = useMemo(
    () => snapshot.schedules.filter((schedule) => (showArchived || schedule.status !== "archived") && (!typeFilter.length || typeFilter.includes(schedule.typeId ?? "__none"))),
    [showArchived, snapshot.schedules, typeFilter],
  );
  // Types that have a plantão (for the legend), "Sem tipo" last.
  const legendTypes = useMemo(() => {
    const used = new Set(snapshot.schedules.filter((schedule) => schedule.status !== "archived").map((schedule) => schedule.typeId ?? "__none"));
    return [
      ...snapshot.types.filter((type) => used.has(type.id)).map((type) => ({ key: type.id, name: type.name as string | null, hue: type.colorHue })),
      ...(used.has("__none") ? [{ key: "__none", name: null as string | null, hue: null as number | null }] : []),
    ];
  }, [snapshot.schedules, snapshot.types]);
  const coverageById = useMemo(
    () => new Map(visibleSchedules.map((schedule) => [schedule.id, monthCoverage(schedule, month)])),
    [month, visibleSchedules],
  );
  const monthSchedules = visibleSchedules.filter((schedule) => coverageById.get(schedule.id)?.covered);
  const progressById = useMemo(() => {
    const now = new Date();
    return new Map(monthSchedules.map((schedule) => [schedule.id, monthShiftProgress(schedule, month, now)]));
  }, [month, monthSchedules]);
  const outsideSchedules = visibleSchedules.filter((schedule) => !coverageById.get(schedule.id)?.covered && schedule.status !== "archived");
  const plannerSchedules = useMemo(() => snapshot.schedules.filter((schedule) => schedule.status === "active"), [snapshot.schedules]);
  const plan = plansState.plans[month];
  const previousPlan = plansState.plans[shiftMonth(month, -1)];
  // Plantões with brokers in an escala of this month or of the previous one (when its period runs into this one).
  const { publishedScheduleIds, draftScheduleIds } = useMemo(() => {
    const published = new Set<string>();
    const draft = new Set<string>();
    for (const item of [plan, previousPlan]) {
      if (!item) continue;
      for (const occurrence of item.occurrences) {
        if (occurrence.assignedCount <= 0 || !occurrence.dutyDate.startsWith(month)) continue;
        // A newer draft that keeps a plantão the published revision already staffed: that plantão is live, not pending.
        const live = item.status === "published" || item.publishedOccurrenceIds.includes(occurrence.id);
        (live ? published : draft).add(occurrence.scheduleId);
      }
    }
    for (const id of published) draft.delete(id);
    return { publishedScheduleIds: published, draftScheduleIds: draft };
  }, [month, plan, previousPlan]);

  const repeatingScheduleIds = useMemo(
    () => new Set(monthSchedules.filter((schedule) => !isSingleDaySchedule(schedule)).map((schedule) => schedule.id)),
    [monthSchedules],
  );
  const gapScheduleIds = useMemo(
    () => new Set(monthSchedules.filter((schedule) => schedule.status === "active" && !coverageLabel(schedule, snapshot).covered).map((schedule) => schedule.id)),
    [monthSchedules, snapshot],
  );
  const monthDays = summarizeDutyDays(monthSchedules.filter((schedule) => schedule.status === "active").map((schedule) => progressById.get(schedule.id)));
  const gapCount = summarizeDutyDays(monthSchedules.filter((schedule) => schedule.status === "active" && gapScheduleIds.has(schedule.id) && !publishedScheduleIds.has(schedule.id)).map((schedule) => progressById.get(schedule.id))).upcoming;

  function openCreate(date: string | null = null) {
    setCreateDate(date);
    setFormSchedule(null);
    setFormOpen(true);
  }
  function openEdit(schedule: Schedule) {
    setSelectedSchedule(null);
    setFormSchedule(schedule);
    setFormOpen(true);
  }
  function chooseMonth(key: string) {
    setMonth(key);
    if (plannerOpen) updateMonthParam(key);
  }
  function updateMonthParam(value: string | null) {
    const url = new URL(window.location.href);
    if (value) url.searchParams.set("escalaMes", value);
    else url.searchParams.delete("escalaMes");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }
  function setPlanner(open: boolean) {
    setPlannerOpen(open);
    updateMonthParam(open ? month : null);
  }

  /** One click: keep the plantão going until the last day of the viewed month. */
  async function extendSchedule(scheduleId: string) {
    const schedule = snapshot.schedules.find((item) => item.id === scheduleId);
    if (!schedule) return false;
    const formData = new FormData();
    formData.set("scheduleId", schedule.id);
    formData.set("name", schedule.name);
    formData.set("typeName", schedule.typeName ?? "");
    if (schedule.typeId) formData.set("typeId", schedule.typeId);
    formData.set("dayOfWeek", String(schedule.dayOfWeek));
    formData.set("startsAt", schedule.startsAt);
    formData.set("endsAt", schedule.endsAt);
    formData.set("minimumBrokers", String(schedule.minimumBrokers));
    formData.set("maximumBrokers", schedule.maximumBrokers === null ? "" : String(schedule.maximumBrokers));
    formData.set("maxLeadsPerBroker", schedule.maxLeadsPerBroker == null ? "" : String(schedule.maxLeadsPerBroker));
    formData.set("validFrom", dateInputValue(schedule.validFrom));
    formData.set("validUntil", lastDayOfMonth(month));
    if (schedule.webhookCredentialId) formData.set("webhookCredentialId", schedule.webhookCredentialId);
    const result = await updateDutyScheduleAction({}, formData);
    if (!result.success) {
      plantaoFailed(result.error, "Não foi possível estender o plantão.");
      return false;
    }
    plantaoDone(`${schedule.name} agora vai até ${dateLabel(new Date(`${lastDayOfMonth(month)}T12:00:00Z`))}.`);
    router.refresh();
    return true;
  }

  const monthStart = `${month}-01`;
  const todayKey = dateInputValue(new Date());
  const defaultStartDate = monthStart > todayKey ? monthStart : todayKey;

  const drawers = (
    <>
      {monthlySchedulingEnabled ? (
        <MonthlyDutyPlanner
          brokers={[...snapshot.brokers, ...snapshot.pendingBrokers]}
          branches={snapshot.branches}
          types={snapshot.types}
          enabled={monthlySchedulingEnabled}
          canEdit={canPlanMonthlySchedule}
          month={month}
          open={plannerOpen}
          onOpenChange={setPlanner}
          schedules={plannerSchedules}
          plansState={plansState}
          onCreateSchedule={() => {
            setReturnToPlanner(true);
            setPlannerOpen(false);
            openCreate(null);
          }}
        />
      ) : null}
      {typesOpen ? <DutyTypesSheet open onOpenChange={setTypesOpen} types={snapshot.types} branches={snapshot.branches} /> : null}
      <DutyInspector
        key={`${selectedSchedule?.id ?? "closed"}-${selectedSchedule ? "open" : "closed"}`}
        schedule={selectedSchedule}
        open={Boolean(selectedSchedule)}
        onOpenChange={(open) => {
          if (!open) setSelectedSchedule(null);
        }}
        snapshot={snapshot}
        onEdit={openEdit}
      />
      <DutyFormSheet
        key={formSchedule?.id ?? (formOpen ? `new-${createDate ?? month}` : "closed")}
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open && returnToPlanner) {
            setReturnToPlanner(false);
            setPlannerOpen(true);
          }
        }}
        schedule={formSchedule}
        snapshot={snapshot}
        queues={queues}
        defaultStartDate={createDate ?? defaultStartDate}
      />
    </>
  );

  // Lite (27/11/2026): aba Plantões 1:1 ao artifact "Distribuição · Plantões".
  if (directorLite) {
    const monthName = monthLabel(month).replace(/ de \d{4}$/, "").toLocaleLowerCase("pt-BR");
    const settingsItems = [
      monthlySchedulingEnabled ? { label: `Escala de ${monthName}`, onSelect: () => setPlanner(true) } : null,
      canPlanMonthlySchedule ? { label: "Tipos de plantão", onSelect: () => setTypesOpen(true) } : null,
      snapshot.branches.length ? { label: snapshot.branches.length === 1 ? "Foto na confirmação da unidade" : "Foto na confirmação por unidade", onSelect: () => setUnitPhotoOpen(true) } : null,
    ];
    const desktopSettings = settingsItems.slice(1);
    return (
      <>
        <div className={cn(pl.top, pl.in)}>
          <div className={pl.topText}>
            <h2 className={cn(pl.h2, pl.h2Row)}>Plantões de {monthName} <PlInfo label="Como os plantões funcionam">Cada plantão tem um tipo e vale no dia escolhido. ↻ marca os que repetem toda semana.</PlInfo></h2>
          </div>
          <div className={pl.actions}>
            {monthlySchedulingEnabled ? (
              <button type="button" className={cn(pl.pill, pl.pillQuiet)} onClick={() => setPlanner(true)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /><path d="m9 15 2 2 4-4" /></svg>
                Escala de {monthName}
              </button>
            ) : null}
            {desktopSettings.some(Boolean) ? (
              <PlMenu triggerClassName={cn(pl.pill, pl.pillQuiet)} trigger={<>Configurações <ChevronIcon /></>} items={desktopSettings} />
            ) : null}
            <button type="button" className={cn(pl.pill, pl.pillPrimary)} onClick={() => openCreate()}>
              <PlusIcon />
              Novo plantão
            </button>
          </div>
          <div className={pl.actionsMobile}>
            <button type="button" className={cn(pl.pill, pl.pillPrimary, pl.pillWide)} onClick={() => openCreate()}><PlusIcon />Novo plantão</button>
            {settingsItems.some(Boolean) ? (
              <PlMenu triggerClassName={pl.iconbtn} triggerLabel="Escala, tipos e foto por unidade" trigger={<DotsIcon />} items={settingsItems} />
            ) : null}
          </div>
        </div>

        {/* Leads vivo (29/11/2026): faixa viva com tile colorido. */}
        <VivoStrip
          label="Números do mês"
          className={pl.in}
          items={[
            { label: "Dias com plantão", value: monthDays.total.toLocaleString("pt-BR"), icon: <CalendarDays aria-hidden="true" />, detail: <>{monthDays.upcoming} por acontecer<span className={pl.statLabelLong}> · {monthDays.finished} {monthDays.finished === 1 ? "encerrado" : "encerrados"}</span></> },
            { label: "Dias sem cobertura", value: gapCount.toLocaleString("pt-BR"), icon: <ShieldAlert aria-hidden="true" />, valueTone: gapCount ? "warning" : undefined, detail: "abaixo do mínimo" },
          ]}
        />

        {isPreviewPromise(queueOrders) ? (
          <Suspense fallback={<DutyQueueOrderBoardLoading />}>
            <StreamedDutyQueueOrderBoard previews={queueOrders} canReorder={canPlanMonthlySchedule} />
          </Suspense>
        ) : (
          <DutyQueueOrderBoard previews={queueOrders} canReorder={canPlanMonthlySchedule} />
        )}

        <section className={cn(pl.card, pl.in, pl.month)} aria-labelledby="plantoes-mes">
          <div className={pl.monthHead}>
            <div className={pl.monthNav}>
              <button type="button" className={cn(pl.iconbtn, pl.iconbtnGhost)} aria-label="Mês anterior" disabled={month <= firstMonth} onClick={() => chooseMonth(shiftMonth(month, -1))}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><path d="m15 6-6 6 6 6" /></svg>
              </button>
              <h3 id="plantoes-mes" className={pl.monthTitle}>{monthLabel(month)}</h3>
              <button type="button" className={cn(pl.iconbtn, pl.iconbtnGhost)} aria-label="Próximo mês" disabled={month >= lastMonth} onClick={() => chooseMonth(shiftMonth(month, 1))}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
              </button>
            </div>
            {legendTypes.length > 1 ? (
              <ScrollArea orientation="horizontal" className={pl.chips}>
                <div className={pl.chipsRow} role="group" aria-label="Filtrar por tipo de plantão">
                  {legendTypes.map((type) => {
                    const active = typeFilter.includes(type.key);
                    return (
                      <button key={type.key} type="button" className={pl.typechip} aria-pressed={active}
                        onClick={() => setTypeFilter((current) => (active ? current.filter((key) => key !== type.key) : [...current, type.key]))}>
                        <TypeDot hue={type.hue} name={type.name} />
                        {type.name ?? "Sem tipo"}
                      </button>
                    );
                  })}
                  {typeFilter.length ? <button type="button" className={cn(pl.pill, pl.pillSm, pl.clear)} onClick={() => setTypeFilter([])}>Limpar</button> : null}
                </div>
              </ScrollArea>
            ) : null}
          </div>
          {monthSchedules.length ? (
            <DutyMonthCalendar
              month={month}
              schedules={monthSchedules}
              progressById={progressById}
              publishedScheduleIds={publishedScheduleIds}
              draftScheduleIds={draftScheduleIds}
              gapScheduleIds={gapScheduleIds}
              repeatingScheduleIds={repeatingScheduleIds}
              canCreate
              onOpen={setSelectedSchedule}
              onCreateOnDate={(date) => openCreate(date)}
            />
          ) : (
            <div className={pl.emptyMonth}>
              <p className={pl.h4}>Nenhum plantão acontece em {monthLabel(month)}</p>
              <button type="button" className={cn(pl.pill, pl.pillQuiet)} onClick={() => openCreate()}><PlusIcon />Novo plantão</button>
            </div>
          )}
          <div className={pl.monthFoot}>
            {outsideSchedules.length ? (
              <button type="button" className={cn(pl.pill, pl.pillQuiet, pl.pillSm)} aria-expanded={outsideOpen} onClick={() => setOutsideOpen((value) => !value)}>
                {outsideSchedules.length} {outsideSchedules.length === 1 ? "plantão não acontece" : "plantões não acontecem"} em {monthName}
                <ChevronIcon open={outsideOpen} />
              </button>
            ) : <span />}
            <PlSwitch checked={showArchived} onChange={setShowArchived} label="Mostrar arquivados" />
          </div>
          {outsideOpen && outsideSchedules.length ? (
            <ul className={pl.outside}>
              {outsideSchedules.map((schedule) => {
                const coverage = coverageById.get(schedule.id);
                const reason = coverage && !coverage.covered ? coverage.reason : "no_weekday";
                return (
                  <li key={schedule.id} className={pl.outsideRow}>
                    <button type="button" className={pl.outsideOpen} onClick={() => setSelectedSchedule(schedule)}>
                      <span className={pl.outsideName}>{schedule.name} · {DAYS_FULL[schedule.dayOfWeek].toLocaleLowerCase("pt-BR")} {schedule.startsAt.slice(0, 5)} às {schedule.endsAt.slice(0, 5)}</span>
                      <span className={pl.outsideReason}>{outsideLabel(schedule, reason)}</span>
                    </button>
                    {reason === "ends_before" && schedule.status === "active" ? (
                      <LiteActionButton size="sm" tone="secondary" busyLabel="Estendendo…" doneLabel="Estendido"
                        onAction={async () => { const ok = await extendSchedule(schedule.id); return ok ? { ok: true } : { ok: false, reason: "Não foi possível estender o plantão." }; }}>
                        Estender até o fim do mês
                      </LiteActionButton>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </section>

        {drawers}
        {snapshot.branches.length ? (
          <UnitPhotoDefaultsSheet open={unitPhotoOpen} onOpenChange={setUnitPhotoOpen} branches={snapshot.branches} defaults={snapshot.unitPhotoDefaults ?? {}} />
        ) : null}
      </>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4">
      <section className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-foreground">Plantões</h2>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
            Cada plantão tem um tipo (a cor) e vale no dia escolhido. ↻ marca os que repetem toda semana.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {monthlySchedulingEnabled ? (
            <Button variant="outline" onClick={() => setPlanner(true)}>
              <CalendarCheck className="size-4" />
              Escala de {monthLabel(month).replace(/ de \d{4}$/, "")}
            </Button>
          ) : null}
          {canPlanMonthlySchedule ? (
            <Button variant="outline" onClick={() => setTypesOpen(true)}>
              Tipos de plantão
            </Button>
          ) : null}
          <UnitPhotoDefaultsButton branches={snapshot.branches} defaults={snapshot.unitPhotoDefaults ?? {}} />
          <Button onClick={() => openCreate()}>
            <Plus />
            Novo plantão
          </Button>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-2 sm:gap-3">
        {/* Ícone no quadrado de cor, como os cartões do Resumo (14/11/2026). */}
        <StatCard icon={CalendarCheck} iconClassName="rounded-[10px] bg-[var(--chat-action-soft,rgb(0_43_115/0.1))] text-[var(--chat-action,var(--primary))]" label={`Dias com plantão em ${monthLabel(month).replace(/ de \d{4}$/, "").toLocaleLowerCase("pt-BR")}`} value={monthDays.total} sublabel={`${monthDays.upcoming} por acontecer · ${monthDays.finished} ${monthDays.finished === 1 ? "encerrado" : "encerrados"}`} />
        <StatCard
          icon={CalendarCheck}
          iconClassName={gapCount ? "rounded-[10px] bg-[oklch(72%_0.15_85/0.16)] text-[oklch(55%_0.13_65)]" : "rounded-[10px] bg-[color-mix(in_oklch,var(--success)_12%,transparent)] text-[var(--success)]"}
          label="Dias sem cobertura"
          value={gapCount}
          sublabel="abaixo do mínimo na escala semanal"
          valueClassName={gapCount ? "text-warning" : undefined}
        />
      </section>

      {isPreviewPromise(queueOrders) ? (
        <Suspense fallback={<DutyQueueOrderBoardLoading />}>
          <StreamedDutyQueueOrderBoard previews={queueOrders} canReorder={canPlanMonthlySchedule} />
        </Suspense>
      ) : (
        <DutyQueueOrderBoard previews={queueOrders} canReorder={canPlanMonthlySchedule} />
      )}

      <Card variant="overview">
        <CardHeader className="gap-0 border-b border-border/50 p-4">
          <div className="flex items-center justify-between gap-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarCheck className="size-4" />
              {monthLabel(month)}
            </CardTitle>
            <div className="flex items-center gap-1">
              <Button type="button" size="icon-sm" variant="ghost" aria-label="Mês anterior" disabled={month <= firstMonth} onClick={() => chooseMonth(shiftMonth(month, -1))}>
                <ChevronDownIcon className="size-4 rotate-90" />
              </Button>
              <Button type="button" size="icon-sm" variant="ghost" aria-label="Próximo mês" disabled={month >= lastMonth} onClick={() => chooseMonth(shiftMonth(month, 1))}>
                <ChevronDownIcon className="size-4 -rotate-90" />
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 p-4">
          {legendTypes.length > 1 ? (
            <div role="group" aria-label="Filtrar por tipo de plantão" className="flex flex-wrap items-center gap-1.5">
              <span className="mr-0.5 text-xs text-muted-foreground">Tipo</span>
              {legendTypes.map((type) => {
                const active = typeFilter.includes(type.key);
                return (
                  <button
                    key={type.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setTypeFilter((current) => (active ? current.filter((key) => key !== type.key) : [...current, type.key]))}
                    className={cn(directorLite ? "border transition-colors" : "rounded-full border px-2.5 py-1 transition-colors", active ? "border-foreground/40 bg-muted" : "border-border bg-card hover:border-foreground/30", directorLite && directorLiteStyles.filterControl)}
                  >
                    <DutyTypeTag name={type.name} hue={type.hue} />
                  </button>
                );
              })}
              {typeFilter.length ? <button type="button" className={cn("text-xs text-muted-foreground underline-offset-2 hover:underline", directorLite && directorLiteStyles.clearControl)} onClick={() => setTypeFilter([])}>Limpar</button> : null}
            </div>
          ) : null}
          {monthSchedules.length ? (
            <DutyMonthCalendar
              month={month}
              schedules={monthSchedules}
              progressById={progressById}
              publishedScheduleIds={publishedScheduleIds}
              draftScheduleIds={draftScheduleIds}
              gapScheduleIds={gapScheduleIds}
              repeatingScheduleIds={repeatingScheduleIds}
              canCreate
              onOpen={setSelectedSchedule}
              onCreateOnDate={(date) => openCreate(date)}
            />
          ) : (
            <div className="flex flex-col items-center gap-3 rounded-[var(--radius-card)] border border-dashed border-border p-8 text-center">
              <p className="text-sm font-medium">Nenhum plantão acontece em {monthLabel(month)}</p>
              <Button variant="outline" onClick={() => openCreate()}>
                <Plus />
                Novo plantão
              </Button>
            </div>
          )}
          <label className="flex items-center gap-2 justify-self-end text-xs text-muted-foreground">
            <Checkbox checked={showArchived} onCheckedChange={(checked) => setShowArchived(checked === true)} />
            Mostrar arquivados
          </label>
          {outsideSchedules.length ? (
            <details className="rounded-[var(--radius-card)] border border-border bg-card px-3 py-2 text-xs">
              <summary className="cursor-pointer font-medium">
                {outsideSchedules.length} {outsideSchedules.length === 1 ? "plantão não acontece" : "plantões não acontecem"} em {monthLabel(month)}
              </summary>
              <ul className="mt-2 grid gap-1.5">
                {outsideSchedules.map((schedule) => {
                  const coverage = coverageById.get(schedule.id);
                  const reason = coverage && !coverage.covered ? coverage.reason : "no_weekday";
                  return (
                    <li key={schedule.id} className="flex items-center justify-between gap-2">
                      <button type="button" className={cn("min-w-0 text-left hover:underline", directorLite && directorLiteStyles.scheduleTrigger)} onClick={() => setSelectedSchedule(schedule)}>
                        <span className="block truncate text-foreground">{schedule.name} · {DAYS[schedule.dayOfWeek]} {schedule.startsAt.slice(0, 5)}–{schedule.endsAt.slice(0, 5)}</span>
                        <span className="block text-muted-foreground">{outsideLabel(schedule, reason)}</span>
                      </button>
                      {reason === "ends_before" && schedule.status === "active" ? (
                        <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={() => { void extendSchedule(schedule.id); }}>
                          Estender até o fim do mês
                        </Button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </details>
          ) : null}
        </CardContent>
      </Card>

      {drawers}
    </div>
  );
}
