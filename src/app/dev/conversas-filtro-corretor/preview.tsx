"use client";

import { CorretorFiltroBar } from "../../(dashboard)/conversas/_components/corretor-filtro-bar";
import { opcoesCorretor, mensagemSemConversasDoCorretor } from "@/features/conversations/corretor-filtro-regras";

/** Dados falsos: quatro corretores de exemplo e as contagens de conversas de cada um. */
const CORRETORES = [
  { id: "c1", nome: "Ana Exemplo", conversas: 14 },
  { id: "c2", nome: "Bruno Exemplo", conversas: 9 },
  { id: "c3", nome: "Carla Exemplo", conversas: 0 },
  { id: "c4", nome: "Diego Exemplo", conversas: 23 },
];

export function CorretorFiltroPreview({ estado }: { estado: string }) {
  const opcoes = opcoesCorretor(CORRETORES);
  const selecionado = estado === "aplicado" ? "c2" : estado === "vazio" ? "c3" : "";
  const conversasVisiveis = estado === "vazio" ? 0 : 3;
  const mensagemVazia = mensagemSemConversasDoCorretor(conversasVisiveis, selecionado !== "");
  return (
    <main className="arc-venancor min-h-dvh bg-background">
      <CorretorFiltroBar opcoes={opcoes} selecionado={selecionado} mensagemVazia={mensagemVazia} />
      <ul className="grid gap-2 p-4 text-sm text-muted-foreground">
        {estado !== "vazio" ? (
          <>
            <li className="rounded-xl border border-border bg-card p-3">Lead de exemplo 1</li>
            <li className="rounded-xl border border-border bg-card p-3">Lead de exemplo 2</li>
            <li className="rounded-xl border border-border bg-card p-3">Lead de exemplo 3</li>
          </>
        ) : null}
      </ul>
    </main>
  );
}
