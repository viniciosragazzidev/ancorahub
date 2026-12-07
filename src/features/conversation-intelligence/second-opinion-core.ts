import { z } from "zod";

/**
 * O que cada etapa do funil quer dizer no CRM (07/12). A IA lia "Em análise" como "o cliente está analisando a
 * cotação" e movia leads em negociação para o fechamento. As duas leituras usam este texto.
 */
export const STAGE_DEFINITIONS: Readonly<Record<string, string>> = {
  distributed: "o lead chegou ao corretor e a conversa ainda não começou.",
  in_contact: "corretor e cliente estão conversando; o corretor levanta vidas, idades, região e o que o cliente procura.",
  quote_sent: "o corretor mandou valores, cotação, simulação ou tabela do plano novo.",
  negotiation: "o cliente já recebeu a cotação e está avaliando: compara, tira dúvidas (carência, rede, coparticipação, preço), pede desconto ou outra opção, diz que vai pensar ou analisar. O cliente analisar a proposta é Negociação.",
  documentation_pending: "o cliente decidiu fechar e o corretor pediu ou está recebendo os documentos para montar a proposta nova.",
  under_analysis: "a proposta nova já foi montada e enviada à operadora, e é a OPERADORA que está analisando (análise cadastral, entrevista médica ou videochamada marcada ou feita, auditoria). Exige prova na conversa de que a proposta foi enviada à operadora ou de que a entrevista foi marcada ou feita. Cliente analisando ou pensando nunca é Em análise.",
  converted: "a venda aconteceu: pagamento da adesão, proposta transmitida e aprovada, carteirinha ou número de proposta emitido.",
  lost: "o cliente desistiu, fechou com outra empresa ou pediu para não ser contatado.",
};

/** As definições em lista, para colar no prompt. */
export function stageDefinitionsText(statuses: readonly string[]) {
  return statuses.filter((status) => STAGE_DEFINITIONS[status]).map((status) => `- ${status}: ${STAGE_DEFINITIONS[status]}`).join("\n");
}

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
O que cada etapa avançada quer dizer neste CRM:
${stageDefinitionsText(["documentation_pending", "under_analysis", "converted"])}
Seu trabalho é procurar o erro. Leia a conversa inteira e responda só uma pergunta: há prova clara de que o cliente está fechando o plano NOVO que o corretor vende nesta conversa?

Responda "agree": false quando:
- o contrato, boleto, carteirinha, pagamento ou mensalidade citado é do plano que o cliente JÁ TEM (atual ou antigo, de qualquer operadora); nesse caso "aboutCurrentPlan": true;
- o cliente só pergunta preço, pede cotação ou compara com o plano atual;
- os documentos enviados não foram pedidos pelo corretor para a proposta nova;
- a etapa é Em análise e não há prova de que a proposta foi enviada à operadora ou de entrevista marcada ou feita (o cliente dizer que vai analisar, pensar ou ver a carência é Negociação);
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
