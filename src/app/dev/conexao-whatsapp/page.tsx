import "@/components/arc/venancor-scope.css";

import { notFound } from "next/navigation";

import { ConexaoWhatsappPreview } from "./conexao-preview";

/**
 * Laboratório do fluxo guiado de conexão do WhatsApp (10/12/2026), só em desenvolvimento. Usa o MESMO componente do
 * app (ConnectFlow); a conexão é simulada: nada chama o WhatsApp (WAHA) nem o banco.
 * Parâmetros para prints: ?aparelho=celular|computador&tela=intro|como|passo|pergunta|numero|gerando|codigo|copiado|expirado|conectado|erro&passo=1..4&celular=android|iphone
 */
export default function ConexaoWhatsappPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <ConexaoWhatsappPreview />;
}
