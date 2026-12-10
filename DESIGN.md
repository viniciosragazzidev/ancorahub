---
name: AncoraHub — Conversa / Arc no cotador
description: Registro do sistema existente no corretor Lite e sua extensão de cotação, sem unificar as peles da plataforma.
colors:
  background: "#f7f7f9"
  surface: "#ffffff"
  surface-muted: "#f1f1f5"
  foreground: "#0b0b12"
  text-secondary: "#4b4b59"
  text-muted: "#666674"
  border: "rgb(16 16 40 / 0.08)"
  border-subtle: "rgb(16 16 40 / 0.05)"
  border-strong: "rgb(16 16 40 / 0.18)"
  accent: "#3b2dff"
  accent-strong: "#2a1fd1"
  accent-subtle: "rgb(59 45 255 / 0.1)"
  chat-action: "oklch(62% 0.2 255)"
  chat-action-text: "oklch(48% 0.2 258)"
  success: "#0f7a4d"
  warning: "#a15c00"
  danger: "#d4263a"
typography:
  body:
    fontFamily: "var(--font-jakarta-sans), ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
  label:
    fontFamily: "var(--font-jakarta-sans), ui-sans-serif, system-ui, sans-serif"
    fontSize: ".875rem"
    fontWeight: 500
    lineHeight: 1.4
  caption:
    fontFamily: "var(--font-jakarta-sans), ui-sans-serif, system-ui, sans-serif"
    fontSize: ".75rem"
rounded:
  control: "9999px"
  panel: "1.5rem"
  surface: "1.75rem"
  card: "1rem"
spacing:
  space-1: ".25rem"
  space-2: ".5rem"
  space-3: ".75rem"
  space-4: "1rem"
  space-5: "1.25rem"
  space-6: "1.5rem"
  space-8: "2rem"
components:
  button-primary:
    backgroundColor: "{colors.foreground}"
    textColor: "{colors.background}"
    rounded: "{rounded.control}"
    padding: "0 1rem"
    typography: "{typography.label}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.control}"
    padding: "0 1rem"
    typography: "{typography.label}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.text-secondary}"
    rounded: "{rounded.control}"
    padding: "0 1rem"
    typography: "{typography.label}"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.control}"
    padding: "0 .75rem"
  badge-info:
    backgroundColor: "{colors.accent-subtle}"
    textColor: "{colors.accent-strong}"
    rounded: "{rounded.control}"
    padding: "0 10px"
  card-default:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.card}"
    padding: "1.5rem"
---

# Design System: AncoraHub / Conversa / Arc

## Overview

**Creative North Star: "Conversa"**

Registro em scan mode do mundo já implementado: linguagem profissional, discreta e orientada à próxima ação. O cotador estende o repertório Conversa/Arc do corretor Lite com um formulário comercial e leitura progressiva dos resultados. Não estabelece uma nova direção visual.

Este arquivo descreve a implementação observada em 11/11/2026. O frontmatter registra somente o recorte claro de `.arc-venancor`, após os overrides Venancor em `src/components/arc/venancor-scope.css`, e os componentes compartilhados consumidos pelo cotador. Não é uma paleta global, nem autorização para importar `foundation.css` no `:root` da plataforma.

Autoridade normativa: [contrato UX](docs/ux/UX_REDESIGN_CONTRACT.md), [controle da etapa](docs/ux/UX_REDESIGN_CONTROL.md), [design system e exceções](docs/design-system.md) e [Conversa/Lite](docs/design-system/lite/LITE_CHAT_DESIGN_SYSTEM.md). O registro do piloto no controle não avança o gate global UX-M1.10. Em conflito, reconciliar este inventário com essas fontes e o código; não alterar contratos para acomodar uma captura.

| Papel / superfície | Limite deste registro |
| --- | --- |
| Corretor Lite, cotador `/cotacao` | Extensão Conversa/Arc, liberação exclusiva do piloto pelo servidor. |
| Diretor com `feature_director_lite_style` | Exceção aprovada, com `[data-skin="diretor"]` e overrides próprios. Não recebe automaticamente os valores do frontmatter. |
| Diretor sem a flag, gestor e supervisor no modo normal | Seguem o sistema e a etapa aplicáveis; este documento não os migra. |
| Super-admin, painel do piloto | Usa `src/components/ui/*` na pele administrativa existente. Não recebe a pele do corretor por compartilhar a feature. |

Evidência: `src/features/global-catalog/pilot/{catalog-workspace,plan-explorer,admin-panel}.tsx`, `src/components/arc/`, `src/components/ui/{card,sheet,select}.tsx`, `src/app/{layout.tsx,globals.css}`. Capturas sintéticas de perfil, resultados, comparação, condições e rede, desktop/mobile: `C:/Users/kyper/.codex/outputs/cotadorfm-2026-11-11/ui-pilot/`. Elas usam Arial na prévia; produção carrega Plus Jakarta Sans pelo shell. Não tratá-las como prova da tipografia final, de dados reais ou de liberação em produção.

**Key Characteristics:**

- Próxima decisão legível antes do detalhe comercial.
- Superfícies claras, controles em pílula e cor com função explícita.
- Componentes compartilhados e tokens restritos ao escopo correto.
- Pendências e indisponibilidade expressas por texto, além de cor.

## Colors

Neutros frios sustentam a leitura; índigo identifica seleção e o azul do chat identifica ações conversacionais no repertório existente.

### Primary

- `accent`, `accent-strong` e `accent-subtle`: controles Arc e selo informativo. O badge de identificação do piloto é informativo, não um estado de elegibilidade.
- `chat-action` e `chat-action-text`: ação e links no kit de chat; não substituem o preenchimento neutro do botão Arc primário usado em “Buscar planos”. A convivência dos dois azuis já está documentada em Conversa/Lite.

### Neutral

- `background`: canvas Venancor quando consumido; `.light-canvas` usa `surface`, conforme a implementação atual.
- `surface` e `surface-muted`: cartões/camadas e apoio/hover.
- `foreground`, `text-secondary` e `text-muted`: leitura principal, apoio e metadados.
- `border`, `border-subtle` e `border-strong`: agrupamento, separação interna e campos.

`success`, `warning` e `danger` comunicam revisão concluída, revisão necessária e incompatibilidade, sempre acompanhadas de nomes e motivos. Não reinterpretar a cor como permissão de exportação. As regras de liberação pertencem ao servidor e à documentação de domínio.

**The Scope Rule.** Aplicar o conjunto de tokens somente na superfície que já possui o escopo Arc correspondente; nunca usar a paleta do corretor como redefinição global de papéis.

## Typography

**Display Font:** Plus Jakarta Sans, fornecida por `--font-jakarta-sans` no shell.
**Body Font:** a mesma família, com os fallbacks declarados no frontmatter.

O repertório Arc contém a escala xs/sm/base/lg/xl/2xl/3xl, em `.75/.875/1/1.125/1.375/1.75/2.25rem`. Corpo e controles usam regular e medium; números comerciais usam algarismos tabulares. Campos no celular recebem `16px` no override compartilhado até `767px`, preservando leitura e evitando zoom automático.

O cotador atual usa utilitários Tailwind `text-3xl font-semibold` no h1, `text-xl` no título dos resultados e `text-2xl` no preço total. Esses valores locais não redefinem `--text-3xl` do Arc nem instituem uma nova escala ou peso para as próximas telas. Títulos e descrições de Card/Sheet seguem seus componentes compartilhados e a pele ativa.

O título abre diretamente com a tarefa, sem overline. Metadados de operadora dentro do resultado identificam o produto; não são uma licença para adicionar rótulos decorativos acima de todo título.

## Layout

O shell e a navegação existentes determinam a moldura. No Lite, o Início e o retorno conduzem a navegação; a lista lateral de conversas aparece no computador a partir de `1024px`, com coluna de `360px`. Esse padrão não se aplica ao painel administrativo por associação com o cotador.

O workspace usa `max-w-6xl`, centralizado, com `gap-6`, `px-4` e `sm:px-6`. Perfil e resultados estão em sequência. Modalidade, município e vidas vêm primeiro; refinamentos ficam em disclosure nativo. Grupos de formulário passam a duas colunas em `sm`; resultados a duas em `lg`; a comparação usa até três colunas em `sm`, empilhadas abaixo disso. São composições da rota, não novos tokens de layout.

Sheets reutilizam `src/components/ui/sheet.tsx`: largura limitada à viewport, painel de comparação mais largo e condições/rede com largura menor; conteúdo interno rola. O componente compartilhado transforma sheets laterais em tela cheia até `559px`. O código atual define limites específicos de `64rem` para comparação e `48rem` para exploração, sem institucionalizá-los como tamanhos globais.

## Elevation & Depth

A implementação combina separadores suaves com sombras discretas existentes. Botões Arc primários/contornados podem usar a sombra resting no hover. O Card compartilhado padrão usado no cotador tem borda e `shadow-none`; ele não herda automaticamente a receita de cartão sem borda de outras superfícies Arc. Sheets usam a sombra de diálogo do componente compartilhado. Os valores extraídos ficam no sidecar, sem inventar um novo nível de elevação.

Movimento pertence aos componentes existentes: feedback de cor/foco e transições de sheets respeitam reduced motion. Esta extensão não criou uma gramática de animação, nem exige animar disclosures ou resultados.

## Shapes

Controles Arc são pílulas; painéis e superfícies têm cantos amplos com os tokens registrados. Card padrão usa o raio compartilhado de card, enquanto sheets usam o de panel. O textarea compartilhado usa cantos próprios para não recortar texto, em vez de forçar a silhueta de pílula. Preservar essas diferenças funcionais; não transformar o raio de uma rota em regra da plataforma inteira.

## Components

### Buttons

Arc Button fornece primary, secondary, ghost e danger. No cotador, o primário neutro executa a busca; secundários abrem condições, comparação e exportação quando permitida; ghost reduz o peso de ações auxiliares. Altura média e pequena no escopo Lite são `2.75rem`. O primário responde por opacidade, secondary/ghost por preenchimento suave; teclado mantém foco visível. Loading usa a API existente e mantém a intenção da ação identificável.

### Inputs / Fields

Arc Input fornece label, descrição/erro, borda forte e foco por mudança da borda, sem halo. O AppSelect compartilhado fornece seleção; não recriar um select local com outra altura ou pele. Label visível, teclado adequado para idade/orçamento e estados obrigatórios permanecem junto do campo. Não canonizar a prévia Arial como fonte do produto.

### Chips / Badges

Arc Badge usa texto compacto medium e forma de pílula. Info identifica o piloto; success/warning/danger nomeiam o estado do produto. O selo “Vinicios Ragazzi” permanece no cabeçalho do piloto; não é uma nova marca nem um requisito de todos os cabeçalhos.

### Cards / Containers

Card/CardHeader/CardContent compartilhados agrupam perfil e alternativas independentes. Cada resultado prioriza nome, atributos essenciais e total mensal; valores por vida e motivos ficam sob demanda. Não transformar todo par de dados de uma condição em um cartão.

### Navigation / Sheets

O cotador não adiciona uma navegação paralela ao Lite. Condições e rede são visões do mesmo produto dentro do Sheet, alternadas por botões com `aria-pressed`; comparação é uma camada contextual. Título, descrição, fechamento e retorno de foco pertencem ao componente de diálogo. O painel Super-admin mantém seus controles compartilhados próprios.

### Disclosure comercial

Resumo primeiro; idades/preço por vida, restrições, regras, atributos da fonte e dados da unidade são revelados no contexto. Vazio, carregamento, erro com tentativa novamente e ausência de resultados têm mensagens explícitas. Pendências precedem a formalização; a interface explica o bloqueio de PDF/envio sem fingir que a aparência do botão autoriza uma operação. O bloqueio efetivo é validado no servidor.

**The Next Decision Rule.** Mostrar primeiro o que permite escolher o próximo passo; revelar informação densa perto do plano, condição ou unidade a que pertence.

## Do's and Don'ts

### Do:

- **Do** reutilizar Arc Button/Input/Badge e Card/AppSelect/Sheet compartilhados com seus tokens e escopos existentes.
- **Do** apresentar preço total e valores por vida com números tabulares, estados nomeados e motivos consultáveis.
- **Do** manter leitura em tela estreita, foco de teclado, campos legíveis e reduced motion nos componentes existentes.
- **Do** consultar contrato, controle da etapa e a exceção do papel antes de estender uma superfície.

### Don't:

- **Don't** aplicar a pele do corretor ao gestor, Super-admin ou Diretor sem sua exceção aprovada.
- **Don't** inventar tokens, primitives, fontes, rampas cromáticas ou animações para preencher este inventário.
- **Don't** adicionar overline decorativo acima do título da tarefa ou usar cor como substituto do estado textual.
- **Don't** tratar dados sintéticos, Arial da fixture ou pesos locais da rota como novas decisões globais de identidade.

---

<!-- Brief do craft (diego3g/craft). As seções acima seguem o formato da skill impeccable e registram os tokens do cotador; as seções abaixo são o brief que todo pedido de design lê primeiro. Se este brief e o código discordarem, o código vale até o Vinicios decidir; o conflito vai para "Open questions". -->

## Product

AncoraHub é o CRM da Âncora Saúde para corretoras de plano de saúde. Ele cobre captação, distribuição, atendimento, cotação, documentação, venda e pós-venda. Contexto completo: [PRODUCT.md](PRODUCT.md).

Quem usa:
- **corretores**, o dia inteiro, no celular durante o plantão e no computador durante o atendimento;
- **diretores**, que configuram a operação e decidem onde intervir;
- **gestores** e **supervisores**, que acompanham exceções e capacidade;
- **super-admins**, que cuidam da plataforma.

Tarefa principal da tela mais usada: no Início do corretor, ver a próxima ação e resolvê-la em um toque (aceitar o lead, responder, registrar o retorno). A direção é operar o CRM conversando com a Sasá, por voz ou texto, sem formulário.

## Audience and voice

- **Quem lê:** corretores e diretores, que não são técnicos.
- **Língua:** só português do Brasil. Datas no formato 14/11, horas 18h30, dinheiro R$ 450,00.
- **Tom:** direto, curto e orientado à próxima ação. A tela abre dizendo o que fazer agora, numa frase.
- **Assistente:** se chama Sasá (o nome Jack não é mais usado). Mascote da marca: Capitão Âncora ([MASCOTE.md](docs/design-system/MASCOTE.md)).
- **Nunca culpa:** o prazo aparece como informação ("responda em 4:56"), não como ameaça. Erro diz a causa, o que continua valendo e oferece "Tentar de novo" ([FEEDBACK.md](docs/design-system/FEEDBACK.md)).

## Mood

**Palavras:** enxuto, calmo, confiável.

**Nunca parecer:**
- formulário longo;
- grade de cartões grandes no lugar de tabela;
- painel genérico cheio de dados;
- sombra pesada;
- mais de uma cor cromática no mesmo componente;
- rótulo ou overline acima do título;
- confete ou celebração de volume no uso diário;
- mascote triste ou tom de culpa.

## Brand

- **Fonte do design system:** `docs/design-system/lite/LITE_CHAT_DESIGN_SYSTEM.md` ("Conversa", modo Lite), com os tokens em `src/components/arc/venancor-scope.css`, `src/components/arc/foundation.css` e `src/components/chat/*`.
- **Por que o Lite:** desde 20/11/2026 ele é a única versão da interface. O diretor também está nele, com `[data-skin="diretor"]`.
- **Regras gerais:** [docs/design-system.md](docs/design-system.md), [FEEDBACK.md](docs/design-system/FEEDBACK.md) e a densidade descrita no CLAUDE.md.
- **Cores:**
  - neutros frios, canvas `#f7f7f9` e superfície `#ffffff`;
  - azul de ação do chat `oklch(62% .2 255)` para a ação primária;
  - índigo `#3b2dff` para seleção nos controles Arc;
  - status success `#0f7a4d`, warning `#a15c00` e danger `#d4263a`.
- **Tipografia:** Inter só nos pesos 400 e 500, escala 12/14/16/18/22/28/36 e números tabulares (desde 21/11/2026).
- **Forma:** controles em pílula; painel com raio de 1.5rem; alvo de toque mínimo de 44px.
- **Marca:** identidade oceânica e discreta. A cor-base da sidebar atual permanece. O Capitão Âncora (DEC-189) aparece no splash, no ícone do PWA e na celebração de venda.

## References

- **Jubayer / Ingot UI** ([análise](docs/design-system/referencias/jubayer6910.md), skill `.claude/skills/interface-enxuta`):
  - levar: o detalhe aparece sob demanda (hover card para olhar, drawer para editar, menu `⋯` para ações raras); abas com contagem antes dos filtros; rodapé com os totais reais; uma ação primária por tela;
  - evitar: tokens e cores dele que não cabem nos nossos.
- **Accordee** ([análise](docs/design-system/referencias/accordee.md)):
  - levar: Home e Inbox, lista densa de uma linha com hora em `tabular-nums`, ficha em duas colunas, Inter e o modo escuro verificado;
  - evitar: grade de cartões em `/tasks`, porque aqui a regra é tabela.
- **Duolingo** (modelo de feedback, [FEEDBACK.md](docs/design-system/FEEDBACK.md)):
  - levar: níveis de 0 a 3, camadas em ritmo fixo, mascote com humor e celebração rara e verificada;
  - evitar: culpa, celebrar volume e confete no modo normal.
- **Arc UI / Venancor** (`src/components/arc`):
  - levar: componentes base (Button, Input, Badge) e o escopo `.arc-venancor`;
  - evitar: importar `foundation.css` no `:root`.

## Constraints

- **Telas:** celular primeiro, no plantão, e computador a partir de 1024px, com lista de 360px.
- **Tema:** claro e escuro (o escuro ainda não foi validado tela a tela, gap G2).
- **Acessibilidade:** contraste AA, foco visível no teclado, zoom de 200% e `prefers-reduced-motion`.
- **Feedback:** níveis de 0 a 3. Ação frequente não tem som nem celebração. Som e vibração só via `useFeedback`. Sucesso só depois que o servidor confirma.
- **Densidade:** lista de entidades é uma tabela (`DataTable` + `SectionCardHeader`); a linha abre um `Sheet`; ações secundárias ficam em dropdown; adicionar itens é busca + "+" (`SearchAddList`).
- **Navegação do corretor:** Início + voltar, sem sidebar nem barra de abas. Menu "Mais" em bottom sheet.
- **Componentes:** usar os compartilhados (`src/components/ui`, `src/components/arc`, `src/components/chat`), nunca recriar por página.
- **Fluxos do corretor:** precisam ser testáveis em `/dev/laboratorio`.

## Decisions log

- 2026-10-09: design system "Conversa" no modo Lite do corretor. Por quê: próxima ação primeiro, conversa em vez de formulário.
- 2026-11-14: feedback no padrão Duolingo vira regra do app inteiro, começando pelo Lite. Por quê: resposta consistente, sem culpa.
- 2026-11-18: Capitão Âncora aprovado como mascote oficial (DEC-189).
- 2026-11-19: a Sasá opera o CRM por voz ou texto; fim dos formulários; botão flutuante de segurar e falar. Por quê: menos atrito para o corretor.
- 2026-11-20: o Lite é a única versão da interface; o modo normal não recebe mais trabalho. Por quê: é a versão que o Vinicios usa.
- 2026-11-20: interface enxuta segundo a referência Jubayer. Por quê: CRM "organizado, clean, intuitivo".
- 2026-11-21: Inter substitui Plus Jakarta Sans no Lite; a Home e a Inbox seguem a referência Accordee.
- 2026-11-22: brief do craft acrescentado a este arquivo, mantendo o registro da impeccable acima. Por quê: as duas skills leem o `DESIGN.md`.
- 2026-11-22: brief aprovado pelo Vinicios, inclusive a lista "Nunca parecer".
- 2026-11-22: CLAUDE.md e AGENTS.md passam a apontar para o design system do Lite. Por quê: o Lite é a única versão.
- 2026-11-22: partes antigas do `docs/design-system.md` (sistema "Dub") marcadas como descontinuadas; continuam valendo Product Density, assets contextuais, feedback e superfícies de marca.
- 2026-11-22: Call Âncora do corretor (`/call-ancora`) refeito com o craft. "Com interesse" é a única ação primária depois da ligação (`LiteActionButton`); "Sem interesse" fica secundário; caixa postal, não atendeu e número errado ficam discretos. Por quê: é o resultado que vira lead, e os outros são frequentes e de menor peso.
- 2026-11-22: no Call Âncora, ações raras vão para menus `⋯`: caixa postal durante a ligação, correção da classificação, pausar, encerrar e lista de teste. Por quê: só o essencial fica fixo na tela.
- 2026-11-22: importação do design system para uma ferramenta de design recusada por ora. Por quê: não há Paper, pen.dev nem Figma configurado; o craft desenha em HTML a partir dos tokens do código.
- 2026-12-01: IA › Agentes ganha a aba "Anúncios e filas" (seletor segmentado abaixo do título): tabela de anúncios e filas, clique abre gaveta com "Vale para" (anúncio, conjunto, campanha), "Quem chega por aqui vai para" e o agente de cada função. A gaveta mostra "Quem decide" com a ordem anúncio, conjunto, campanha, fila, padrão. Por quê: escolher o agente por anúncio ou por fila sem esconder qual regra vale.
- 2026-12-02: Plantões do supervisor (`/equipe/plantao`) e do gestor (`/equipe/plantoes`) viram uma semana de segunda a sexta, 1:1 com o artifact "Plantões · Supervisor e gestor". Cada plantão mostra só uma linha de situação ("2 de 4 confirmaram") e, no máximo, um selo de cor ("1 falta" ou "Todos confirmados"); a sheet lista cada corretor com Presença confirmada, Aguardando, Faltou, Na escala, Convite pendente ou Pausado. Só leitura. Por quê: ver de relance quem veio e quem faltou, sem as ações do diretor.
- 2026-12-02: "Aceito" na escala = já entrou (tem conta); quem ainda não aceitou o convite aparece como "Convite pendente". Por quê: o sistema não tem aceite da escala; presença e falta só existem no dia.
- 2026-12-03: "Registrar venda" do corretor vira "Nova Solicitação" (comissão ou adiantamento), 1:1 com o artifact "ERP · Solicitação de comissão e adiantamento". O corretor marca o lead (ou não), sobe proposta e comprovante em PDF e a Sasá preenche; supervisor, financeiro e gerente decidem num painel lateral sobre a tabela da fila; o financeiro vê os pagamentos por dia com o relatório para a empresa de pagamento. A venda só é registrada na aprovação final. Por quê: o corretor não preenche formulário e cada aprovação fica com quem decide, com motivo escrito quando devolve.
- 2026-12-03: cargos enxutos. Plantão, Financeiro e Adm são cargos do mesmo tipo do Diretor (não um Diretor com cargo personalizado). Financeiro e Adm ganham início próprio, 1:1 com o artifact "ERP · Início do Financeiro e da Adm": cartões só com o que aprovam, pagam ou conferem, e menu com Início, Adiantamentos e Comissões (Financeiro) ou Início, Autorizações e Conferência do ERP (Adm). O Gestor mantém o menu de hoje e ganha "Aprovação de pagamentos". Por quê: cada pessoa vê só o que decide.
- 2026-12-03: correção do diretor. O Financeiro não tem tela, estilo nem menu próprios: usa o menu lateral e as telas do diretor, só com Comercial e as abas da área Financeiro que servem a ele (Lançamentos, Comissões, Solicitações, Pagamentos, Adiantamentos), e começa nas Solicitações. Por quê: um componente só para todos; a tela própria ficou vazia e diferente do resto.
- 2026-12-03: cargo Gerente Financeiro, de perfil diretor e acima do Financeiro: tudo de gestão da empresa (início, relatórios, conversas, leads, plantões, comercial com financeiro, equipe e autorizações) e nada da parte técnica (filas, marketing, IA, integrações, WhatsApp, importações, cargos). Ele é a etapa "Gerente financeiro" da autorização das solicitações. Por quê: o diretor quer alguém que gerencie a empresa sem mexer na configuração.
- 2026-12-03: o Financeiro cria e aprova sozinho o lançamento que nasce de uma solicitação aprovada (exceção à regra das duas pessoas, `assertIndependentReview`), assim como o Gerente Financeiro e o diretor. O lançamento sai aprovado e segue para repasse e baixa. Continuam valendo: quem recebe não aprova, comprovante obrigatório, nada pago duas vezes e auditoria de quem aprovou. A conferência da Adm fica opcional ("Pedir conferência da Adm", com motivo) e vira obrigatória quando uma regra da gaveta "Conferência obrigatória" (Adiantamentos) bate: valor acima de X, tipo, operadora, unidade, adiantamento fora da regra ou com exceção. Aí o botão vira "Enviar para conferência", o "!" diz a regra e o servidor bloqueia a aprovação direta. As regras são do diretor e do Gerente Financeiro. Por quê: o Financeiro não pode parar esperando a Adm em todo pagamento, e o diretor decide onde a segunda pessoa é obrigatória.
- 2026-12-04: simplificação do Financeiro, pedido do diretor. O Financeiro, o Gerente Financeiro e o diretor fazem tudo sozinhos no ERP: aprovam qualquer lançamento (inclusive parcelas do cronograma), aprovam, pagam e confirmam repasses e baixas. O comprovante é exigido só na baixa (pagamento), não para aprovar. A Adm só entra quando uma regra de Conferência obrigatória bate (aí o Financeiro não aprova) e deixa de ser barrada pelo cargo. A mesma venda não paga a comissão do corretor duas vezes: ou pela solicitação, ou pelo cronograma. O fechamento de período continua com duas pessoas. Por quê: o Financeiro parava em "aguardando outra pessoa" em todo passo.
- 2026-12-04: sem item "Autorizações" no Financeiro do diretor. O pedido de autorização mora na área dele: comissão em Comissões, adiantamento em Adiantamentos, numa aba "Autorização" (seções por URL, `?secao=autorizacao`), com o número de pedidos no item do menu. Links e avisos antigos de /autorizacoes levam o diretor e o Gerente Financeiro para a aba certa; a Adm e o gestor seguem com a fila no menu deles. Por quê: a rota solta não dizia do que era a autorização.
- 2026-12-07: tela "Treinar a IA" (/ia/treinar), artifact "IA · Treinar a IA" aprovado. Diretor e gestor revisam as mudanças de etapa da IA numa tabela (Para revisar e Revisados, com a taxa de acerto de 30 dias) e numa gaveta com o que a IA fez, os trechos, a segunda leitura e Certo ou Errado (motivo, etapa certa, voltar o lead). Depois de salvar, abre o próximo caso. Certo/Errado usa o segmentado neutro das abas, não o índigo, para a gaveta ter uma única cor forte (o azul de "Salvar revisão"). Por quê: a IA estava marcando venda quando o cliente falava do plano atual, e cada revisão vira exemplo na leitura seguinte.
- 2026-12-07: "Treinar a IA" também dentro da conversa. Ícone no topo (com ponto quando a última mudança da IA não foi revisada), aviso "A IA moveu para X · Revisar" no meio das mensagens e a revisão no lugar do perfil (gaveta no celular, no menu ⋯). O caso só é criado quando alguém abre a revisão. Por quê: quem lê a conversa é quem melhor julga a decisão, sem ir para outra tela.
- 2026-12-10: conectar WhatsApp vira fluxo guiado (`ConnectFlow`), 1:1 com o artifact "Conectar WhatsApp: novo fluxo": abertura, como funciona (3 partes), 4 passos com a tela do WhatsApp (Android ou iPhone) e a pergunta da Sasá antes de gerar o código ou o QR. Por quê: o código vence em 2 min 40 s; gerar só quando a pessoa entendeu o caminho evita código vencido.
- 2026-12-10: Prospecção (/marketing/prospeccao) desenhada no artifact "Marketing · Prospecção", aguardando aprovação. Só diretor e gestor veem; o corretor recebe a empresa interessada como lead na fila dele. Lista de prospecções em tabela, com "Nova prospecção" como única ação azul. A gaveta "Nova prospecção" parte de uma frase e a Sasá preenche ramos, bairros, tamanho, "só quem pode contratar plano PME" e limite de créditos, mostrando a previsão de empresas e custo antes de buscar. A tela da prospecção tem 4 números e as abas Para aprovar, Em conversa, Interessadas e Encerradas; a tabela mostra nota, vidas estimadas, situação para plano PME e contato, com aprovação em lote. A gaveta da empresa mostra o motivo, os dados de plano PME (CNPJ, porte, vidas, quem decide, plano hoje, contratando), o contato, a primeira mensagem da Sasá e as fontes, com "Aprovar abordagem". Por quê: ninguém é abordado sem aprovação de quem responde pela empresa, e a Sasá sempre se apresenta como assistente da Âncora.

## Open questions

- O frontmatter e as seções da impeccable acima descrevem só o cotador, em 11/11/2026, e ainda citam Plus Jakarta Sans. O Lite usa Inter desde 21/11. Atualizar com `impeccable document` (que também regera `.impeccable/design.json`)?
- Gap G1: convivem dois azuis, o de ação do chat e o índigo dos controles Arc. Unificar ou manter?
- Gap G2: o tema escuro do Lite ainda não foi validado tela a tela.
