# Refino do grupo Crescimento (29/11/2026)

Pedido: "Planeje, e faça o refino de todas as rotas da aba crescimento, com artefacts e tudo".

Direção: a mesma do resto da gestão (`docs/design-system/lite/DIRECAO-LIMPA.md`): fundo branco, cartões sem sombra, borda fraca,
só o essencial fixo, detalhe em gaveta (igual à gaveta do lead em /leads) ou menu. Cada lote: artifact primeiro, depois código 1:1
no caminho Lite (CSS module novo, marcação nova ligada aos dados reais), conferido lado a lado em 1440x900 e 375x812.

## Lotes

| Lote | Rotas | Branch |
|---|---|---|
| 1. IA: início e acompanhamento | `/ia`, `/qualificacao/leads`, `/ia/alertas`, `/ia/execucoes`, `/ia/perguntas` | `feat/crescimento-ia-acompanhar` |
| 2. IA: configurar | `/qualificacao` (comportamento, permissões, follow-up, conectividade, simulador), `/qualificacao/turbo`, `/qualificacao/recuperacao` | `feat/crescimento-ia-configurar` |
| 3. IA: ensinar | `/atendimento/situacoes`, `/atendimento/mensagens`, `/atendimento/fluxo`, `/fluxos-whatsapp`, `/ferramentas/materiais-operadoras` | `feat/crescimento-ia-ensinar` |
| 4. Marketing | `/marketing/campanhas`, `/marketing/importacoes`, `/marketing/links` | `feat/crescimento-marketing` |

## Regras de cada lote

- Nada some da tela sem ir para gaveta ou menu: toda informação e ação de hoje continua acessível.
- Sem abas horizontais que repetem o menu lateral (o painel do Crescimento já lista cada página).
- Um CTA primário por tela (azul de ação); o resto neutro.
- Estados: carregando, vazio, erro com "Tentar de novo", e lista longa (paginação ou ScrollArea).
- Feedback pelo `docs/design-system/FEEDBACK.md` (`LiteActionButton` nas ações).
- O que não puder ficar igual ao artifact é dito antes do push.
