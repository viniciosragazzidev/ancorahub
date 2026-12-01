import Link from "next/link";

import type { InternalChatUnavailableReason } from "./server";

/**
 * Chat interno fora do ar (30/11/2026): diz o motivo e leva de volta à Equipe (regra do projeto: todo aviso tem
 * link direto). "not_ready": as tabelas do chat ainda não existem no banco (SQL 0247); "paused": chave da plataforma.
 */
export function InternalChatUnavailable({ reason = "paused" }: { reason?: InternalChatUnavailableReason }) {
  const notReady = reason === "not_ready";
  // "Ver como" (1/12/2026): o chat é privado de cada pessoa e não abre na visualização de outro acesso.
  const viewAs = reason === "view_as";
  return (
    <main className="mx-auto flex min-h-[60dvh] w-full max-w-3xl items-center justify-center px-4 py-10 sm:px-6">
      <div className="w-full rounded-[var(--radius-panel,1.5rem)] border border-[var(--border)] bg-[var(--surface,#fff)] p-8 text-center">
        <h1 className="text-lg font-medium text-[var(--foreground)]">
          {viewAs ? "O chat não abre no ver como" : notReady ? "O chat interno está quase pronto" : "Chat interno pausado"}
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[var(--text-secondary)]">
          {viewAs
            ? "As mensagens do chat interno são privadas de cada pessoa. Volte ao seu acesso para usar o chat."
            : notReady
            ? "Falta aplicar a atualização do banco do chat. Assim que ela for aplicada, o chat abre aqui sozinho, sem precisar de mais nada."
            : "O acesso ao chat foi pausado pela administração da plataforma. Mensagens e arquivos continuam guardados."}
        </p>
        <Link
          href="/equipe"
          className="mt-6 inline-flex min-h-11 items-center justify-center rounded-full bg-[var(--chat-action,oklch(62%_0.2_255))] px-5 text-sm font-medium text-white"
        >
          Voltar para a Equipe
        </Link>
      </div>
    </main>
  );
}
