"use client";

import { useState } from "react";
import { Download } from "@/components/icons";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";

/**
 * Exportar os leads do corretor em CSV. O hook serve ao botão com a caixinha (modo normal) e ao menu ⋯ do perfil Lite
 * (Equipe vivo, 29/11/2026: no celular a caixinha e o botão apertavam a linha; virou duas opções do menu).
 */
export function useBrokerLeadsExport(brokerId: string) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function exportLeads(includeClosed: boolean) {
    setBusy(true);
    setMessage("");
    try {
      const query = new URLSearchParams({ includeClosed: String(includeClosed) });
      const response = await fetch(`/api/team/brokers/${encodeURIComponent(brokerId)}/leads/export?${query}`, {
        method: "GET",
        cache: "no-store",
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(payload?.error || "Não foi possível exportar os leads.");
      }

      const blob = await response.blob();
      const filename = response.headers.get("X-Export-Filename") || "leads-corretor.csv";
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
      const total = Number(response.headers.get("X-Export-Rows") ?? 0);
      setMessage(total === 0 ? "Arquivo baixado sem leads neste escopo." : `${total} lead${total === 1 ? "" : "s"} exportado${total === 1 ? "" : "s"}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível exportar os leads.");
    } finally {
      setBusy(false);
    }
  }

  return { busy, message, exportLeads };
}

export function BrokerLeadsExportButton({ brokerId, compact = false }: { brokerId: string; compact?: boolean }) {
  const [includeClosed, setIncludeClosed] = useState(true);
  const { busy, message, exportLeads } = useBrokerLeadsExport(brokerId);

  return (
    <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:flex-col max-sm:items-stretch">
      <label className="flex min-h-9 items-center gap-2 text-xs text-muted-foreground">
        <Checkbox checked={includeClosed} disabled={busy} onCheckedChange={(checked) => setIncludeClosed(checked === true)} />
        Incluir convertidos e perdidos
      </label>
      <Button className="max-sm:w-full" size={compact ? "sm" : "default"} variant="outline" disabled={busy} onClick={() => void exportLeads(includeClosed)}>
        <Download className="size-4" aria-hidden="true" />
        {busy ? "Gerando…" : "Exportar leads"}
      </Button>
      {message ? <span className="text-xs text-muted-foreground" role="status" aria-live="polite">{message}</span> : null}
    </div>
  );
}
