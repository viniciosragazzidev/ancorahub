/**
 * Conferência da solicitação com as regras do Comercial (03/12/2026): regras de adiantamento (operadora ou plano,
 * corretor interno, externo ou todos, efeito total, 1ª parcela ou nenhum) e regras de comissão (percentuais por
 * operadora, plano ou "todas"). A proposta traz só nomes ("Bradesco Saúde SPG"), então a operadora casa pelo nome
 * sem as palavras comuns ("saúde", "seguros", "S.A."). Função pura, testada; o servidor só carrega as regras.
 */
import { BOND_LABELS, descreverAlvo, normalizarNome, type AdvanceRule, type BrokerBond } from "@/features/erp/rules/advance-rules";

import type { RequestData, RequestKind } from "./contracts";

export type CommissionRuleFact = {
  id: string;
  name: string;
  carrierName: string | null;
  planName: string | null;
  appliesToAll: boolean;
  type: "unica" | "escalonada";
  percentages: number[];
};

export type RuleTone = "ok" | "warn" | "bad";
export type RulesVerdict = "pode" | "atencao" | "nao_pode";
export type RequestRulesCheck = { verdict: RulesVerdict; title: string; lines: Array<{ tone: RuleTone; text: string }> };

const STOP = new Set([
  "saude", "seguro", "seguros", "seguradora", "sa", "s", "a", "ltda", "assistencia", "medica", "medico", "medicina",
  "operadora", "plano", "planos", "de", "da", "do", "das", "dos", "e", "cia", "companhia", "administradora", "beneficios", "grupo",
]);

function tokens(name: string | null | undefined) {
  return normalizarNome(name).split(" ").filter((token) => token && !STOP.has(token));
}

/** "Bradesco Saúde" casa com "BRADESCO SAUDE S.A. SPG"; "Sul América" com "SulAmérica". */
export function sameCarrierName(a: string | null | undefined, b: string | null | undefined) {
  const left = tokens(a);
  const right = tokens(b);
  if (!left.length || !right.length) return false;
  if (left.join("") === right.join("")) return true;
  const [small, big] = left.length <= right.length ? [left, right] : [right, left];
  return small.every((token) => big.includes(token)) || big.join("").includes(small.join(""));
}

/** Plano casa quando todas as palavras do plano da regra estão no plano da proposta. */
function samePlanName(rulePlan: string | null | undefined, proposalPlan: string | null | undefined) {
  const rule = normalizarNome(rulePlan).split(" ").filter(Boolean);
  const proposal = normalizarNome(proposalPlan).split(" ").filter(Boolean);
  if (!rule.length || !proposal.length) return false;
  return rule.every((token) => proposal.includes(token)) || proposal.join("").includes(rule.join(""));
}

/** A regra de adiantamento que vale: plano vence operadora, interno/externo vence "todos"; empate, a mais recente. */
export function matchAdvanceRule(rules: readonly AdvanceRule[], carrierName: string | null, planName: string | null, bond: BrokerBond | null) {
  let best: { rule: AdvanceRule; score: number } | null = null;
  for (const rule of rules) {
    if (!sameCarrierName(rule.carrierName, carrierName)) continue;
    if (rule.planId !== null && !samePlanName(rule.planName, planName)) continue;
    if (rule.audience !== "todos" && rule.audience !== bond) continue;
    const score = (rule.planId !== null ? 2 : 0) + (rule.audience !== "todos" ? 1 : 0);
    if (!best || score > best.score || (score === best.score && rule.updatedAt > best.rule.updatedAt)) best = { rule, score };
  }
  return best?.rule ?? null;
}

/** A regra de comissão que vale: plano, depois operadora, depois "todas as operadoras". */
export function matchCommissionRule(rules: readonly CommissionRuleFact[], carrierName: string | null, planName: string | null) {
  const ofCarrier = rules.filter((rule) => rule.carrierName && sameCarrierName(rule.carrierName, carrierName));
  return ofCarrier.find((rule) => rule.planName && samePlanName(rule.planName, planName))
    ?? ofCarrier.find((rule) => !rule.planName)
    ?? rules.find((rule) => rule.appliesToAll)
    ?? null;
}

/** Parcelas de comissão em centavos: mensalidade x percentual de cada parcela. */
export function commissionInstallments(rule: CommissionRuleFact, monthlyValue: number | null) {
  if (monthlyValue == null || !(monthlyValue > 0)) return [];
  return rule.percentages.filter((pct) => Number.isFinite(pct) && pct > 0).map((pct) => Math.round(monthlyValue * pct));
}

const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);

function verdictOf(lines: RequestRulesCheck["lines"]): Pick<RequestRulesCheck, "verdict" | "title"> {
  if (lines.some((line) => line.tone === "bad")) return { verdict: "nao_pode", title: "As regras não permitem" };
  if (lines.some((line) => line.tone === "warn")) return { verdict: "atencao", title: "Confira antes de aprovar" };
  return { verdict: "pode", title: "Pode aprovar pelas regras" };
}

export function checkRequestRules(input: {
  kind: RequestKind;
  data: Pick<RequestData, "carrierName" | "planName" | "monthlyValue"> & { documentKind?: RequestData["documentKind"] };
  bond: BrokerBond | null;
  advanceRules: readonly AdvanceRule[];
  commissionRules: readonly CommissionRuleFact[];
}): RequestRulesCheck {
  const { kind, data, bond } = input;
  const lines: RequestRulesCheck["lines"] = [];
  if (data.documentKind === "cotacao") lines.push({ tone: "warn", text: "O PDF parece uma cotação, não a proposta assinada." });
  if (!normalizarNome(data.carrierName)) {
    lines.push({ tone: "warn", text: "A Sasá não leu a operadora: não deu para conferir as regras." });
    return { ...verdictOf(lines), lines };
  }
  const carrier = data.carrierName!.trim();
  const commissionRule = matchCommissionRule(input.commissionRules, data.carrierName, data.planName);
  const installments = commissionRule ? commissionInstallments(commissionRule, data.monthlyValue) : [];
  const who = bond ? `Corretor ${BOND_LABELS[bond].toLowerCase()}` : "Corretor sem vínculo cadastrado";

  if (kind === "advance") {
    const rule = matchAdvanceRule(input.advanceRules, data.carrierName, data.planName, bond);
    if (!rule) {
      lines.push({ tone: "ok", text: `Sem regra de adiantamento para ${carrier}: o valor é livre.` });
    } else if (rule.effect === "nenhum") {
      lines.push({ tone: "bad", text: `Não pode adiantar: a regra ${descreverAlvo(rule)} não permite.` });
    } else {
      const base = rule.effect === "total" ? "todas as parcelas" : "1ª parcela";
      const limit = rule.effect === "total" ? installments.reduce((sum, value) => sum + value, 0) : installments[0] ?? 0;
      lines.push(limit > 0
        ? { tone: "ok", text: `Pode adiantar até ${money(limit)} (${base}) pela regra ${descreverAlvo(rule)}.` }
        : { tone: "warn", text: `Pode adiantar a ${base} pela regra ${descreverAlvo(rule)}, mas falta ${commissionRule ? "a mensalidade" : "regra de comissão"} para calcular o valor.` });
    }
    if (!bond && input.advanceRules.some((item) => item.audience !== "todos" && sameCarrierName(item.carrierName, data.carrierName))) {
      lines.push({ tone: "warn", text: `${who}: há regra só para internos ou externos de ${carrier}. Cadastre o vínculo em Equipe.` });
    }
  }

  if (commissionRule) {
    const parts = installments.length ? `${installments.length} ${installments.length === 1 ? "parcela" : "parcelas"}, 1ª de ${money(installments[0]!)}` : `${commissionRule.percentages.length} ${commissionRule.percentages.length === 1 ? "parcela" : "parcelas"}`;
    lines.push({ tone: "ok", text: `Comissão pela regra ${commissionRule.name}: ${parts}.` });
  } else {
    lines.push({ tone: kind === "commission" ? "warn" : "ok", text: `Sem regra de comissão para ${carrier}.${kind === "commission" ? " Confira o valor antes de aprovar." : ""}` });
  }
  if (bond) lines.push({ tone: "ok", text: `${who}.` });
  return { ...verdictOf(lines), lines };
}
