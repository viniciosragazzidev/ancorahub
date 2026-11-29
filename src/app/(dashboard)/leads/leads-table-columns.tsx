"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Layers } from "lucide-react";
import { Calendar, Flag, MoreHorizontal, Phone, ShieldCheck, Sparkles, User, UserRound, Users } from "@/components/icons/lucide-marker";

import { BrokerProfileLink } from "@/components/broker-profile-link";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DataTableColumnHeader } from "@/components/data-table/data-table-column-header";
import { QueueColorTag } from "@/features/lead-distribution/queue-color-tag";
import type { LeadRow } from "./leads-table-config";
import { LeadNameHoverCard } from "@/features/leads/components/lead-hover-card";
import { LeadTagChips } from "@/features/lead-tags/components/lead-tag-chip";
import { LEAD_QUALIFICATION_LABELS, type LeadQualificationStatus } from "@/features/leads/qualification-status";

import { UserAvatar } from "@/components/ui/user-avatar";
import { PersonInitials } from "@/components/ui/person-chip";
import { WhatsappLogo } from "@/components/huge-icons";
import Link from "next/link";
import { buildWhatsAppWebUrl } from "@/lib/whatsapp-url";
import { openWhatsApp } from "@/lib/whatsapp-open";

const STATUS_CONFIG: Record<
  string,
  { label: string; dotColor: string; className: string }
> = {
  new: {
    label: "Novo Lead",
    dotColor: "bg-sky-500",
    className: "bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30",
  },
  novo: {
    label: "Novo Lead",
    dotColor: "bg-sky-500",
    className: "bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30",
  },
  distributed: {
    label: "Distribuído",
    dotColor: "bg-blue-500",
    className: "bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/30",
  },
  distribuido: {
    label: "Distribuído",
    dotColor: "bg-blue-500",
    className: "bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/30",
  },
  in_contact: {
    label: "Em Atendimento",
    dotColor: "bg-amber-500",
    className: "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30",
  },
  contacted: {
    label: "Entrei em Contato",
    dotColor: "bg-amber-500",
    className: "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30",
  },
  in_service: {
    label: "Em Atendimento",
    dotColor: "bg-amber-500",
    className: "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30",
  },
  em_atendimento: {
    label: "Em Atendimento",
    dotColor: "bg-amber-500",
    className: "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30",
  },
  quote_sent: {
    label: "Cotação Enviada",
    dotColor: "bg-purple-500",
    className: "bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/30",
  },
  cotacao_enviada: {
    label: "Cotação Enviada",
    dotColor: "bg-purple-500",
    className: "bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/30",
  },
  negotiation: {
    label: "Em Negociação",
    dotColor: "bg-orange-500",
    className: "bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-500/30",
  },
  negociacao: {
    label: "Em Negociação",
    dotColor: "bg-orange-500",
    className: "bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-500/30",
  },
  documentation_pending: {
    label: "Pend. Documentos",
    dotColor: "bg-pink-500",
    className: "bg-pink-500/10 text-pink-700 dark:text-pink-300 border-pink-500/30",
  },
  pendente_documentacao: {
    label: "Pend. Documentos",
    dotColor: "bg-pink-500",
    className: "bg-pink-500/10 text-pink-700 dark:text-pink-300 border-pink-500/30",
  },
  under_analysis: {
    label: "Em Análise",
    dotColor: "bg-cyan-500",
    className: "bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 border-cyan-500/30",
  },
  awaiting_reply: {
    label: "Aguardando Retorno",
    dotColor: "bg-muted-foreground",
    className: "bg-muted text-muted-foreground border-border",
  },
  em_analise: {
    label: "Em Análise",
    dotColor: "bg-cyan-500",
    className: "bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 border-cyan-500/30",
  },
  qualified: {
    label: "Qualificado",
    dotColor: "bg-emerald-500",
    className: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  },
  qualificado: {
    label: "Qualificado",
    dotColor: "bg-emerald-500",
    className: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  },
  converted: {
    label: "Venda Realizada",
    dotColor: "bg-emerald-500",
    className: "bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 font-bold border-emerald-500/40",
  },
  venda_realizada: {
    label: "Venda Realizada",
    dotColor: "bg-emerald-500",
    className: "bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 font-bold border-emerald-500/40",
  },
  ganho: {
    label: "Venda Realizada",
    dotColor: "bg-emerald-500",
    className: "bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 font-bold border-emerald-500/40",
  },
  lost: {
    label: "Perdido",
    dotColor: "bg-red-500",
    className: "bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/20",
  },
  perdido: {
    label: "Perdido",
    dotColor: "bg-red-500",
    className: "bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/20",
  },
};

const QUALIFICATION_CONFIG: Record<string, { label: string; className: string }> = {
  alta: {
    label: "Alta Aptidão",
    className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40 font-bold",
  },
  high: {
    label: "Alta Aptidão",
    className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40 font-bold",
  },
  hot: {
    label: "Alta Aptidão",
    className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40 font-bold",
  },
  quente: {
    label: "Alta Aptidão",
    className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40 font-bold",
  },
  media: {
    label: "Média Aptidão",
    className: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40 font-semibold",
  },
  medium: {
    label: "Média Aptidão",
    className: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40 font-semibold",
  },
  warm: {
    label: "Média Aptidão",
    className: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40 font-semibold",
  },
  morno: {
    label: "Média Aptidão",
    className: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40 font-semibold",
  },
  baixa: {
    label: "Baixa Aptidão",
    className: "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30 font-medium",
  },
  low: {
    label: "Baixa Aptidão",
    className: "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30 font-medium",
  },
  cold: {
    label: "Baixa Aptidão",
    className: "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30 font-medium",
  },
  frio: {
    label: "Baixa Aptidão",
    className: "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30 font-medium",
  },
  unqualified: {
    label: "Desqualificado",
    className: "bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/20 font-medium",
  },
  desqualificado: {
    label: "Desqualificado",
    className: "bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/20 font-medium",
  },
};

export const getLeadsColumns = (
  onOpenDrawer: (lead: LeadRow) => void,
  options: { hideOrigin?: boolean } = {},
): ColumnDef<LeadRow>[] => {
  const columns: ColumnDef<LeadRow>[] = [
  {
    id: "select",
    header: ({ table }) => (
      <Checkbox
        checked={table.getIsAllPageRowsSelected()}
        onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
        aria-label="Selecionar tudo"
        className="translate-y-[2px]"
      />
    ),
    cell: ({ row }) => (
      <Checkbox
        checked={row.getIsSelected()}
        onCheckedChange={(value) => row.toggleSelected(!!value)}
        aria-label="Selecionar linha"
        className="translate-y-[2px]"
      />
    ),
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: "name",
    id: "name",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Lead / Contato" icon={<User />} />,
    cell: ({ row }) => {
      const lead = row.original;
      const phoneDigits = lead.phone ? lead.phone.replace(/\D/g, "") : "";
      return (
        <div className="flex items-center gap-3 py-0.5">
          <UserAvatar
            seed={lead.email || lead.name}
            name={lead.name}
            className="size-8 rounded-[var(--radius-card)] shrink-0 border border-border/60 text-[11px] font-semibold"
          />
          <div className="min-w-0 flex flex-col gap-0.5">
            <div className="flex min-w-0 items-center gap-1.5">
              <LeadNameHoverCard
                lead={{
                  id: lead.id,
                  name: lead.name,
                  status: lead.status,
                  phone: lead.phone,
                  product: lead.planType,
                  monthlyValue: lead.monthlyValue,
                  lives: lead.livesCount,
                  lastActivityAt: lead.lastActivityAt,
                  brokerName: lead.assignedBrokerName,
                  context: [lead.queueName, lead.branchName].filter(Boolean).join(" · ") || null,
                }}
                onOpen={() => onOpenDrawer(lead)}
              >
                <Button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenDrawer(lead);
                  }}
                  className="h-auto min-w-0 justify-start truncate p-0 text-left text-xs font-semibold text-foreground"
                  variant="link"
                >
                  {lead.name}
                </Button>
              </LeadNameHoverCard>
              {lead.whatsappEntry ? (
                <span
                  title={lead.whatsappEntry.label ? `Entrou pelo WhatsApp · ${lead.whatsappEntry.label}` : "Entrou pelo WhatsApp"}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border px-1.5 py-px text-[10px] font-medium text-muted-foreground"
                >
                  <WhatsappLogo className="size-2.5" weight="fill" />
                  WhatsApp
                </span>
              ) : null}
            </div>
            <LeadTagChips tags={lead.tags} />
            <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <span className="font-mono tabular-nums">{lead.phone}</span>
              {phoneDigits && (
                <a
                  href={`https://wa.me/55${phoneDigits}`}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  title="Conversar no WhatsApp"
                  className="text-emerald-500 hover:text-emerald-400 transition-colors"
                >
                  <WhatsappLogo className="size-3" weight="fill" />
                </a>
              )}
            </div>
          </div>
        </div>
      );
    },
    meta: {
      label: "Nome do Lead",
      placeholder: "Buscar por nome...",
      variant: "text",
      icon: User,
    },
    enableColumnFilter: true,
    enableSorting: true,
  },
  {
    accessorKey: "status",
    id: "status",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Etapa Comercial" icon={<Flag />} />,
    cell: ({ row }) => {
      const statusKey = (row.getValue("status") as string || "").toLowerCase();
      const config = STATUS_CONFIG[statusKey] ?? {
        label: row.getValue("status") as string,
        dotColor: "bg-muted-foreground",
        className: "bg-muted/50 text-muted-foreground border-border/50",
      };
      return (
        <Badge
          variant="outline"
          className={`gap-1.5 px-2.5 py-0.5 text-[11px] rounded-full inline-flex items-center font-medium transition-all ${config.className}`}
        >
          <span className={`size-1.5 rounded-full shrink-0 ${config.dotColor}`} />
          {config.label}
        </Badge>
      );
    },
    meta: {
      label: "Etapa Comercial",
      variant: "select",
      options: [
        { label: "Novo Lead", value: "new" },
        { label: "Distribuído", value: "distributed" },
        { label: "Em Atendimento", value: "in_service" },
        { label: "Cotação Enviada", value: "quote_sent" },
        { label: "Em Negociação", value: "negotiation" },
        { label: "Pend. Documentos", value: "documentation_pending" },
        { label: "Em Análise", value: "under_analysis" },
        { label: "Aguardando Retorno", value: "awaiting_reply" },
        { label: "Qualificado", value: "qualified" },
        { label: "Venda Realizada", value: "converted" },
        { label: "Perdido", value: "lost" },
      ],
    },
    enableColumnFilter: true,
    enableSorting: true,
  },
  {
    accessorKey: "queueName",
    id: "queueName",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Fila" icon={<Layers />} />,
    cell: ({ row }) => (
      <QueueColorTag name={row.original.queueName} hue={row.original.queueColorHue} />
    ),
    meta: {
      label: "Fila",
      variant: "text",
    },
    enableSorting: false,
  },
  {
    accessorKey: "qualificationStatus",
    id: "qualificationStatus",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Qualificação IA" icon={<Sparkles />} />,
    cell: ({ row }) => {
      const qual = row.getValue("qualificationStatus") as string | null;
      if (!qual) return <span className="text-muted-foreground text-[11px] font-mono">—</span>;

      const config = QUALIFICATION_CONFIG[qual.toLowerCase()] ?? {
        label: LEAD_QUALIFICATION_LABELS[qual as LeadQualificationStatus] ?? qual,
        className: "bg-muted/50 text-muted-foreground border-border/50",
      };

      return (
        <Badge
          variant="outline"
          className={`gap-1 px-2 py-0.5 text-[11px] rounded-full inline-flex items-center transition-all ${config.className}`}
        >
          <Sparkles className="h-3 w-3 shrink-0" />
          {config.label}
        </Badge>
      );
    },
    meta: {
      label: "Qualificação IA",
      variant: "select",
      options: [
        { label: "Alta Aptidão", value: "alta" },
        { label: "Média Aptidão", value: "media" },
        { label: "Baixa Aptidão", value: "baixa" },
        { label: "Desqualificado", value: "desqualificado" },
      ],
    },
    enableColumnFilter: true,
  },
  {
    accessorKey: "planType",
    id: "planType",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Plano / Produto" icon={<ShieldCheck />} />,
    cell: ({ row }) => {
      const plan = row.getValue("planType") as string;
      return (
        <span className="inline-flex text-[11px] font-medium text-foreground bg-muted/40 px-2 py-0.5 rounded-[var(--radius-card)] border border-border/40">
          {plan || "Não informado"}
        </span>
      );
    },
    meta: {
      label: "Plano / Produto",
      variant: "select",
      options: [
        { label: "Individual", value: "Individual" },
        { label: "Familiar", value: "Familiar" },
        { label: "Empresarial (PME)", value: "Empresarial" },
      ],
    },
    enableColumnFilter: true,
    enableSorting: true,
  },
  {
    accessorKey: "lives",
    id: "lives",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Vidas" icon={<Users />} />,
    cell: ({ row }) => {
      const lives = row.getValue("lives") as number;
      return (
        <span className="inline-flex items-center gap-1 font-semibold text-xs tabular-nums text-foreground">
          <Users className="size-3 text-muted-foreground shrink-0" />
          {lives} {lives === 1 ? "vida" : "vidas"}
        </span>
      );
    },
    meta: {
      label: "Quantidade de Vidas",
      variant: "number",
      icon: Users,
    },
    enableColumnFilter: true,
    enableSorting: true,
  },
  {
    accessorKey: "assignedBrokerName",
    id: "assignedBrokerName",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Corretor Responsável" icon={<UserRound />} />,
    cell: ({ row }) => {
      const broker = row.original.assignedBrokerName;
      const isPlantaoAtivo = row.original.isPlantaoAtivo;
      const returnedUnaccepted = row.original.returnedUnaccepted;
      const isManagementInvestigation = row.original.isManagementInvestigation;
      return (
        <span className="flex flex-col items-start gap-1">
          <span className={`text-xs font-medium flex items-center gap-1.5 ${isPlantaoAtivo ? "text-amber-600 dark:text-amber-400" : "text-foreground"}`}>
            {broker ? <PersonInitials name={broker} /> : <User className={`size-3 shrink-0 ${isPlantaoAtivo ? "text-amber-500" : "text-muted-foreground"}`} />}
            {broker ? <BrokerProfileLink brokerId={row.original.assignedBrokerId} name={broker} /> : <span className="text-muted-foreground/70 italic font-normal">Sem atribuição</span>}
          </span>
          {isPlantaoAtivo ? <Badge variant="warning" size="sm">Plantão ativo</Badge> : null}
          {isManagementInvestigation ? <Badge variant="secondary" size="sm">Investigação da gestão</Badge> : null}
          {row.original.isTeamList ? <Badge variant="secondary" size="sm">Lead de equipe</Badge> : null}
          {returnedUnaccepted && !broker ? (
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-warning" title="Já passou por um corretor que não aceitou/atendeu a tempo; aguardando novo corretor">
              <span className="size-2 shrink-0 animate-pulse rounded-full bg-warning motion-reduce:animate-none" aria-hidden="true" />
              Devolvido — não aceito
            </span>
          ) : null}
        </span>
      );
    },
    meta: {
      label: "Corretor Responsável",
      variant: "text",
      icon: User,
    },
  },
  {
    accessorKey: "createdAt",
    id: "createdAt",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Recebido em" icon={<Calendar />} />,
    cell: ({ row }) => {
      const date = row.getValue("createdAt") as Date;
      if (!date) return <span className="text-muted-foreground font-mono text-[11px]">—</span>;
      return (
        <span className="text-muted-foreground font-mono text-[11px] tabular-nums">
          {format(new Date(date), "dd/MM/yyyy HH:mm", { locale: ptBR })}
        </span>
      );
    },
    meta: {
      label: "Data de Criação",
      variant: "date",
      icon: Calendar,
    },
    enableSorting: true,
  },
  {
    id: "actions",
    cell: ({ row }) => {
      const lead = row.original;
      const phoneDigits = lead.phone ? lead.phone.replace(/\D/g, "") : "";
      return (
        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          {phoneDigits && (
            <a
              href={`https://wa.me/55${phoneDigits}`}
              target="_blank"
              rel="noreferrer"
              title="Abrir WhatsApp"
              className="inline-flex size-7 items-center justify-center rounded-[var(--radius-card)] border border-border/60 bg-card hover:bg-emerald-500/10 hover:border-emerald-500/40 text-muted-foreground hover:text-emerald-500 transition-colors"
            >
              <WhatsappLogo className="size-3.5 text-emerald-500" weight="fill" />
            </a>
          )}
          <Button
            variant="outline"
            size="xs"
            onClick={() => onOpenDrawer(lead)}
            className="h-10 px-2 text-xs font-medium"
          >
            Ver Detalhes
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" className="h-10 w-7 p-0 hover:bg-muted/60">
                  <span className="sr-only">Mais opções</span>
                  <MoreHorizontal className="h-3.5 w-3.5" />
                </Button>
              }
            />
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuLabel className="truncate" title={lead.name}>{lead.name}</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => onOpenDrawer(lead)} className="text-xs font-medium">
                Abrir Drawer de Gestão
              </DropdownMenuItem>
              <DropdownMenuItem render={<Link href={`/leads/${lead.id}`} />} className="text-xs font-medium">
                Abrir Página Completa
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {phoneDigits && (
                <DropdownMenuItem
                  onClick={() => {
                    openWhatsApp(buildWhatsAppWebUrl(phoneDigits));
                  }}
                  className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold"
                >
                  Abrir no WhatsApp
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      );
    },
    enableSorting: false,
    enableHiding: false,
  },
  ];
  // Brokers do not see when the lead reached the brokerage.
  return options.hideOrigin ? columns.filter((column) => column.id !== "createdAt") : columns;
};
