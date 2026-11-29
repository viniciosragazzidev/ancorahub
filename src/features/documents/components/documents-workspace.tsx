"use client";

import { useActionState, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Calendar, FileText, Flag, Tag, User, UserRound } from "@/components/icons/lucide-marker";
import { isOutdatedDeploymentError } from "@/shared/http/outdated-deployment";
import { useRouter } from "next/navigation";
import { toast } from "@/components/ui/sonner";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Plus,
  Trash,
  CheckCircle,
  XCircle,
  Eye,
} from "@/components/huge-icons";
import { SelectionToolbar } from "@/components/ui/selection-toolbar";
import { useMultiSelect } from "@/hooks/use-multi-select";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { AppSelect } from "@/components/ui/select";
import { DataTable, DataTableColumnHeader } from "@/components/ui/data-table";
import { PersonInitials } from "@/components/ui/person-chip";
import { OwnershipContext } from "@/components/ownership-context";
import { VoxelIllustration } from "@/components/illustrations/voxel-illustration";
import { ContextualIllustration } from "@/components/illustrations/contextual-illustration";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  createRequirementAction,
  deleteRequirementAction,
  reviewDocumentAction,
  bulkReviewDocumentsAction,
} from "@/features/documents/actions";

type Carrier = { id: string; name: string };
type Plan = { id: string; name: string; carrierName: string };
type Requirement = {
  id: string;
  name: string;
  description: string | null;
  required: boolean;
  appliesPerBeneficiary: boolean;
  carrierId: string | null;
  carrierName: string | null;
  planId: string | null;
  planName: string | null;
};
type PendingDoc = {
  id: string;
  filename: string;
  fileUrl: string;
  status: string;
  createdAt: Date;
  leadId: string;
  leadNome: string;
  corretorNome: string | null;
  branchName: string | null;
  requirementName: string | null;
};

function isVersionSkewError(error: unknown) {
  return isOutdatedDeploymentError(error);
}

function reloadAfterDeploymentUpdate() {
  toast.info("O sistema foi atualizado. Recarregando esta tela…");
  window.setTimeout(() => window.location.reload(), 250);
}

import type { TenantRole } from "@/shared/db/schema";

export function DocumentsWorkspace({
  role,
  carriers,
  plans,
  initialRequirements,
  initialPendingDocs,
}: {
  role: TenantRole;
  carriers: Carrier[];
  plans: Plan[];
  initialRequirements: Requirement[];
  initialPendingDocs: PendingDoc[];
}) {
  const [activeTab, setActiveTab] = useState<"queue" | "config">(
    role === "director" ? "queue" : "queue"
  );
  const [statusFilter, setStatusFilter] = useState<"pending" | "approved" | "rejected" | "all">("pending");
  const router = useRouter();
  const [requirements, setRequirements] = useState(initialRequirements);
  const [pendingDocs, setPendingDocs] = useState(initialPendingDocs);

  const filteredDocs = useMemo(() => {
    if (statusFilter === "all") return pendingDocs;
    return pendingDocs.filter((d) => d.status === statusFilter);
  }, [pendingDocs, statusFilter]);

  const pendingIds = useMemo(() => filteredDocs.map((d) => d.id), [filteredDocs]);
  const multiSelect = useMultiSelect(pendingIds);
  const [reqState, reqFormAction, reqPending] = useActionState(createRequirementAction, {});
  const [reviewPending, startTransition] = useTransition();
  const reqFormRef = useRef<HTMLFormElement>(null);
  const [reqKey, setReqKey] = useState(0);

  useEffect(() => {
    if (reqState.success) {
      toast.success("Requisito criado com sucesso!");
      reqFormRef.current?.reset();
      setReqKey((k) => k + 1);
      router.refresh();
    }
    if (reqState.error) {
      toast.error(reqState.error);
    }
  }, [reqState, router]);

  useEffect(() => {
    setRequirements(initialRequirements);
  }, [initialRequirements]);

  useEffect(() => {
    setPendingDocs(initialPendingDocs);
  }, [initialPendingDocs]);

  const handleDeleteReq = (id: string) => {
    if (!confirm("Tem certeza que deseja excluir este requisito?")) return;
    startTransition(async () => {
      const res = await deleteRequirementAction(id);
      if (res.error) toast.error(res.error);
      else {
        toast.success("Requisito removido.");
        setRequirements((current) => current.filter((r) => r.id !== id));
      }
    });
  };

  const handleReviewDoc = (docId: string, leadId: string, status: "approved" | "rejected") => {
    startTransition(async () => {
      try {
        const res = await reviewDocumentAction({ documentId: docId, leadId, status });
        if (res.error) toast.error(res.error);
        else {
          toast.success(status === "approved" ? "Documento aprovado." : "Documento rejeitado.");
          setPendingDocs((current) =>
            current.map((d) => (d.id === docId ? { ...d, status } : d))
          );
        }
      } catch (error) {
        if (isVersionSkewError(error)) reloadAfterDeploymentUpdate();
        else toast.error("Não foi possível atualizar o documento. Tente novamente.");
      }
    });
  };

  const handleBulkReview = (status: "approved" | "rejected") => {
    const ids = multiSelect.selectedIds;
    if (ids.length === 0) return;
    startTransition(async () => {
      try {
        const res = await bulkReviewDocumentsAction(ids, status);
        if (res.error) toast.error(res.error);
        else {
          const updatedIds = res.updatedDocumentIds ?? ids;
          toast.success(res.message ?? `Processamento em lote concluído (${updatedIds.length} itens).`);
          setPendingDocs((current) =>
            current.map((d) => (updatedIds.includes(d.id) ? { ...d, status } : d))
          );
          multiSelect.clear();
          if (updatedIds.length !== ids.length) router.refresh();
        }
      } catch (error) {
        if (isVersionSkewError(error)) reloadAfterDeploymentUpdate();
        else toast.error("Não foi possível atualizar os documentos. Tente novamente.");
      }
    });
  };

  const columns: ColumnDef<PendingDoc>[] = [
    ...(role !== "broker"
      ? [
          {
            id: "select",
            header: () => (
              <Checkbox
                aria-label="Selecionar todos"
                checked={multiSelect.isAllSelected}
                onCheckedChange={multiSelect.selectAll}
                onClick={(event) => event.stopPropagation()}
              />
            ),
            cell: ({ row }) => (
              <Checkbox
                aria-label={`Selecionar ${row.original.leadNome}`}
                checked={multiSelect.isSelected(row.original.id)}
                onCheckedChange={() => multiSelect.toggle(row.original.id)}
                onClick={(event) => event.stopPropagation()}
              />
            ),
            enableSorting: false,
            enableHiding: false,
          } satisfies ColumnDef<PendingDoc>,
        ]
      : []),
    {
      accessorKey: "leadNome",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Lead" icon={<User />} />,
      cell: ({ row }) => (
        <a
          href={`/leads/${row.original.leadId}`}
          className="text-xs font-semibold text-foreground hover:text-primary hover:underline leading-snug"
        >
          {row.original.leadNome}
        </a>
      ),
    },
    {
      accessorKey: "filename",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Documento" icon={<FileText />} />,
      cell: ({ row }) => (
        <a
          href={row.original.fileUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs text-foreground hover:text-primary hover:underline"
        >
          {row.original.filename} <Eye className="size-3" />
        </a>
      ),
    },
    {
      accessorKey: "requirementName",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Tipo Requisitado" icon={<Tag />} />,
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground">{row.original.requirementName ?? "Avulso"}</span>
      ),
    },
    {
      accessorKey: "status",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Status" icon={<Flag />} />,
      cell: ({ row }) => {
        const s = row.original.status;
        if (s === "approved") {
          return (
            <Badge variant="outline" className="border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-semibold text-[11px]">
                                Aprovado
            </Badge>
          );
        }
        if (s === "rejected") {
          return (
            <Badge variant="destructive" className="font-semibold text-[11px]">
                                Rejeitado
            </Badge>
          );
        }
        return (
          <Badge variant="secondary" className="font-medium text-[11px]">
            Pendente
          </Badge>
        );
      },
    },
    {
      id: "ownership",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Responsável / unidade" icon={<UserRound />} />,
      cell: ({ row }) => (
        <span className="flex items-center gap-ds-8">
          {row.original.corretorNome ? <PersonInitials name={row.original.corretorNome} /> : null}
          <OwnershipContext
            brokerName={row.original.corretorNome}
            branchName={row.original.branchName}
            emptyLabel="Não informado"
            className="text-xs"
          />
        </span>
      ),
    },
    {
      accessorKey: "createdAt",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Data de Envio" icon={<Calendar />} />,
      cell: ({ row }) => (
        <span className="font-mono text-xs text-muted-foreground">
          {new Intl.DateTimeFormat("pt-BR", {
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          }).format(new Date(row.original.createdAt))}
        </span>
      ),
    },
    {
      id: "actions",
      cell: ({ row }) => (
        <div className="text-right">
          {role === "broker" ? (
            <span className="text-xs capitalize text-muted-foreground">{row.original.status}</span>
          ) : row.original.status === "pending" ? (
            <div className="flex justify-end gap-1.5">
              <Button
                size="icon-xs"
                variant="outline"
                className="border-emerald-500/20 text-emerald-500 hover:bg-emerald-500/10"
                disabled={reviewPending}
                onClick={() => handleReviewDoc(row.original.id, row.original.leadId, "approved")}
                title="Aprovar"
              >
                <CheckCircle className="size-3.5" />
              </Button>
              <Button
                size="icon-xs"
                variant="destructive"
                disabled={reviewPending}
                onClick={() => handleReviewDoc(row.original.id, row.original.leadId, "rejected")}
                title="Rejeitar"
              >
                <XCircle className="size-3.5" />
              </Button>
            </div>
          ) : (
            <div className="flex justify-end gap-1">
              <Button
                size="xs"
                variant="ghost"
                className="text-[11px] text-muted-foreground hover:text-foreground"
                disabled={reviewPending}
                onClick={() =>
                  handleReviewDoc(
                    row.original.id,
                    row.original.leadId,
                    row.original.status === "approved" ? "rejected" : "approved"
                  )
                }
              >
                Alterar status
              </Button>
            </div>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {role === "director" && (
        <div className="flex gap-2 border-b pb-px">
          <button
            onClick={() => setActiveTab("queue")}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === "queue"
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            Fila de Aprovação
          </button>
          <button
            onClick={() => setActiveTab("config")}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === "config"
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            Configuração de Requisitos
          </button>
        </div>
      )}

      {activeTab === "queue" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 rounded-lg border border-border/60 bg-muted/20 p-1">
              <Button
                type="button"
                size="xs"
                variant={statusFilter === "pending" ? "default" : "ghost"}
                className="text-xs h-7 font-medium"
                onClick={() => setStatusFilter("pending")}
              >
                Pendentes ({pendingDocs.filter((d) => d.status === "pending").length})
              </Button>
              <Button
                type="button"
                size="xs"
                variant={statusFilter === "approved" ? "default" : "ghost"}
                className="text-xs h-7 font-medium"
                onClick={() => setStatusFilter("approved")}
              >
                Aprovados ({pendingDocs.filter((d) => d.status === "approved").length})
              </Button>
              <Button
                type="button"
                size="xs"
                variant={statusFilter === "rejected" ? "default" : "ghost"}
                className="text-xs h-7 font-medium"
                onClick={() => setStatusFilter("rejected")}
              >
                Rejeitados ({pendingDocs.filter((d) => d.status === "rejected").length})
              </Button>
              <Button
                type="button"
                size="xs"
                variant={statusFilter === "all" ? "default" : "ghost"}
                className="text-xs h-7 font-medium"
                onClick={() => setStatusFilter("all")}
              >
                Todos ({pendingDocs.length})
              </Button>
            </div>
          </div>

          {role !== "broker" && (
            <SelectionToolbar
              selectedCount={multiSelect.count}
              totalCount={filteredDocs.length}
              onClear={multiSelect.clear}
            >
              <Button
                size="sm"
                variant="outline"
                className="text-emerald-500 hover:text-emerald-600 border-emerald-500/20"
                disabled={multiSelect.count === 0 || reviewPending}
                onClick={() => handleBulkReview("approved")}
              >
                <CheckCircle className="size-4" />
                Aprovar
              </Button>
              <Button
                size="sm"
                variant="destructive"
                disabled={multiSelect.count === 0 || reviewPending}
                onClick={() => handleBulkReview("rejected")}
              >
                <XCircle className="size-4" />
                Rejeitar
              </Button>
            </SelectionToolbar>
          )}

          <DataTable
            columns={columns}
            data={filteredDocs}
            searchPlaceholder="Buscar por lead, documento ou tipo..."
            showColumnToggle={true}
            showPagination={true}
            pageSize={10}
            emptyState={
              filteredDocs.length === 0 ? (
                <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
                  <ContextualIllustration name="documents" size="lg" fallback={<VoxelIllustration className="size-20" name="document-review" />} />
                  <div className="max-w-sm space-y-1.5">
                    <p className="text-sm font-semibold text-foreground">Tudo em dia!</p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {statusFilter === "pending"
                        ? "Nenhum documento aguardando aprovação."
                        : statusFilter === "approved"
                        ? "Nenhum documento aprovado encontrado."
                        : statusFilter === "rejected"
                        ? "Nenhum documento rejeitado encontrado."
                        : "Nenhum documento encontrado."}
                    </p>
                  </div>
                </div>
              ) : undefined
            }
          />
        </div>
      )}

      {activeTab === "config" && role === "director" && (
        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <Card className="border-border bg-card shadow-none">
            <CardHeader>
              <CardTitle>Checklist de Documentos</CardTitle>
              <CardDescription>
                Requisitos globais de documentos obrigatórios parametrizados por operadora/plano.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {requirements.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-6 border border-dashed rounded-lg">
                  Nenhum requisito de documento configurado.
                </p>
              ) : (
                <div className="overflow-hidden rounded-xl border">
                  <Table>
                    <TableHeader className="bg-muted/40">
                      <TableRow>
                        <TableHead>Documento</TableHead>
                        <TableHead>Operadora</TableHead>
                        <TableHead>Plano</TableHead>
                        <TableHead>Obrigatório</TableHead>
                        <TableHead className="w-10" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {requirements.map((req) => (
                        <TableRow key={req.id}>
                          <TableCell>
                            <span className="font-semibold">{req.name}</span>
                            {req.description && (
                              <span className="block text-[10px] text-muted-foreground">
                                {req.description}
                              </span>
                            )}
                          </TableCell>
                          <TableCell>{req.carrierName ?? "Todas"}</TableCell>
                          <TableCell>{req.planName ?? "Todos"}</TableCell>
                          <TableCell>
                            {req.required ? (
                              <span className="text-xs text-primary font-bold">Sim</span>
                            ) : (
                              <span className="text-xs text-muted-foreground">Não</span>
                            )}
                          </TableCell>
                          <TableCell>
                            <Button
                              size="icon-xs"
                              variant="ghost"
                              className="text-destructive hover:text-destructive"
                              onClick={() => handleDeleteReq(req.id)}
                            >
                              <Trash className="size-3.5" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-border bg-card shadow-none h-fit">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Plus className="size-4 text-primary" /> Novo Requisito
              </CardTitle>
              <CardDescription>Defina as regras de documentos obrigatórios.</CardDescription>
            </CardHeader>
            <CardContent>
              <form key={reqKey} ref={reqFormRef} action={reqFormAction} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="name">Nome do documento</Label>
                  <Input id="name" name="name" placeholder="Ex.: RG / CNH do Titular" required />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="description">Descrição/Instruções</Label>
                  <Input id="description" name="description" placeholder="Instruções para o corretor" />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="carrierId">Operadora vinculada (Opcional)</Label>
                  <AppSelect
                    id="carrierId"
                    name="carrierId"
                    placeholder="Todas as operadoras"
                    options={[
                      { value: "", label: "Todas as operadoras" },
                      ...carriers.map((c) => ({ value: c.id, label: c.name })),
                    ]}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="planId">Plano específico (Opcional)</Label>
                  <AppSelect
                    id="planId"
                    name="planId"
                    placeholder="Todos os planos"
                    options={[
                      { value: "", label: "Todos os planos" },
                      ...plans.map((p) => ({ value: p.id, label: `${p.carrierName} - ${p.name}` })),
                    ]}
                  />
                </div>

                <div className="flex items-center gap-2 pt-2">
                  <Checkbox id="required" name="required" value="true" defaultChecked />
                    <Label htmlFor="required" className="text-xs cursor-pointer select-none">
                    Este documento é obrigatório para fechamento
                  </Label>
                  </div>
                <div className="flex items-center gap-2 pt-2">
                  <Checkbox id="appliesPerBeneficiary" name="appliesPerBeneficiary" value="true" />
                  <Label htmlFor="appliesPerBeneficiary" className="text-xs cursor-pointer select-none">Exigir este documento para cada beneficiário</Label>
                </div>

                <Button className="w-full mt-4" type="submit" disabled={reqPending}>
                  {reqPending ? "Criando..." : "Criar Requisito"}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
