# Supervisor: a equipe ao vivo (plano, 01/12/2026)

Reclamação do supervisor, trazida pela direção: ele precisa enxergar melhor os corretores dele e o que está
acontecendo agora. Quer acesso fácil a:
- a operação da equipe;
- os corretores;
- os leads que estão chegando;
- os leads sem contato;
- a temperatura dos leads em atendimento.

Pediu também avisos claros quando um corretor está com o WhatsApp desconectado e quando, por isso, os dados estão
desatualizados.

Complementa `2026-12-01-supervisor-visual-gestao.md`, sobre a versão completa do supervisor.

## 1. O que confunde hoje

| # | Problema | Onde |
|---|---|---|
| 1 | "Recebidos" tem quatro contas diferentes; "em atendimento" tem duas; "sem resposta" tem dois sentidos | ver detalhe abaixo da tabela |
| 2 | A queda do WhatsApp zera os números do corretor sem avisar. O corretor desconectado some do cartão. As mensagens antigas dele param de contar, porque a regra exige a conexão ativa agora | `essential-summary.ts`, `whatsapp-activity-query.ts` |
| 3 | Nenhuma tela diz que os dados podem estar desatualizados. "Nenhum corretor conectado agora." não explica o que deixa de funcionar | Início e perfil |
| 4 | Não há uma visão por corretor, ao vivo, no Início. A temperatura só aparece no perfil e conta a carteira inteira, não o que está em atendimento | Início, perfil |
| 5 | O Início da versão completa abre em "Todos os leads" e mistura as listas da supervisão. A tela de Leads abre em "Leads Empresa" | Painel x `/leads` |
| 6 | Erros de dado e de link (detalhe abaixo da tabela) | `essential-data.ts`, `attention.ts`, `team-duty-view.tsx` |
| 7 | "Minha equipe" tem um recorte diferente conforme a tela, e as contagens podem divergir (detalhe abaixo da tabela) | `supervisor-service.ts`, `teams-overview.ts` |

Detalhe do item 1, as contas diferentes para a mesma palavra:
- **"Recebidos"**:
  - entrada no dia, no app simples;
  - entrada na janela, com as listas;
  - distribuídos;
  - recebidas só de quem está com o WhatsApp conectado.
- **"Em atendimento"**: pela etapa do lead, ou por mensagem do cliente nas últimas 24 h.
- **"Sem resposta"**: primeiro contato atrasado, ou cliente esperando resposta.

Detalhe do item 6, os erros:
- "Esperando" no plantão fica sempre em 0. A consulta exige lead da equipe e lead sem corretor ao mesmo tempo.
- "Confirmados" no plantão conta gente de fora da equipe.
- "Ver plantão" leva a `/leads/distribuicao/plantao`, que o supervisor não pode abrir.
- "Recebendo" e "Disponível" seguem o status manual, sem a presença real nem o WhatsApp.

Detalhe do item 7, os três recortes de "Minha equipe":
- `getSupervisedBrokerIds` não filtra papel nem unidade.
- O app simples e o Controle filtram os dois.
- `getTeamDetail` filtra o papel, mas não a unidade.

## 2. Princípios

- **Uma palavra, uma conta, em todas as telas do supervisor.** Cada número leva um "como contamos" no hover ou na
  gaveta.
- **Corretor primeiro.** O supervisor pensa em pessoas, então a unidade da tela é o corretor.
- **Dado sem fonte não fica em silêncio.** Se o WhatsApp caiu, a tela diz desde quando e o que deixou de entrar.
- **Todo número abre a lista que ele conta.**

## 3. Definições fixas

| Número | Conta |
|---|---|
| Recebidos hoje | Leads que caíram para um corretor da equipe desde o início do expediente (`assignedAt`) |
| Sem primeiro contato | Lead com corretor, sem primeiro contato e passado do prazo (SLA da empresa) |
| Esperando resposta | O cliente escreveu e ninguém da empresa respondeu (o vigia "Ninguém fica sem resposta") |
| Em atendimento | Lead aberto com o corretor (Em atendimento até Em análise) |
| Temperatura | Quentes, mornos, frios e sem classificação **dos leads em atendimento** |

Todos começam em **Leads Empresa**. As listas da supervisão ficam no bloco próprio "Leads Listagem".

## 4. A tela: "Equipe ao vivo" no Início do supervisor

Vale nas duas versões, a completa e a simples. O desenho sai antes num artifact, para aprovação.

1. **Aviso do WhatsApp**, no topo, só quando há corretor desconectado. Texto: "3 corretores estão com o WhatsApp
   desconectado: Ana (desde 14:32), Bruno (desde ontem) e Carla. Enquanto isso, as conversas deles pelo celular não
   chegam ao CRM e os números deles podem estar desatualizados."
2. **Faixa de números**, com as definições da seção 3:
   - Recebidos hoje;
   - Sem primeiro contato;
   - Esperando resposta;
   - Em atendimento, com a barra de temperatura.
3. **Tabela por corretor**, no padrão de `/equipe`. Colunas:
   - Corretor;
   - WhatsApp (Conectado, ou "Desconectado há 2 h" em status com texto);
   - Plantão (De plantão confirmado, Escalado sem confirmar, Fora);
   - Recebidos hoje;
   - Sem primeiro contato;
   - Esperando resposta;
   - Em atendimento (quentes, mornos e frios);
   - Último contato com cliente.

   Corretor desconectado tem os números esmaecidos, com "desatualizado desde 14:32". A tabela abre ordenada por quem
   precisa de ação: desconectado, esperando resposta, sem primeiro contato.
4. **Gaveta do corretor**, ao clicar na linha: os leads dele ao vivo, separados em sem primeiro contato, esperando
   resposta e em atendimento por temperatura. Cada lead abre a conversa. Na gaveta, o aviso do WhatsApp aparece com o
   horário.
5. **"Precisa de você"** só com o que é da equipe e com links que o supervisor pode abrir.

### Avisos de dado desatualizado (fora do Início)

- **Perfil do corretor e conversa do lead:** "Os dados deste lead podem estar desatualizados: Ana está com o WhatsApp
  desconectado desde 14:32. Mensagens trocadas pelo celular depois disso não aparecem aqui."
- **Lista de leads e área Sem resposta:** marca na linha dos leads de corretor desconectado.

## 5. Fases

| Fase | O quê | Tela nova? |
|---|---|---|
| F1 | Correções de dado e de link (seção 1, item 6). Mesmo recorte de equipe em todas as telas. Início em Leads Empresa. A queda do WhatsApp para de apagar o histórico: mensagem já registrada continua contando. "Sem resposta" no Plantão da equipe vira "Sem primeiro contato" | Não |
| F2 | Equipe ao vivo (seção 4) e os avisos de WhatsApp desconectado em todas as telas do supervisor | Sim: artifact antes |
| F3 | Gaveta do corretor com temperatura dos leads em atendimento. Atalhos de cada número para a lista filtrada | Sim, no mesmo artifact da F2 |

## 6. Pontos a conferir antes da F2

- Se a conexão guarda a hora em que caiu, para o "desde 14:32". Sem isso, usar a última mensagem recebida pela
  conexão.
- Se avisar o corretor desconectado vira uma ação. Uma mensagem pelo número da empresa só sai com o OK da direção.
