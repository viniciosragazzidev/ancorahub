"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download } from "@/components/icons";

import { ArcScopeProvider } from "@/components/arc/arc-scope-context";
import { LiteActionButton, LiteSelect } from "@/components/lite/controls";
import { formatLiteDate } from "@/components/lite/format/date";
import { ComercialPage } from "@/features/comercial-lite/comercial-kit";
import s from "./closing-report.module.css";

export type NegotiationsTab = "closing" | "negotiations" | "statistics";

const TABS: Array<{ id: NegotiationsTab; label: string; aba: string | null }> = [
  { id: "closing", label: "Fechamento e convertidos", aba: null },
  { id: "negotiations", label: "Em andamento", aba: "andamento" },
  { id: "statistics", label: "Estatísticas", aba: "estatisticas" },
];

export function negotiationsTabHref(tab: NegotiationsTab, branchId: string | null) {
  const params = new URLSearchParams();
  const aba = TABS.find((item) => item.id === tab)?.aba;
  if (aba) params.set("aba", aba);
  if (branchId) params.set("unidade", branchId);
  return params.size ? `/negociacoes?${params.toString()}` : "/negociacoes";
}

/** Baixa o PDF pelo endereço da tela; sucesso só depois do arquivo chegar. */
async function downloadPdf(href: string) {
  const response = await fetch(href, { cache: "no-store" });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    return { ok: false as const, message: body?.error ?? "Não foi possível gerar o PDF agora." };
  }
  const blob = await response.blob();
  const name = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "")?.[1] ?? "fechamento-e-convertidos.pdf";
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return { ok: true as const };
}

/**
 * Moldura de Negociações (02/12/2026, artifact "Negociações redesenhada"): título, hora da leitura, unidade e o
 * Baixar PDF (só na aba de fechamento) em cima; as três abas logo abaixo.
 */
export function NegotiationsFrame({
  activeTab,
  generatedAt,
  role,
  branches,
  branchId,
  pdfHref,
  children,
}: {
  activeTab: NegotiationsTab;
  generatedAt: Date;
  role: "director" | "manager" | "supervisor";
  branches: Array<{ id: string; name: string }>;
  branchId: string | null;
  pdfHref?: string | null;
  children: ReactNode;
}) {
  const router = useRouter();
  const branchOptions = [{ value: "all", label: "Todas as unidades" }, ...branches.map((branch) => ({ value: branch.id, label: branch.name }))];

  function setBranch(value: string) {
    const params = new URLSearchParams(window.location.search);
    if (value === "all") params.delete("unidade");
    else params.set("unidade", value);
    router.push(params.size ? `/negociacoes?${params.toString()}` : "/negociacoes", { scroll: false });
  }

  const actions = (role === "director" && branches.length > 1) || pdfHref ? (
    <div className={s.headActions}>
      {role === "director" && branches.length > 1 ? (
        <div className={s.select}><LiteSelect label="Unidade" hideLabel value={branchId ?? "all"} options={branchOptions} onChange={setBranch} /></div>
      ) : null}
      {pdfHref ? (
        <LiteActionButton
          busyLabel="Gerando PDF"
          doneLabel="PDF baixado"
          keeps="A tela continua com os mesmos filtros."
          buttonClassName={s.pdfButton}
          icon={<Download size={16} aria-hidden="true" />}
          onAction={() => downloadPdf(pdfHref)}
        >
          Baixar PDF
        </LiteActionButton>
      ) : null}
    </div>
  ) : null;

  return (
    <ArcScopeProvider enabled>
      <ComercialPage title="Negociações" summary={`Atualizado às ${formatLiteDate(generatedAt, { hour: "2-digit", minute: "2-digit" })}`} actions={actions}>
        <nav className={s.tabs} aria-label="Visões de negociações">
          {TABS.map((tab) => (
            <Link key={tab.id} href={negotiationsTabHref(tab.id, branchId)} className={s.tab} aria-current={activeTab === tab.id ? "page" : undefined}>{tab.label}</Link>
          ))}
        </nav>
        {children}
      </ComercialPage>
    </ArcScopeProvider>
  );
}
