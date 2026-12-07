import { z } from "zod";

/** Etapas em que a IA só move sozinha se a segunda leitura concordar (07/12). */
export const SECOND_OPINION_TARGETS: ReadonlySet<string> = new Set(["documentation_pending", "under_analysis", "converted"]);

export const SecondOpinionSchema = z.object({
  agree: z.boolean(),
  aboutCurrentPlan: z.boolean().default(false),
  reason: z.string().max(400).default(""),
});
export type SecondOpinion = z.infer<typeof SecondOpinionSchema>;

export const SECOND_OPINION_SYSTEM_PROMPT = `Você revisa uma decisão de outra IA num CRM de corretores de planos de saúde.
A outra IA quer mover o atendimento para uma etapa avançada (documentação, análise na operadora ou venda concluída).
Seu trabalho é procurar o erro. Leia a conversa inteira e responda só uma pergunta: há prova clara de que o cliente está fechando o plano NOVO que o corretor vende nesta conversa?

Responda "agree": false quando:
- o contrato, boleto, carteirinha, pagamento ou mensalidade citado é do plano que o cliente JÁ TEM (atual ou antigo, de qualquer operadora); nesse caso "aboutCurrentPlan": true;
- o cliente só pergunta preço, pede cotação ou compara com o plano atual;
- os documentos enviados não foram pedidos pelo corretor para a proposta nova;
- a prova citada não está na conversa, é pergunta, promessa ou futuro;
- houver qualquer dúvida.
Responda "agree": true somente quando a prova da etapa for clara e for da proposta nova.
Em "reason" explique em uma frase curta em português do Brasil.
Responda apenas com JSON: {"agree": boolean, "aboutCurrentPlan": boolean, "reason": string}`;

export function buildSecondOpinionPrompt(input: { targetLabel: string; reason: string; evidence: readonly string[]; transcript: string }) {
  const evidence = input.evidence.length ? input.evidence.map((quote) => `- ${quote}`).join("\n") : "- (nenhum trecho citado)";
  return `Etapa que a outra IA quer marcar: ${input.targetLabel}
Motivo dado por ela: ${input.reason || "(sem motivo)"}
Trechos que ela citou:
${evidence}

Conversa:
${input.transcript}`;
}

/** O que fazer com a decisão automática depois da segunda leitura. */
export function secondOpinionBlocks(opinion: SecondOpinion | null) {
  return !opinion || !opinion.agree;
}
