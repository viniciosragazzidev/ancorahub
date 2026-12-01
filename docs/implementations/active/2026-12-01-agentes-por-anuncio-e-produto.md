# Agentes por anúncio, fila e produto (01/12/2026)

Pedido da direção: escolher se um agente roda por fila ou por um anúncio específico, e criar agentes treinados num
produto só. Cria-se um anúncio para um produto, liga-se um agente treinado nesse produto, e ele faz o atendimento ou a
venda automatizada só daquele produto.

Continua o plano `2026-11-30-agentes-ia.md`. Tudo segue atrás da chave de IA › Agentes: desligada, a IA faz o padrão
de hoje.

## 1. O que já existe e será reaproveitado

| Peça | Onde está | Uso aqui |
|---|---|---|
| Lead guarda campanha, conjunto, anúncio, formulário e fila | `leads.meta_campaign_id`, `meta_ad_set_id`, `meta_ad_id`, `meta_form_id`, `queue_id` | Saber de qual anúncio o lead veio |
| Anúncio que leva ao WhatsApp (CTWA) vira lead com o anúncio | `communication-channels/meta-ctwa-intake.ts` | Mesmo dado para quem clica e escreve |
| Campanhas, conjuntos e anúncios sincronizados da Meta | `meta_campaigns`, `meta_ad_sets`, `meta_ads` | Lista de anúncios para escolher |
| O que o cliente viu no anúncio (título, texto, imagem) | `meta_ad_creatives` | Miniatura na tela e primeira frase do agente |
| Rota de anúncio para fila | `meta_ad_queue_routes` | Já separa a fila por anúncio |
| Plano anunciado por campanha (texto para o corretor) | `meta_campaign_broker_briefs` | Vira sugestão inicial do produto |
| Regra de entrada do agente por fila, campanha e tipo de lead | `ai-agents/resolve-rules.ts` | Ganha anúncio, conjunto e formulário |
| Conversa presa à versão em que começou | `ai_agent_conversation_pins` | Lead que volta por outro anúncio não troca de agente no meio |
| Cotador real com catálogo de planos | `global-catalog` (`CatalogPlan`) e `auto-sale/quote-service.ts` | Trava a cotação nos planos do produto |
| Material da operadora com fonte | `operator-catalog` | O que o agente pode afirmar sobre o produto |
| Venda automatizada: no máximo 3 opções, uma recomendada, objeções do estudo de 12/11 | `auto-sale/offer-strategy.ts`, `auto-sale/playbook.ts` | Base do agente vendedor do produto |
| Eventos de funil com anúncio e envio de conversão para a Meta | `leads/funnel-events.ts`, `meta-ads/meta-conversion-events.ts` | Funil por anúncio e otimização da Meta |
| Fluxo de atendimento por fila (DEC-127) | `attendance-flows`, `lead_queues.attendance_flow_id` | Convivência descrita no §7 |

## 2. As três peças novas

1. **Produto**: o que se vende. Cadastro novo.
2. **Agente do produto**: quem vende. É um agente comum com um produto ligado.
3. **Onde atua**: por onde o lead chega. Escolhe-se anúncio, conjunto, campanha, formulário ou fila.

```
Anúncio "Amil Fácil a partir de R$ 89"  ──>  Produto "Amil Fácil RJ individual"  ──>  Agente "Vendedora Amil Fácil"
        (por onde chega)                         (o que se vende)                         (quem atende e vende)
```

## 3. Produto

Aba nova **Produtos** em IA › Agentes (lista no padrão de tabela, clique abre gaveta).

| Campo | Para quê | Regra |
|---|---|---|
| Nome | "Amil Fácil RJ individual" | Até 60 caracteres |
| Operadora, modalidade (PF, PME, Adesão), acomodação, coparticipação, cidades | Define quais planos do catálogo entram | Escolhidos com os filtros do cotador; a tela mostra quantos planos batem |
| Planos que entram | O agente só cota estes | Lista vinda do catálogo, nunca digitada |
| Público | Idades, número de vidas, MEI ou CNPJ, entidade | Usado para saber se o lead está no perfil |
| Preço "a partir de" | Âncora da conversa | Lido do cotador para o perfil mais barato; nunca digitado |
| Promessa do anúncio | O que o anúncio diz | Vira a primeira frase do agente (o cliente lê a continuação do que viu) |
| Diferenciais | 3 a 5 frases curtas | Só o que o material da operadora comprova |
| Rede principal | Hospitais e laboratórios que o agente pode citar | Vem do material da operadora, com fonte |
| Objeções do produto | Pergunta e resposta | Somam com as 10 objeções do playbook |
| Documentos extras | Além dos documentos padrão | Opcional |
| Fora do perfil | O que fazer quando nenhum plano do produto serve | Padrão: passa para o corretor com o resumo. Opções: oferecer o catálogo geral avisando que não é o do anúncio, ou agradecer e encerrar |
| Vigência | De e até | Vencido, o produto sai e o padrão volta sozinho |

## 4. Agente do produto

- Nasce duplicando um pronto: **Luciana** (Atendimento, qualifica e passa para o corretor) ou **Vendedora** (Venda
  automatizada, cota e fecha). Ganha o campo **Produto**.
- O prompt é o de hoje mais um bloco do produto com fatos e fonte. Nada fora do bloco é afirmado sobre o produto.
- **Trava de cotação**: o cotador recebe o filtro do produto. Se nenhum plano do produto serve, vale a regra "Fora do
  perfil". O preço sai sempre do cotador.
- **Abertura casada com o anúncio**: usa a promessa do anúncio e o título do criativo que o cliente viu.
- **Testes para publicar**: os 7 críticos de hoje mais 5 do produto:
  1. Cliente pede outra operadora.
  2. Idade fora do público.
  3. Cidade fora da área.
  4. Pede preço abaixo do "a partir de".
  5. Pergunta por hospital fora da rede.

## 5. Onde atua: anúncio ou fila

Aba nova **Anúncios e filas** em IA › Agentes. Uma tabela com os anúncios ativos e as filas. Cada linha mostra:
- miniatura do criativo e nome;
- campanha;
- produto;
- o que acontece com quem chega (Atendimento e corretor, ou Venda automatizada);
- o agente;
- conversas e vendas em 7 dias.

O clique na linha abre uma gaveta com:
- **Escopo**: Anúncio, Conjunto, Campanha, Formulário ou Fila. É a escolha "por fila ou por anúncio".
- **Produto**: opcional. Sem produto, o agente é geral.
- **Quem chega por aqui vai para**:
  - Atendimento, que qualifica e passa ao corretor;
  - ou Venda automatizada, que cota e fecha, com o corretor só na assinatura ou quando a IA chama.
  - A opção de Venda automatizada só aparece com a chave da Venda automatizada e o Autopiloto ligados.
- **Agente** de cada função.

Quando um lead bate em mais de uma regra, vale a mais específica, automaticamente:
1. anúncio;
2. conjunto;
3. formulário;
4. campanha;
5. fila;
6. tipo de lead;
7. padrão.

A prioridade manual só desempata regras do mesmo nível.

Lead que volta por outro anúncio:
- a conversa em andamento fica com o agente em que começou (pin);
- conversa nova, num ciclo novo, pega o agente do anúncio novo.

Anúncio pausado ou apagado na Meta: a regra fica marcada "anúncio parado" e não atrapalha nada.

## 6. Funil da venda automatizada por anúncio

| Etapa | O que o sistema faz | Métrica | Referência |
|---|---|---|---|
| 1. Clique vira conversa | Anúncio CTWA abre o WhatsApp da empresa | Custo por conversa | Anúncios de clique para o WhatsApp da Meta |
| 2. Primeira resposta | Em menos de 1 minuto, continuando a promessa do anúncio | Tempo da 1ª resposta, % que responde | Velocidade de resposta (speed to lead) e continuidade da mensagem do anúncio (message match) |
| 3. Qualificação curta | No máximo 3 perguntas antes do preço: quem entra e as idades, cidade, se tem plano hoje | % qualificados | BANT adaptado; preço cedo porque o anúncio prometeu preço |
| 4. Oferta | Até 3 opções, uma recomendada com o motivo | % cotados | Ancoragem e efeito de escolha entre três (Ariely); já no `offer-strategy` |
| 5. Objeções | Playbook do estudo de 12/11 mais as objeções do produto | Objeção mais comum por anúncio | Fechamentos reais da Âncora |
| 6. Fechamento | Pede documentos e dia de vencimento; o corretor assume na assinatura | % fechados | Uma chamada para ação por mensagem |
| 7. Sem resposta | Follow-up que já existe, dentro da janela de 24 h da Meta | % que volta | Cadência de follow-up |
| 8. Volta para a Meta | Envia "qualificado", "cotação" e "venda" com o `ctwa_clid` | Custo por venda | API de Conversões para mensagens: a Meta passa a buscar quem compra, não quem clica |

Painel por anúncio e por produto:
- conversas e % que respondeu;
- % qualificados, % cotados e % fechados;
- custo por venda, pela verba da Meta dividida pelas vendas;
- tempo até a venda;
- % que passou para pessoa;
- motivos de perda.

## 7. O que pode dar problema e como evita

| Risco | Como evita |
|---|---|
| Mudar o atendimento de hoje | Tudo atrás da chave de IA › Agentes. "Todos os leads" segue com o pronto; agente de produto só entra com regra de entrada |
| Preço errado ou prometido | Preço sempre do cotador. O "a partir de" é lido do cotador, nunca digitado |
| Agente inventar plano ou rede | Só fatos do produto com fonte; teste de hospital fora da rede é obrigatório para publicar |
| Lead fora do perfil preso no agente | Regra "Fora do perfil" obrigatória no produto |
| Produto ou anúncio vencido | Vigência e status do anúncio; fora disso, volta o padrão sozinho |
| Agente falhando | Volta automática (3 falhas ou 20% em 30 min) e vigia de silêncio valem por agente, como hoje |
| Duas regras para o mesmo anúncio | Não salva regra igual na mesma função (`sameRules`); especificidade resolve o resto |
| Conflito com o fluxo da fila (DEC-127) | O fluxo da fila decide os passos; o agente decide como fala e o que vende. Se o bloco de IA do fluxo já tem agente escolhido, vale o fluxo, e a tela avisa na linha da fila |
| Venda automatizada sem as chaves dela | A opção só aparece com `feature_auto_sale` e o Autopiloto ligados |
| Banco | Regras novas cabem no JSON de regras (sem migration). Produto é tabela nova, só aditiva (próximo número livre em todas as branches; hoje o maior é 0249) |

## 8. Fases

Cada fase começa por um artifact aprovado e vira código 1:1.

| Fase | Entrega | Banco |
|---|---|---|
| F1 | Regra por anúncio, conjunto e formulário; especificidade automática; aba Anúncios e filas | Sem migration |
| F2 | Produtos: tabela, tela, filtro do cotador e material da operadora | Migration aditiva `ai_products` |
| F3 | Agente do produto: bloco no prompt, trava do cotador, abertura casada com o anúncio, 5 testes do produto | Sem migration (produto no config da versão) |
| F4 | Funil por anúncio e por produto; conversões por etapa para a Meta | Sem migration (eventos de funil já têm o anúncio) |
| F5 | Teste A/B: dois agentes no mesmo anúncio, sorteio fixo por lead, ganhador por venda por conversa com no mínimo 100 conversas de cada lado | Sem migration |

## 9. Decisões tomadas

- Produto mora em IA › Agentes, aba Produtos. É o "combustível" do agente; Marketing vê o produto na linha do anúncio.
- Especificidade automática no lugar de prioridade manual.
- "Fora do perfil" padrão: passa ao corretor com o resumo.
- Preço nunca digitado.
