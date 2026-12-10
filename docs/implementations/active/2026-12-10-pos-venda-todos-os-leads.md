# Pós-venda para todos os leads: confirmação de contato e de fechamento (10/12/2026)

Pedido do diretor: todo lead distribuído recebe uma mensagem da empresa para confirmar se o corretor fez contato. Quando o lead entra em fechamento, a empresa manda outra mensagem para confirmar a possível venda. Nenhum lead e nenhuma possível venda fica sem retorno para a empresa.

## 1. Por que hoje quase nenhum lead recebe mensagem

A régua existe (R1 a R5, `src/features/post-sale-audit/auto-rules.ts` e `auto-sweep.ts`, roda a cada 15 min dentro do job `customer-waiting`). Ela foi feita para incomodar pouco, por isso descarta a maioria:

| Trava atual | Efeito |
|---|---|
| Cada regra nasce desligada (`post_sale_rules.enabled = false`), e pode estar em piloto (filas ou corretores liberados, no máximo 20 por dia) | Empresa sem a regra ligada não manda nada |
| R1 só sai para lead em Distribuído ou Em atendimento que nunca passou para etapa à frente (`advanced_stage`, pedido de 01/12) | Lead em Cotação enviada, Negociação etc. nunca é checado (é o caso da tela do Alan: 38 leads, quase todos em Cotação enviada) |
| R1 e R2 pulam se cliente e corretor conversaram nos últimos 7 dias, se há retorno agendado ou se o corretor combinou falar depois | Justamente os leads ativos ficam sem checagem |
| Atraso em dias úteis e tolerância de 2 dias úteis (`stale`) | Motor parado ou fila cheia faz o lead passar do prazo e sair da régua para sempre |
| Limite de 60 por regra e 150 por empresa por dia | Sobra vai para o dia seguinte e cai em `stale` |
| Uma conversa de pós-venda por lead a cada 30 dias, somando tudo | Lead que recebeu a R1 não recebe a confirmação de fechamento |
| Um único modelo Meta (`pos_venda_apresentacao`) e só no número padrão da empresa; número Meta da unidade sem o modelo aprovado dá `template_unapproved` e o lead é pulado | Leads de outros números ficam de fora |
| Lead sem canal de origem claro dá `source_unavailable` e é pulado | Idem |

Não consegui confirmar no banco qual dessas travas pegou cada lead (a leitura do banco de produção foi bloqueada nesta sessão). A seção 9 traz as consultas para conferir antes de começar.

## 2. A régua nova

Dois toques obrigatórios para todo lead distribuído, mais os que já existem:

| Toque | Quando | Para quem | Pergunta |
|---|---|---|---|
| **C1 Confirmação de contato** (substitui a R1) | 24 h depois do aceite, dentro do horário 9h às 18h em dia útil (se cair fora, vai na próxima abertura) | Todo lead aceito por corretor, em qualquer etapa aberta. Sai mesmo com conversa em andamento | Muda conforme a etapa em que o lead está na hora do envio (tabela abaixo) |
| **C2 Confirmação de fechamento** (nova) | Na primeira entrada em Documentação pendente ou Em análise, na próxima hora útil | Todo lead que entrou em fechamento | A contratação saiu? |
| R2 Acompanhamento | 5 dias úteis depois do aceite | Lead aberto que não respondeu a C1 ou respondeu "ainda não" | Recebeu as opções? |
| R3 Pós-venda da venda | 3 dias úteis depois da venda | Vendidos | Como foi a contratação? |
| R4 Motivo da perda | 2 dias úteis depois da perda | Perdidos (menos número errado e pediu para não contatar) | O que pesou? |
| R5 Satisfação de 30 dias | 30 dias depois da venda | Vendidos | Tudo certo com o plano? |

**C1 conforme a etapa** (pedido de 10/12: lead avançado recebe a pergunta da etapa dele, nunca "já falaram com você?" para quem já recebeu cotação):

| Etapa na hora do envio | Modelo | O que confirma |
|---|---|---|
| Distribuído, Em atendimento, Entrei em contato | `anc_pv_contato_v1` | Se o corretor já falou com o cliente |
| Cotação enviada | `anc_pv_cotacao_v1` | Se recebeu a cotação e se ficou clara |
| Negociação, Aguardando retorno | `anc_pv_negociacao_v1` | Como está a decisão e se falta algo do corretor |
| Documentação pendente, Em análise | Não sai C1: vai direto a C2 | Se a contratação saiu |

A etapa é lida de novo no momento do envio (não na hora em que entrou na fila), e o roteiro da conversa segue a variante enviada.

Regras que mudam:
- C1 e C2 vêm ligadas para todas as empresas, sem piloto e sem filtro. O diretor pode pausar em Equipe > Pós-venda, mas pausar mostra um aviso com quantos leads ficarão sem retorno.
- Ninguém sai da régua por prazo: lead atrasado vai na fila do dia seguinte, os mais antigos primeiro. `stale` deixa de valer para C1 e C2.
- Limite diário vira só proteção contra disparo errado (padrão 300 por empresa, C1 e C2 fora da soma das outras regras). Se bater, a sobra sai no próximo ciclo e o diretor recebe aviso.
- O intervalo antigo de 30 dias sai. No lugar entram as proteções da seção 3 (uma conversa por vez, 3 dias úteis entre aberturas, no máximo 3 em 30 dias), que valem para todos os toques.
- Proteções que ficam: cliente que pediu para não receber (opt-out), número inválido, lead de diretor, motivo de perda "número errado" ou "não contatar".

## 3. Sem bombardear o cliente

O cliente nunca pode sentir que está recebendo mensagem demais. Valem para C1, C2, R2 a R5, lembrete e R0, somados, e em cima de qualquer outra cadência da empresa (qualificação, recuperação):

- **Uma conversa por vez**: enquanto uma conversa de pós-venda do lead estiver aberta, nenhuma outra começa. A próxima espera ela fechar.
- **Intervalo mínimo de 3 dias úteis** entre duas aberturas de pós-venda do mesmo lead. Exceção única: C2 pode sair antes, mas nunca no mesmo dia de outra abertura.
- **Teto por lead**: no máximo 3 aberturas de pós-venda em 30 dias, contando lembretes. Ao bater o teto, o próximo toque vira tarefa para o corretor em vez de mensagem.
- **Um toque engole o outro**: se dois estão para sair, vai só o mais importante (C2 antes de C1, C1 antes de R2). Lead que entrou em fechamento antes da C1 recebe só a C2. R2 não sai se a C1 foi respondida.
- **Sem pergunta repetida**: o que o cliente já respondeu em qualquer conversa (inclusive "sim, já falaram") não é perguntado de novo. A R2 só pergunta o que ficou em aberto.
- **Corretor conversando agora**: se o cliente trocou mensagem com o corretor nas últimas 4 h, o envio espera até a próxima janela livre do mesmo dia (não pula o lead, só adia).
- **Horário**: só em dia útil, 9h às 18h no horário de Brasília. Nunca fim de semana nem feriado.
- **Um lembrete só por conversa**, e nenhum lembrete para C2 respondida parcialmente.
- **Botão de saída sempre presente**: todo modelo tem um botão de saída ("Não preciso mais" ou "Agora não"). "Não quero receber" ou parecido, em qualquer ponto, encerra tudo e grava opt-out.
- **Outras cadências**: lead com mensagem automática da empresa (qualificação, recuperação) nas últimas 24 h espera o próximo dia.

## 4. Fluxo de respostas de cada mensagem

A conversa usa a política que já existe (`turn-policy.ts`, `intents.ts`, `auto-rule-scripts.ts`): opt-out encerra, número errado encerra e marca o número, urgência de saúde orienta o 192, pedido de preço ou de falar com alguém vira "a equipe vai retomar" com alerta, pergunta fora do roteiro é acolhida em uma frase e a pergunta pendente volta. Entram roteiros por toque:

| Toque | Resposta do cliente | O que o sistema faz |
|---|---|---|
| C1 contato | Sim, já falaram | Pergunta se ficou bem atendido (nota 1 a 5) e encerra agradecendo |
| | Ainda não | Pergunta se ainda quer ser atendido. Sim: avisa supervisor e, com a troca ligada, troca de corretor. Não: pergunta o motivo em uma frase e encerra |
| | Não preciso mais | Pergunta o motivo (já fechou com outro, desistiu, só pesquisando) e encerra. Lead vai para revisão do supervisor, nunca para perdido sozinho |
| C1 cotação | Recebi e está clara | Pergunta como está a decisão e encerra |
| | Não recebi | Avisa o corretor e o supervisor ("cliente diz que não recebeu a cotação") e encerra dizendo que o corretor vai mandar |
| | Recebi e tenho dúvida | Não responde a dúvida: registra, avisa o corretor com a dúvida escrita e encerra dizendo que ele vai responder |
| C1 negociação | Ainda decidindo | Pergunta se falta algo do corretor. Falta: avisa o corretor com o que falta |
| | Já contratei | Mesmo caminho do "Já contratei" da C2 |
| | Desisti | Pergunta o motivo e encerra |
| C2 fechamento | Já contratei | Confirma com quem e qual operadora. Com o corretor e sem venda no CRM: alerta "possível venda fora do CRM". Com outro: registra para a direção |
| | Ainda em andamento | Pergunta se está faltando algo (documento, retorno do corretor, operadora) e avisa o corretor do que falta |
| | Desisti | Pergunta o motivo e avisa o supervisor |
| R3 venda, R5 | Foi ótimo, Tudo certo | Nota 1 a 5 e encerra. Nota 5 pode pedir indicação, uma vez |
| | Dúvida, Problema | Registra, avisa corretor e supervisor, diz que vão retornar, encerra |
| R4 perda | Qualquer motivo | Registra o motivo e encerra. Nunca tenta vender de novo |

Regras para a resposta não sair do contexto:
- Cada mensagem enviada pelo sistema conhece o toque, a variante de etapa, o nome do corretor e o que o cliente já respondeu. A leitura da IA recebe só isso e a pergunta pendente.
- A IA só escolhe entre as respostas do roteiro e as frases da política. Nunca inventa preço, cobertura, carência, prazo ou promessa do corretor.
- Resposta que a IA não entende: uma pergunta de esclarecimento curta, com as opções. Se ainda não entender, encerra com "vou pedir para a equipe te chamar" e avisa o supervisor com a fala do cliente.
- Áudio e imagem: usa a transcrição que já existe; sem transcrição, pede a resposta em texto uma vez.
- No máximo 4 perguntas por conversa e nenhuma pergunta repetida mais de uma vez (`questionRepeats`). Toda conversa termina com uma frase de encerramento, para o cliente saber que acabou.
- Resposta que chega depois de a conversa fechar (até 7 dias) é lida no contexto da última pergunta; depois disso vai para o fluxo normal do corretor.

## 5. Ninguém fica sem retorno

- **Lembrete**: sem resposta em 48 h, um lembrete (texto dentro da janela de 24 h, senão o modelo de lembrete da seção 6). Um só.
- **Sem resposta do cliente depois do lembrete**: a pesquisa fecha como "cliente não respondeu" e vira tarefa para o corretor confirmar no CRM (C1: "falei com o cliente em ..."; C2: "venda saiu / não saiu / segue em análise"). Tarefa vencida há 1 dia útil avisa o supervisor.
- **Respostas que viram alerta** (já existem os alertas, entram estes):
  - C1 "Ainda não falou": alerta ao supervisor e, com a troca de corretor ligada, segue a regra de troca que já existe.
  - C2 "Já contratei" sem venda registrada: alerta "possível venda fora do CRM" ao supervisor e gestor, e o lead entra em Em análise na Carteira do corretor.
  - C2 "Desisti": pergunta o motivo e avisa o supervisor.
- **Cobertura visível**: Equipe > Pós-venda ganha a faixa "Cobertura": leads distribuídos no período, com C1 enviada, respondida, sem resposta, aguardando e pulados com o motivo. A aba Pós-venda do corretor mostra a mesma faixa só dele, com a lista de leads ainda sem pós-contato.
- **Vigia diário**: lead aceito há mais de 36 h sem C1 e sem motivo registrado aparece como falha da régua para a direção (não pode existir).

## 6. Modelos Meta

Todos UTILITY (sem promoção), pt_BR, variáveis posicionais como o modelo atual: {{1}} nome do cliente, {{2}} empresa, {{3}} corretor. Nenhum começa ou termina com variável (a Meta recusa). Custo Meta no Brasil: cerca de R$ 0,035 por mensagem entregue em UTILITY.

| Nome | Uso | Texto | Botões |
|---|---|---|---|
| `anc_pv_contato_v1` | C1, etapas iniciais | Olá, {{1}}. Aqui é da equipe de qualidade da {{2}}. Seu pedido de plano de saúde foi encaminhado para {{3}}, da nossa equipe. Queremos confirmar: já conseguiram falar com você? | Sim, já falaram · Ainda não · Não preciso mais |
| `anc_pv_cotacao_v1` | C1, cotação enviada | Olá, {{1}}. Aqui é da equipe de qualidade da {{2}}. Queremos saber se a cotação de plano de saúde que {{3}} preparou chegou para você e ficou clara. | Recebi, está clara · Não recebi · Tenho uma dúvida |
| `anc_pv_negociacao_v1` | C1, negociação | Olá, {{1}}. Aqui é da equipe de qualidade da {{2}}. Queremos saber como está a sua decisão sobre o plano de saúde que {{3}} apresentou. Falta alguma coisa da nossa parte? | Ainda decidindo · Já contratei · Desisti |
| `anc_pv_fechamento_v1` | C2 | Olá, {{1}}. Aqui é da equipe de qualidade da {{2}}. Vimos que a contratação do seu plano de saúde com {{3}} está na reta final. Pode confirmar para a gente como está? | Já contratei · Ainda em andamento · Desisti |
| `anc_pv_acompanhamento_v1` | R2 | Olá, {{1}}. Aqui é da equipe de qualidade da {{2}}. Passando para saber como está a sua cotação de plano de saúde com {{3}}. Você já recebeu as opções? | Já recebi · Ainda não recebi · Não quero mais |
| `anc_pv_venda_v1` | R3 | Olá, {{1}}. Aqui é da equipe de qualidade da {{2}}. Obrigado por contratar seu plano de saúde com a gente. Como foi o atendimento de {{3}}? | Foi ótimo · Tenho uma dúvida · Tive um problema |
| `anc_pv_perda_v1` | R4 | Olá, {{1}}. Aqui é da equipe de qualidade da {{2}}. Vimos que você não seguiu com o plano de saúde agora. Pode contar o que pesou na decisão? Isso ajuda a gente a melhorar. | Preço · Já tenho plano · Atendimento |
| `anc_pv_30dias_v1` | R5 | Olá, {{1}}. Aqui é da equipe de qualidade da {{2}}. Já faz um mês da contratação do seu plano de saúde. Está tudo certo com ele? | Tudo certo · Tenho uma dúvida · Tive um problema |
| `anc_pv_lembrete_v1` | Lembrete | Olá, {{1}}. Aqui é da equipe de qualidade da {{2}} de novo. Sua resposta leva um toque e ajuda a garantir um bom atendimento. Pode responder a mensagem anterior? | Responder agora · Agora não |

`pos_venda_apresentacao` continua para o envio manual até os novos serem aprovados; depois sai de uso.

**Em todos os números**: hoje `createTenantTemplate` envia só para o número Meta padrão da empresa. Muda para enviar cada modelo a cada WABA distinta dos canais Meta ativos da empresa (corporativos e de unidade), com uma tela em Equipe > Pós-venda > Modelos mostrando, por número, Pendente, Aprovado ou Recusado (com o motivo da Meta) e "Enviar de novo". O conferidor de contrato (`isApprovedPostSaleMetaTemplate`) passa a valer por modelo.

**Número sem modelo aprovado**: em vez de pular o lead, sai pelo número padrão da empresa que tenha o modelo aprovado, e fica registrado no lead. Número WAHA de origem continua mandando o mesmo texto como mensagem comum.

## 7. O que muda no código, por componente

| Componente | Mudança |
|---|---|
| `post-sale-audit/auto-rules.ts` | Chaves C1 e C2; C1 sem `advanced_stage` nem pulos de conversa; marco "entrou em fechamento"; `stale` fora de C1 e C2; intervalo de 30 dias trocado pela proteção de frequência; C1 escolhe a variante pela etapa no envio; atraso em horas para C1 (24 h) |
| `post-sale-audit/auto-sweep.ts` | Marco de C2 pelo histórico de etapas; fila sem perda (mais antigos primeiro); modelo por regra; troca para o número padrão quando o de origem não tem modelo; lembrete com modelo fora da janela |
| `post-sale-audit/template-contract.ts` | Lista dos 9 modelos com texto, botões e variáveis; conferidor por modelo |
| `communication-channels/template-sync-service.ts` | Envio de modelo para todas as WABAs ativas da empresa |
| `post-sale-audit/conversation.ts` e `intents.ts` | Respostas dos botões novos: "Já contratei", "Ainda em andamento", "Desisti", "Não preciso mais" |
| `post-sale-audit/alert-rules.ts` | Alertas: C1 "ainda não", C2 "já contratei" sem venda, C2 "desisti" |
| Tarefas | Tarefa ao corretor quando o cliente não responde; aviso ao supervisor quando vence |
| Migration | Ligar C1 e C2 em `post_sale_rules` para todas as empresas (número de migration: o maior de todas as branches + 1) |
| Equipe > Pós-venda (Lite) | Faixa Cobertura, tela Modelos por número, aviso ao pausar C1 ou C2 |
| Aba Pós-venda do corretor | Faixa Cobertura e lista de leads ainda sem pós-contato com o motivo |
| `post-sale-audit/auto-rule-scripts.ts` | Roteiros por toque e por variante de etapa (seção 4), com testes de cada resposta de botão e das falas fora do roteiro |
| Proteção de frequência (novo, puro) | Uma conversa por vez, 3 dias úteis entre aberturas, teto de 3 em 30 dias, prioridade entre toques, espera de 4 h com conversa do corretor, outras cadências; com testes |
| Laboratório `/dev/laboratorio` | Fluxos C1 (3 variantes) e C2, com cada resposta de botão, fala livre, áudio e resposta fora de contexto |
| Runbook `coolify-scheduled-tasks.md` | Nada novo no Coolify; atualizar a linha do `customer-waiting` com C1, C2 e o vigia diário |

## 8. Ordem de entrega

1. Modelos e envio para todas as WABAs, já criando os 9 na Meta (aprovação leva de minutos a 1 dia).
2. Proteção de frequência e C1 por etapa com os roteiros de resposta, ligado em todas as empresas assim que `anc_pv_contato_v1` for aprovado. Entregue em 10/12/2026: R1 virou a C1 (rótulo "Confirmação de contato"), sai 24 h depois do aceite para todo lead aberto fora do fechamento, com a mensagem da etapa; sem o modelo novo aprovado no número, cai na apresentação antiga. A régua continua desligada até alguém ligar a R1 em Equipe > Pós-venda > Automações.
3. C2 e alertas de possível venda.
4. Lembrete, tarefa ao corretor e vigia diário.
5. Cobertura nas duas telas.

Leads já distribuídos antes da entrega: C1 sai para os aceitos nos últimos 7 dias que nunca receberam pós-contato, e C2 para os que estão em fechamento hoje. Os mais antigos ficam de fora para não mandar mensagem fora de contexto.

## 9. Conferir no banco antes de começar (só leitura)

- `select tenant_id, key, enabled, daily_limit, pilot from post_sale_rules`
- Pesquisas dos últimos 30 dias por regra e status, com `skip_reason`
- Leads aceitos nos últimos 30 dias por etapa atual, com e sem pesquisa
- Modelos `pos_venda_apresentacao` por WABA e status em `meta_whatsapp_templates`
