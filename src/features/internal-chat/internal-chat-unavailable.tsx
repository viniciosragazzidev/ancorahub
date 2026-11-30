export function InternalChatUnavailable() {
  return (
    <main className="mx-auto flex min-h-[60dvh] w-full max-w-3xl items-center justify-center px-6 py-10">
      <div className="w-full rounded-2xl border border-border bg-card p-8 text-center">
        <p className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">Equipe</p>
        <h1 className="mt-2 text-xl font-semibold text-foreground">Chat interno indisponível</h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
          O acesso ao chat foi pausado pela administração da plataforma. Mensagens e arquivos continuam preservados.
        </p>
      </div>
    </main>
  );
}