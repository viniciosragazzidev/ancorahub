import "@/components/arc/venancor-scope.css";

import { notFound } from "next/navigation";

import { ConexaoWhatsappPreview } from "./conexao-preview";

/**
 * Laboratório do fluxo guiado de conexão do WhatsApp (10/12/2026), só em desenvolvimento. Usa o MESMO componente do
 * app (ConnectFlow); a conexão é simulada: nada chama o WhatsApp (WAHA) nem o banco.
 * Parâmetros para prints: ?aparelho=celular|computador&tela=intro|como|passo|pergunta|numero|gerando|codigo|copiado|expirado|conectado|erro&passo=1..4&celular=android|iphone
 */
export default async function ConexaoWhatsappPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const params = await searchParams;
  const one = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : null);
  return <ConexaoWhatsappPreview aparelho={one("aparelho")} tela={one("tela")} passo={one("passo")} celular={one("celular")} />;
}
