import "server-only";

import { runGateway } from "@/features/ai-gateway/gateway";
import {
  buildSecondOpinionPrompt,
  SECOND_OPINION_SYSTEM_PROMPT,
  SecondOpinionSchema,
  type SecondOpinion,
} from "./second-opinion-core";

/**
 * Segunda leitura (07/12) antes de a IA mover sozinha para fechamento ou convertido.
 * Outro pedido ao modelo, com temperatura 0 e uma pergunta só: a prova é DESTA venda?
 * Se o modelo não responder, vale "não concorda": a IA só sugere.
 */
export async function runSecondOpinion(input: {
  tenantId: string;
  leadId: string;
  targetLabel: string;
  reason: string;
  evidence: readonly string[];
  transcript: string;
}): Promise<SecondOpinion> {
  const result = await runGateway({
    profile: "json-structured",
    purpose: "conversation_intelligence",
    tenantId: input.tenantId,
    userId: `conversation-intelligence-review:${input.leadId}`,
    leadId: input.leadId,
    sensitive: true,
    maskPersonalData: true,
    temperature: 0,
    maxTokens: 600,
    timeoutMs: 30_000,
    schema: SecondOpinionSchema,
    messages: [
      { role: "system", content: SECOND_OPINION_SYSTEM_PROMPT },
      { role: "user", content: buildSecondOpinionPrompt(input) },
    ],
  });
  if (!result.ok) return { agree: false, aboutCurrentPlan: false, reason: "A segunda leitura não respondeu; a IA só sugere." };
  return result.value;
}
