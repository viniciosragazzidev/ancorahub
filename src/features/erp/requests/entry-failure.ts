function message(error: unknown) {
  return error instanceof Error && error.message ? error.message : "";
}

/** Erro do ERP dito para quem opera a fila: o motivo e o próximo passo, sem termo técnico. */
export function entryFailureText(error: unknown): string {
  const raw = message(error);
  if (/cargo delegado|escopo de dados/.test(raw)) return "Lançamento não criado: seu cargo não lança no ERP financeiro desta empresa. O diretor ajusta o seu cargo em Equipe.";
  if (/não está liberado para seu perfil|capacidade necessária está desativada/.test(raw)) return "Lançamento não criado: o Financeiro do ERP não está liberado para o seu cargo. O diretor libera em Administração, Módulos.";
  if (/módulo está desativado/.test(raw)) return "Lançamento não criado: o Financeiro do ERP está desligado nesta empresa. O diretor liga em Administração, Módulos.";
  if (/Seu cargo não permite/.test(raw)) return "Lançamento não criado: seu cargo não prepara lançamentos. O diretor ajusta o seu cargo em Equipe.";
  if (/período .* está fechado/.test(raw)) return `Lançamento não criado: ${raw.charAt(0).toLowerCase()}${raw.slice(1)}`;
  return `Lançamento não criado: ${raw ? raw.charAt(0).toLowerCase() + raw.slice(1) : "tente de novo."}`;
}
