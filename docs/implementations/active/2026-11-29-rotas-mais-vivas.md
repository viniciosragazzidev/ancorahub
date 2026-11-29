# Rotas mais vivas: cor, gráficos e microinterações (plano, 29/11/2026)

Pedido: "identifique coisas legais (ícones, áreas coloridas, etc) das imagens e crie um plano para deixar as nossas rotas mais legais,
interessantes, divertidas e diferenciadas", com a skill de microinterações (microinteractions.dev) em todas as rotas.

Referências: Tessera (dashboard de trabalho), Fintrack (finanças), Fulcrum (ativação com agente) e os cartões de energia do
@nizamdesign (Solar, Bomba de calor, Bateria, Carregador, Preço da rede, Autossuficiência).

As referências são escuras; nós seguimos claros (Direção limpa). O que levamos é a gramática, não o tema.

## 1. O que vale copiar das referências

### Cartões de número (energia, Fintrack)
- Número grande com a unidade menor ao lado ("1.9 kW", "62 %"): número 36px, unidade 18px em `--text-secondary`.
- Selo de variação colado no número, com fundo tingido da própria cor ("↑ 0.5 kW" verde claro sobre verde 10%).
- Uma linha de contexto embaixo, curta e concreta ("Pico 3.1 kW às 13:05", "Carregando 00:00 a 03:00, pronto às 07:00").
- Gráfico à direita do número, dentro do cartão, com:
  - marcador de agora (bolinha branca com anel e linha vertical);
  - projeção pontilhada do que falta do dia;
  - faixa ou linha de referência com rótulo dentro do gráfico ("meta", "média", "reserva", "barato");
  - rótulo só no ponto que importa (pico, último valor), nunca em todos.
- Cabeçalho do cartão: ícone colorido + nome à esquerda; período e unidade ("Hoje · leads") + chevron à direita, levando ao detalhe.
- Uma cor por cartão: ícone, linha e área do gráfico na mesma família. Cartões vizinhos com cores diferentes.

### Ícones e áreas coloridas (Tessera, Fintrack, Fulcrum)
- Ícone em quadradinho colorido (tile 28 a 32px, raio 8px, fundo da cor a 12%, ícone na cor cheia): Fintrack "Cards & Bank", "Savings".
- Ícone colorido direto no cabeçalho do cartão (Tessera: documento azul, maleta vermelha, pessoas violeta).
- Lista "Upcoming" com tile colorido por tipo de evento.
- Cartão de IA com degradê sutil no fundo e um CTA claro ("Your week, summarized" + "Generate recap" + "Later").
- Faixa de capa em degradê no perfil (Tessera) com avatar sobreposto e selo "Online".

### Gráficos com personalidade
- Barras com fundo hachurado (listras finas) onde a barra ainda não chegou, linha tracejada de meta e balão "↑ 12%" sobre a barra destacada (Tessera).
- Matriz de pontos ("dot matrix") no lugar de barras sólidas: Fintrack (saldo) e Fulcrum (progresso diário).
- Barra segmentada com legenda (Logged, Planned, Free) para capacidade.
- Anéis de progresso pequenos com número no centro (Tessera, Workload: 2, 1, 3, 4).

### Pequenos sinais de vida
- Pílula "Ao vivo" com ponto pulsando e "Atualizado agora" ao lado.
- Pilha de avatares (até 3 + "+2").
- Chips de sugestão do agente com ícone colorido ("Sugira um fluxo", "Crie um segmento").
- Tabelas com pílula de status com ponto ("● Rodando", "● Ativo").

## 2. Onde entra no AncoraHub

| Rota | O que muda |
|---|---|
| Painel (`/dashboard`) | Os 4 números do topo viram cartões de energia: Entraram (azul), Qualificados (violeta), Distribuídos (verde-água), Vendas (âmbar). Gráfico por hora com marcador de agora, projeção pontilhada até o fim do expediente e linha de meta. Plantões agora com anéis (confirmados de X). |
| Distribuição › Resumo | Entradas por turno com faixa "horário quente" sombreada e rótulo de pico. Fila sem corretor com selo de variação. |
| Página do plantão | Anel de confirmados; "Recebendo agora" com ponto pulsando; barra segmentada atendidos, esperando e livres. |
| Leads (kanban) | Tile colorido por etapa no cabeçalho da coluna; previsão do mês com dot matrix. |
| Conversas | Pílula "Ao vivo" e pilha de avatares de quem está online na fila. |
| Comercial e Financeiro | Cartões de número no estilo Fintrack com dot matrix (vendas do mês) e barra de meta com a cor da área. |
| Equipe › perfil do membro | Capa em degradê suave, avatar sobreposto, selo "Online", tiles "Na equipe desde" e "Plantão hoje", "Próximos" com tile por tipo (plantão, reunião, meta). |
| Crescimento › IA | Cartão "Sua semana, resumida" com degradê e "Gerar resumo"; chips de sugestão com ícone colorido; execuções com pílula de status com ponto. |
| Crescimento › Campanhas | Progresso diário em dot matrix e tabela de atribuição (origem, leads, % do total, vendas) no estilo Fulcrum. |
| Menu lateral | Ícone de cada grupo ganha a cor do grupo só quando ativo (hoje é azul de ação para todos). |

## 3. Microinterações (skill instalada: `microinteractions`)

Catálogo de microinteractions.dev e onde cada uma entra:

| # | Interação | Onde |
|---|---|---|
| 1 | Text swap button | `LiteActionButton`: "Salvar" troca para "Salvo" sem mudar a largura (já é regra do FEEDBACK.md) |
| 2 | Hold to confirm | Ações destrutivas: excluir plantão, encerrar escala, arquivar lead, remover membro |
| 3 | Drag to reorder | Ordem da fila do plantão, perguntas do Fluxo de atendimento, etapas do funil |
| 4 | Chevron morph | Linhas clicáveis e links "Ver todas", "Resolver fila", chevron dos cartões de número |
| 6 | Tab indicator | Controles segmentados (Hoje, 7 dias, 30 dias; filtros de fila) |
| 10 | Gooey radio group | Escolhas curtas: corte de leads (incluindo Personalizado), temperatura |
| 11 | Edge-aware tooltip | Sliders: limite de leads por corretor, minutos de SLA, pulos permitidos |
| 12 | Drag to select | Seleção em lote na tabela de leads |
| 13 | Resize handle | Colunas de /conversas (lista, conversa, ficha do lead) |

Ficam de fora: 5 (sublinhado de link, não usamos links sublinhados), 7 (não temos carrossel), 8 (FAQ), 9 (tick rail, só se a ficha do lead ficar longa).

Regras: tudo pelo `useFeedback` e pelos níveis do FEEDBACK.md (ação frequente sem som nem celebração), respeitando
`prefers-reduced-motion`, o kill-switch e os interruptores do usuário. Cada interação entra como componente compartilhado em
`src/components/lite/` (nunca copiado por página), com a licença MIT do autor (Juan Di Nella) preservada.

## 4. Decisões que precisam do seu OK antes do código

O design system de hoje proíbe parte disso. Cada item abaixo muda uma regra do Lite:

1. **Paleta de categorias.** Seis tons novos (azul, violeta, verde-água, âmbar, rosa, laranja) em oklch, só para ícone em tile,
   linha e área de gráfico. Continua valendo "uma cor cromática por componente": cada cartão escolhe um tom.
   Hoje a regra só permite o azul de ação, o índigo de seleção e as cores de status.
2. **Degradê** só em dois lugares: capa do perfil e cartão de resumo da IA. Hoje não há degradê no Lite.
3. **Hachurado e dot matrix** como estilos de gráfico oficiais (entram no padrão de gráficos do design system).
4. **Pílula "Ao vivo" pulsando**: movimento contínuo, desligado com reduced-motion e com o kill-switch.

Sem o OK desses quatro, dá para fazer só a parte que cabe nas regras atuais: números com unidade e selo de variação, marcador de agora,
projeção pontilhada, linha de meta, anéis de progresso, pilha de avatares, chips com ícone neutro e as microinterações.

## 5. Ordem sugerida

1. Artifact "Componentes vivos": cartão de número com gráfico, tile colorido, anel, dot matrix, barra hachurada, pílula ao vivo,
   capa de perfil, cartão de resumo da IA; cada um em claro, com e sem reduced-motion.
2. Tokens novos (se aprovados) em `venancor-scope.css` e `director-skin.css`, com a regra escrita no `LITE_CHAT_DESIGN_SYSTEM.md`.
3. Componentes compartilhados em `src/components/lite/` (`LiveStatCard`, `IconTile`, `ProgressRing`, `DotMatrixChart`, `LivePill`, e as microinterações).
4. Aplicar rota por rota na ordem da tabela da seção 2, cada uma com artifact aprovado e código 1:1.
