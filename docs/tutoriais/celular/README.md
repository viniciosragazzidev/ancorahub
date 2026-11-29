# Tutorial em vídeo: Âncora CRM no celular

Pasta de apoio para o vídeo (17/11/2026): os prints de cada cena, em tamanho de celular, e a análise do roteiro
comparado com o app de hoje. **O roteiro corrigido, com o arquivo de print de cada cena, está em `ROTEIRO.md`.**

## Como os prints foram feitos

- **Onde:** cópia local do CRM ligada ao banco de **teste**, com um corretor fictício ("Teste broker-a1") e um
  cliente fictício ("Cliente sintético A1"). Nenhum dado de cliente real aparece.
- **Tamanho:** iPhone 13 (390 × 844 pontos, 3×) = 1170 × 2532 px, vertical, bom para 9:16.
- **Roteiro de conexão do WhatsApp (ep3-04 a ep3-14):** a tela real do roteiro, com a conexão simulada pelo
  protótipo `/dev/roteiro-presenca` (o banco de teste não tem servidor de WhatsApp).
- **Atendimento completo (atend-…):** lead fictício "Carlos Teixeira" criado no banco de teste com a mesma
  estrutura de um lead real (anúncio, qualificação pela IA, aceite, sugestão). A imagem do anúncio não aparece porque
  o teste não busca criativos na Meta.
- **Dia de plantão (ep5-…):** telas reais do laboratório de fluxos (`/dev/laboratorio`), servidor simulado, com a
  corretora fictícia "Ana" e a cliente fictícia "Carla Mendes". A animação de presença confirmada não entrou no print.
- **WhatsApp conectado (ep3-15):** única tela tirada da produção, da conta do Vinicios, porque só ali existe uma
  conexão ativa. Ela não mostra nenhum dado de cliente. Resolução menor (353 × 763).
- **Diferenças do ambiente de teste:**
  - a Cotação está "de folga" (em pausa) no teste; na produção ela está ligada (conferido em 17/11);
  - "Meu financeiro" mostra R$ 945,00 de dado fictício;
  - o menu Mais mostra o e-mail fictício do corretor de teste.
- O menu Mais do teste não mostra o seletor **Disponível / Pausado** e traz itens do financeiro (Adiantamentos,
  Indicações, Metas, Incentivos, Modo TV). Conferir na produção antes de gravar o Ep. 4.
- Os prints ficam em `prints/`, nomeados por episódio e cena (`ep2-03-aba-novos.png`). Índice abaixo.

## Índice dos prints (71)

Os nomes `ep1-…` a `ep4-…` seguem a numeração antiga dos episódios; a cena de cada um no roteiro novo está em
`ROTEIRO.md`.

| Arquivo | Cena | O que mostra |
|---|---|---|
| `ep1-01-inicio` | Ep. 1, 0–15 s | Início com Ações rápidas e Primeiros passos |
| `ep1-02-fila` | Ep. 1, 15–30 s | Fila (o roteiro chama de Leads): abas e busca |
| `ep1-03-mais-aberto` | Ep. 1, 30–45 s | Menu Mais aberto pelas iniciais: Minha carteira no topo |
| `ep1-04-minha-carteira` | Ep. 1, 30–45 s | Minha carteira (título Clientes), vazia |
| `ep1-05-plantoes` | Ep. 1, 45–60 s | Plantões |
| `ep1-06-agenda` | Ep. 1, 45–60 s | Agenda, sem nada marcado |
| `ep1-07-desempenho` | Ep. 1, 60–75 s | Desempenho dos últimos 7 dias |
| `ep1-08-cotacao` | Ep. 1, 60–75 s | Cotação (em pausa no teste) |
| `ep1-09-mais-opcoes` | Ep. 1, 75–90 s | Mais: Notificações, Configurações |
| `ep2-01-fila` | Ep. 2, 0–15 s | Fila aberta |
| `ep2-02-busca-sem-resultado` | Ep. 2, 15–30 s | Busca com "exemplo", sem resultado |
| `ep2-03-aba-novos` | Ep. 2, 30–45 s | Aba Novos (vazia) |
| `ep2-04-aba-atendendo` | Ep. 2, 30–45 s | Aba Atendendo com o cliente fictício |
| `ep2-05-aba-retornos` | Ep. 2, 30–45 s | Aba Retornos (vazia) |
| `ep2-06-atendimento-aberto` | Ep. 2, 45–75 s | Atendimento aberto: WhatsApp, Ligar, Etapa |
| `ep3-01-mais-configuracoes` | Ep. 3, 0–15 s | Mais: Configurações |
| `ep3-02-configuracoes` | Ep. 3, 0–15 s | Configurações: WhatsApp pessoal |
| `ep3-03-whatsapp-nao-conectado` | Ep. 3, 15–30 s | WhatsApp pessoal não conectado, botão Conectar |
| `ep3-04-roteiro-boas-vindas` | Ep. 3 | Roteiro: Vamos conectar o seu WhatsApp |
| `ep3-05-roteiro-tela-inicial` | Ep. 3 | Roteiro: ir para a lista de Conversas |
| `ep3-06-roteiro-toque-1` | Ep. 3 | Toque 1: três pontinhos |
| `ep3-07-roteiro-toque-2` | Ep. 3 | Toque 2: Dispositivos conectados |
| `ep3-08-roteiro-toque-3` | Ep. 3 | Toque 3: Conectar dispositivo |
| `ep3-09-roteiro-toque-4` | Ep. 3 | Toque 4: Conectar com número de telefone |
| `ep3-10-roteiro-gerar-codigo` | Ep. 3 | De volta ao CRM: Gerar código |
| `ep3-11-roteiro-codigo` | Ep. 3 | Código com "Vale por mais 2:34" |
| `ep3-12-roteiro-copiado` | Ep. 3 | Código copiado: Abrir o WhatsApp e colar |
| `ep3-13-roteiro-esperando` | Ep. 3 | Esperando o WhatsApp |
| `ep3-14-roteiro-conectado` | Ep. 3 | Conectado |
| `ep3-15-whatsapp-conectado-producao` | Ep. 3, 75–90 s | Sincronização ativa (produção, sem dados de cliente) |
| `ep4-01-plantoes-calendario` | Ep. 4, 0–15 s | Plantões: Você não tem plantão marcado |
| `ep4-02-plantoes-sem-escala` | Ep. 4, 15–45 s | Informar meus horários e o calendário |
| `ep4-03-informar-horarios` | Ep. 4, 30–45 s | Disponibilidade: dias e horários (sem salvar) |
| `ep4-04-mais-disponibilidade` | Ep. 4, 45–60 s | Fim do menu Mais (o seletor Disponível/Pausado não aparece no teste) |
| `ep4-05-agenda` | Ep. 4, 60–75 s | Agenda |
| `ep4-06-minha-carteira` | Ep. 4, 75–90 s | Minha carteira |
| `extra-01-mural-da-gestao` | Mapa de rotas | Mural da gestão (desligado no teste) |
| `extra-02-notificacoes` | Mapa de rotas | Notificações |
| `extra-03-financeiro` | Mapa de rotas | Meu financeiro (valores fictícios) |
| `inicio-01-topo` | Ep. 1 | Topo do Início: iniciais (Mais), WhatsApp, busca e + |
| `inicio-02-whatsapp` | Ep. 1 e 4 | Toque no ícone do WhatsApp: abre o roteiro de conexão |
| `inicio-03-busca` | Ep. 1 | Busca aberta com termo de exemplo |
| `inicio-04-nova-acao` | Ep. 1 | Menu +: Registrar venda, Fazer uma cotação, Buscar um lead (Ver meu plantão logo abaixo) |
| `inicio-05-registrar-venda` | Ep. 1 | Ações rápidas → Registrar venda: escolher o lead |
| `inicio-06-novo-contato` | Ep. 1 | Ações rápidas → Novo contato: tela Clientes (no teste o painel de adicionar não abriu sozinho) |
| `inicio-07-primeiros-passos` | Ep. 1 | Meu financeiro e Primeiros passos |
| `inicio-08-agora` | Ep. 1 | Pílula Agora aberta: Você está em dia |
| `inicio-09-assistentes` | Ep. 1 | Aba Assistentes: Jack, Meus Leads, Minha carteira, Plantão, Agenda, Desempenho, Cotação |
| `inicio-10-leads` | Ep. 1 | Aba Leads com Lista completa com filtros |
| `inicio-11-mais-1` a `inicio-11-mais-4` | Ep. 2 | Menu Mais do começo ao fim |
| `atend-02-conversa-1` | Ep. 3 | Atendimento de Carlos Teixeira (fictício): começo da conversa com a Qualificação |
| `atend-02-conversa-2` | Ep. 3 | Meio da conversa: idade, bairro e plano atual |
| `atend-03-sugestao-completa` | Ep. 3 | Fim: aceite do lead, Sugestão da IA e Ver sugestão completa aberta |
| `atend-04-dados-1` a `atend-04-dados-3` | Ep. 3 | Dados do cliente: Responder o cliente, De onde veio, Informações, Pessoas da contratação, Etapa atual, Registrar venda |
| `atend-05-anuncio-texto-completo` | Ep. 3 | Texto completo do anúncio |
| `atend-06-etapa-1-cotacao` a `atend-06-etapa-4-sem-interesse` | Ep. 3 | Etapa: Cotação, Negociação, Sem contato e Sem interesse (nada salvo) |
| `inicio-12-ranking-jornada-producao` | Ep. 1 | Fim do Início na produção: ranking e Ver minha jornada (sem dados de cliente, 640 px) |
| `ep5-01-plantao-confirmar-presenca` | Ep. 6 | Plantão de hoje: Confirmar presença (laboratório) |
| `ep5-02-confirmando` | Ep. 6 | Confirmando… |
| `ep5-03-presenca-confirmada` | Ep. 6 | Confirmado e Abrir plantão |
| `ep5-04-lead-chegou` | Ep. 6 | Lead chegou no Agora: Aceitar e chamar no WhatsApp |
| `ep5-05-aceitando` | Ep. 6 | Aceitando… |
| `ep5-06-lead-aceito` | Ep. 6 | Lead aceito, resumo do pedido e Abrir WhatsApp |

## Análise do roteiro

O roteiro está bem estruturado (uma instrução por cena, 6 cenas de 15 s, sem dados pessoais), mas tem nomes e
caminhos que não batem com o app de hoje e deixa de fora fluxos centrais do corretor.

### O que precisa mudar

| Onde | No roteiro | No app hoje | Ajuste |
|---|---|---|---|
| Ep. 1 e 2 | "Tocar em **Leads**" | A tela se chama **Fila** (`/leads?tab=minha-fila`). No Início, os leads ficam na aba **Leads** (ao lado de Assistentes) e no assistente Jack. | Narrar "Fila" e mostrar o caminho pelo Início. |
| Ep. 1, 3 e 4 | "Abra **Mais**" | No Início não há barra embaixo: o menu abre tocando nas **suas iniciais**, no canto de cima à esquerda. Nas outras telas, pelo **⋯** no canto de cima à direita. O menu se chama "Mais". | Mostrar o toque nas iniciais. |
| Ep. 1 e 4 | "Minha carteira" | No menu é **Minha carteira**, mas a tela abre com o título **Clientes** ("0 clientes conquistados"). | Avisar que a tela se chama Clientes. |
| Ep. 1 | Cotação: "responda às perguntas para simular" | No teste a Cotação está **em pausa** ("A Cotação está de folga"). | Confirmar na produção; se estiver em pausa, tirar a cena. |
| Ep. 2 | Etapas "Novos, Atendendo e Retornos" | As abas são **Novos, Atendendo, Retornos e Fechados**. Aparecem também **Em risco** (quando há prazo estourando) e **Da supervisão** (lista importada pela supervisora). | Citar Fechados; mencionar Da supervisão. |
| Ep. 2 | "Use as opções da tela" | Lead novo: **Recusar** e **Aceitar e chamar no WhatsApp**. Lead em atendimento: **WhatsApp**, **Ligar** e **Etapa**. | Nomear os botões. |
| Ep. 3 | Conectar lendo o **QR** | No **celular** o roteiro usa **código de 8 letras**, não QR (o corretor não consegue ler o QR com o mesmo celular). O QR só aparece no **computador**. | Reescrever o episódio com o roteiro de código (ver abaixo). |
| Ep. 3 | "Aparelhos conectados" / "Conectar um aparelho" | O app (e o WhatsApp em português do Brasil) usa **Dispositivos conectados**, **Conectar dispositivo** e **Conectar com número de telefone**. | Usar os nomes do app. |
| Ep. 3 | Só pelo menu Configurações | Também dá para conectar pelo **Início**: o ícone do WhatsApp riscado (vermelho) no topo e o item **Conecte seu WhatsApp** em Primeiros passos. | Mostrar o atalho do Início, que é o mais rápido. |
| Ep. 4 | "No menu Mais, confira sua disponibilidade" | Está certo: o seletor **Disponível / Pausado** fica no fim do menu Mais. **Informar meus horários** aparece no cartão "Ainda sem plantão?" de Plantões e leva para **Configurações → Disponibilidade**. | Mostrar os dois caminhos. |

### Episódio 3 reescrito (roteiro de código, 17/11)

A partir de 17/11 o código só é gerado quando o corretor já está na tela de digitar do WhatsApp, e ele vale
**2 min 40 s** (com contagem na tela). Sequência real (prints ep3-04 a ep3-14):

1. Boas-vindas: "Vamos conectar o seu WhatsApp" → **Vamos lá**.
2. Tela inicial do WhatsApp: ir para a lista de **Conversas**.
3. Toque 1: **⋮** (Android) ou **Configurações** (iPhone).
4. Toque 2: **Dispositivos conectados**.
5. Toque 3: **Conectar dispositivo**.
6. Toque 4: **Conectar com número de telefone** e voltar para o CRM.
7. No CRM: **Gerar código**.
8. Código com a contagem → **Copiar código**.
9. **Abrir o WhatsApp e colar**.
10. Esperando → **Conectado**.

Cabe em 90 s se as cenas 3 a 6 ficarem em uma só ("o caminho em 4 toques").

### O que falta no roteiro

1. **Aceitar um lead novo do plantão.** É a ação mais importante do dia: o aviso desce no topo da tela, o corretor
   toca em **Atender** e chama no WhatsApp. Não aparece em nenhum episódio.
2. **Confirmar presença no plantão.** O plantão online pede **Confirmar presença**; o presencial pede **foto do
   local**. Sem isso o corretor não recebe leads.
3. **Instalar o app na tela do celular e ligar as notificações.** Sem notificação o corretor não vê o lead novo.
4. **Primeiros passos do Início** (foto, WhatsApp, horários, tour, primeiro atendimento): é o "guia" que o
   corretor já vê na tela.
5. **Ações rápidas do Início:** Registrar venda, Novo contato e Meu financeiro.
6. **A pílula "Agora"** no Início (o que precisa de você agora).
7. **Lista da supervisão:** aba **Da supervisão** na Fila, com os leads que a supervisora distribuiu.

Sugestão: um **Episódio 0 (antes de tudo)** com instalar o app, ativar notificações e conectar o WhatsApp, e um
**Episódio 5 (dia de plantão)** com confirmar presença e aceitar o primeiro lead.

### Mapa de rotas: conferido

Todas as rotas do mapa existem e abrem para o corretor: `/dashboard`, `/leads?tab=minha-fila`, `/clientes`,
`/plantoes`, `/agenda`, `/desempenho`, `/cotacao`, `/settings?tab=whatsapp`, `/settings?tab=disponibilidade`,
`/relacionamento`, `/notificacoes` e `/financeiro`. Ajustes de nome:

- `/leads?tab=minha-fila` aparece como **Fila**.
- `/clientes` aparece como **Clientes** (no menu, Minha carteira).
- O Mural da gestão só aparece quando a Central de relacionamento está ligada para a empresa.

## WhatsApp real (Android)

Telas do WhatsApp de verdade, sem dados de cliente, usadas na versão "telas reais" do Ep. 2.

| Print | Uso | O que mostra |
| --- | --- | --- |
| `whatsapp-real-01-conversas` | Ep. 2 | Conversas: os três pontinhos no canto de cima |
| `whatsapp-real-02-menu` | Ep. 2 | Menu aberto: Dispositivos conectados |
| `whatsapp-real-03-dispositivos-conectados` | Ep. 2 | Botão verde Conectar dispositivo |
| `whatsapp-real-04-escanear-qr` | Ep. 2 | Câmera do QR code: Conectar com número de telefone, embaixo |
| `whatsapp-real-05-insira-o-codigo` | Ep. 2 | Insira o código: os 8 quadradinhos onde o código é colado |
