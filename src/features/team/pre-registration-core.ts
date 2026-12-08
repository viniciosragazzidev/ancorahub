/** Cadastro inicial do corretor (08/12/2026): regras puras, para testar sem banco. */
export const PRE_REGISTRATION_DOMAIN = "pre-cadastro.ancora.invalid";

export function isPreRegistrationEmail(email: string | null | undefined) {
  return Boolean(email?.toLowerCase().endsWith(`@${PRE_REGISTRATION_DOMAIN}`));
}

/** E-mail interno e único do cadastro inicial: troca pelo e-mail real quando a gestão cria o acesso. */
export function preRegistrationEmail(tenantId: string, code: string) {
  return `corretor-${code}-${tenantId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12).toLowerCase()}@${PRE_REGISTRATION_DOMAIN}`;
}

/** Nome lido do e-mail com o código no fim ("Quenia Barreto 12580"); sem nome, "Corretor 12580". */
export function preRegistrationName(name: string | null | undefined, code: string) {
  const clean = (name ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
  if (!clean) return `Corretor ${code}`;
  return /[0-9]/.test(clean) ? clean : `${clean} ${code}`;
}
