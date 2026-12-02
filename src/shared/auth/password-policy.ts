/**
 * One password rule for every place a password is set: first access, invite,
 * reset, profile change, platform-admin access creation and better-auth's own
 * endpoints. These accounts open lead conversations with health data, so the
 * only rule is that it is not empty (10-character floor removed on 02/12/2026 at the
 * owner's request). Existing passwords keep working. Client-safe (no server imports).
 */
export const PASSWORD_MIN_LENGTH = 1;
export const PASSWORD_MAX_LENGTH = 128;
export const PASSWORD_POLICY_HINT = "Escolha a senha que preferir.";

export function passwordPolicyError(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) return "Digite uma senha.";
  if (password.length > PASSWORD_MAX_LENGTH) return `A senha deve ter no máximo ${PASSWORD_MAX_LENGTH} caracteres.`;
  return null;
}

export function isPasswordAllowed(password: string) {
  return passwordPolicyError(password) === null;
}
