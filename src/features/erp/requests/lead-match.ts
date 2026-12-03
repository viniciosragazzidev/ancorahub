import type { RequestData } from "./contracts";

export type LeadCandidate = { id: string; nome: string; telefone: string; email: string | null; cpfs: string[] };
export type LeadMatch = { leadId: string; reason: "cpf" | "phone" | "email" | "name" } | null;

function digits(value: string) {
  return value.replace(/\D/g, "");
}

/** Últimos 8 dígitos: o mesmo critério da deduplicação de leads por telefone. */
function phoneKey(value: string) {
  return digits(value).slice(-8);
}

export function normalizeName(value: string) {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((part) => part.length > 1 && !["de", "da", "do", "dos", "das", "e"].includes(part))
    .join(" ");
}

/** Mesmo nome: igual, ou primeiro e último nome iguais com pelo menos 3 partes em comum no maior. */
export function sameName(a: string, b: string) {
  const left = normalizeName(a);
  const right = normalizeName(b);
  if (!left || !right) return false;
  if (left === right) return true;
  const l = left.split(" ");
  const r = right.split(" ");
  if (l[0] !== r[0] || l[l.length - 1] !== r[r.length - 1]) return false;
  const shared = l.filter((part) => r.includes(part)).length;
  return shared >= Math.min(3, Math.min(l.length, r.length));
}

/**
 * Procura nos leads do corretor o dono do contrato. Ordem de força: CPF, celular, e-mail, nome.
 * Nome sozinho só vale quando há um único lead com esse nome.
 */
export function matchLead(data: Pick<RequestData, "cpfs" | "phones" | "emails" | "holderName" | "companyName">, leads: LeadCandidate[]): LeadMatch {
  if (!leads.length) return null;
  const cpfs = new Set(data.cpfs);
  const byCpf = leads.find((lead) => lead.cpfs.some((cpf) => cpfs.has(digits(cpf))));
  if (byCpf) return { leadId: byCpf.id, reason: "cpf" };
  const phones = new Set(data.phones.map(phoneKey).filter((key) => key.length === 8));
  const byPhone = leads.find((lead) => phones.has(phoneKey(lead.telefone)));
  if (byPhone) return { leadId: byPhone.id, reason: "phone" };
  const emails = new Set(data.emails.map((email) => email.toLowerCase()));
  const byEmail = leads.find((lead) => lead.email && emails.has(lead.email.toLowerCase()));
  if (byEmail) return { leadId: byEmail.id, reason: "email" };
  const names = [data.holderName, data.companyName ?? ""].filter(Boolean);
  const byName = leads.filter((lead) => names.some((name) => sameName(name, lead.nome)));
  if (byName.length === 1) return { leadId: byName[0]!.id, reason: "name" };
  return null;
}
