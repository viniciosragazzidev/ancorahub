/**
 * Dicas guiadas e Dicas da Sasá (aprovadas no artifact de 08/12/2026, "Dicas que aparecem enquanto você usa").
 *
 * Dica de rota: um item do menu ou um controle da tela pisca e um balão explica. A âncora é o nome visível do item
 * (o mesmo texto do menu ou do botão); "css:" no começo vira seletor. Dica sem âncora na tela não aparece, e é assim
 * que as permissões valem: quem não vê o item não recebe a dica dele.
 *
 * Dica da Sasá: mini tutorial de até 3 passos no canto inferior direito, com o botão que leva para a tela. Ao chegar,
 * o controle de `next` pisca com o passo escrito.
 */

export type GuidedRole = "supervisor" | "broker" | "manager" | "director";

export type GuideHint = { id: string; anchor: string; title: string; text: string };

export type SasaTip = {
  id: string;
  title: string;
  steps: readonly string[];
  go?: { label: string; href: string; next?: { anchor: string; text: string } };
};

export function guideSlug(value: string) {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/** [âncora, balão]; a âncora com vírgula ("Hoje, Semana, Mês") procura o primeiro nome e mostra todos no título. */
type HintRow = readonly [anchor: string, text: string];

function hints(role: GuidedRole, rows: readonly HintRow[]): GuideHint[] {
  return rows.map(([anchor, text]) => {
    const css = anchor.startsWith("css:");
    const [first] = anchor.split(",");
    return { id: `${role}:${guideSlug(anchor)}`, anchor: css ? anchor.split("|")[0]! : first!.trim(), title: css ? anchor.split("|")[1] ?? "" : anchor, text };
  });
}

type SasaRow = readonly [title: string, steps: readonly string[], go?: readonly [label: string, href: string, nextAnchor?: string, nextText?: string]];

function sasa(role: GuidedRole, rows: readonly SasaRow[]): SasaTip[] {
  return rows.map(([title, steps, go]) => ({
    id: `sasa:${role}:${guideSlug(title)}`,
    title,
    steps,
    ...(go ? { go: { label: go[0], href: go[1], ...(go[2] ? { next: { anchor: go[2], text: go[3] ?? steps[steps.length - 1]! } } : {}) } } : {}),
  }));
}

export const GUIDE_HINTS: Record<GuidedRole, readonly GuideHint[]> = {
  supervisor: hints("supervisor", [
    ["css:[aria-label=\"Abrir menu principal\"]|Seu menu fica aqui", "Toque para ver as áreas. As dicas de cada uma aparecem quando você abrir."],
    ["Início", "Seu resumo do dia: quem está atrasado, leads de hoje e vendas. Comece pelo primeiro aviso."],
    ["Hoje, Semana, Mês", "Troca o período de todos os números da tela de uma vez."],
    ["Conversas", "As conversas de WhatsApp dos seus corretores com os clientes. Só leitura, para acompanhar."],
    ["Leads Empresa", "Os leads que a empresa mandou para a sua equipe, com etapa e corretor."],
    ["Leads Listagens", "As listas que você importa e distribui para a equipe, e os leads de cada uma."],
    ["Sem resposta", "Clientes esperando o corretor. Daqui você cobra ou passa o lead para outro."],
    ["Tarefas", "Retornos marcados por você e pela equipe, por prazo."],
    ["Ligações", "Ligações feitas pelo Call Âncora, com resultado e duração."],
    ["Negociações", "As negociações abertas da equipe e quanto tempo cada uma está parada."],
    ["Solicitações", "Comissões e adiantamentos que os corretores pediram. Você aprova ou devolve com motivo."],
    ["Minha equipe", "Os corretores da sua equipe, convites e transferências. Clique num corretor para abrir a carteira dele."],
    ["Plantão da equipe", "Quem da sua equipe está de plantão hoje e quem confirmou presença."],
    ["Controle", "Quem está atendendo, atrasado ou parado agora. Clique num nome para ver as conversas."],
    ["Observações", "O que você anotou sobre cada corretor. Só você e a gestão veem."],
    ["Desempenho", "Placar e resultados de cada corretor da equipe no período."],
    ["Transferências", "Peça um corretor de outra equipe da unidade quando faltar gente."],
    ["Relacionamento", "Mural da gestão: avisos e conversas com o time."],
    ["Chat interno", "Mensagens privadas com a gestão e outros supervisores."],
    ["css:input[placeholder^=\"Buscar por nome, código\"]|Busca", "Busque por nome, código, e-mail ou WhatsApp."],
    ["Convidar", "Crie o acesso de um corretor. O código dele vai para o fim do nome."],
    ["Em análise do supervisor", "Leads com sinal estranho: venda fora do CRM ou WhatsApp parado. Confira e marque como conferido."],
    ["Fechamento, Negociação", "Os grupos da carteira. A leitura da IA de cada lead aparece na linha."],
    ["Atrasado", "Atrasado é o cliente esperando além do prazo da fila. O tempo conta a partir da última mensagem dele."],
    ["Devolver", "Devolver pede o motivo, que o corretor recebe por escrito."],
    ["Importar leads", "Suba a planilha e escolha para quais corretores distribuir."],
    ["Dicas", "Reveja todas as dicas ou desligue."],
  ]),
  broker: hints("broker", [
    ["Próxima ação", "A primeira linha é o que fazer agora. Um toque resolve: aceitar, responder ou registrar o retorno."],
    ["css:[aria-label^=\"Segure para falar\"]|Botão de falar", "Segure e fale com a Sasá: \"marca retorno amanhã 10h\" e ela faz."],
    ["Sasá", "Sua assistente. Pergunte qualquer coisa sobre seus leads ou peça uma ação."],
    ["Meus Leads", "Sua fila de leads por etapa. Quem está esperando você aparece primeiro."],
    ["Minha carteira", "Seus clientes que compraram, com contratos e renovações."],
    ["Plantão", "Seu plantão de hoje. Confirme presença para receber leads."],
    ["Agenda", "Retornos e compromissos marcados, por dia."],
    ["Cotação", "Simule preços por operadora e mande a proposta pelo WhatsApp."],
    ["Call Âncora", "Ligações para a base fria. Quem tem interesse vira lead seu."],
    ["Desempenho", "Seus números do mês e a sua meta."],
    ["Dicas de Atendimento", "A IA lê suas conversas e sugere o que melhorar."],
    ["Jornada", "Sua evolução e as conquistas do mês."],
    ["Minhas solicitações", "Peça comissão ou adiantamento. A Sasá preenche com a proposta e o comprovante."],
    ["Mural da gestão", "Avisos da sua gestão para a equipe."],
    ["Aceitar lead", "Aceite em até 5 minutos para o lead continuar com você."],
    ["Etapa", "A etapa muda sozinha com a leitura da IA. Toque para corrigir."],
    ["Mensagens prontas", "Respostas prontas da empresa. Toque para enviar."],
    ["Registrar retorno", "Marque quando falar de novo. O lembrete chega na hora."],
  ]),
  manager: hints("manager", [
    ["css:[aria-label=\"Abrir menu principal\"]|Seu menu fica aqui", "Toque para ver as áreas. As dicas de cada uma aparecem quando você abrir."],
    ["Painel", "Os números da unidade: leads, distribuição, equipe e funil."],
    ["Troca de unidade", "Você cuida de mais de uma unidade. Troque aqui e a tela inteira muda."],
    ["Conversas", "As conversas de WhatsApp da unidade com leads e clientes."],
    ["Leads", "Todos os leads da unidade, por etapa, fila e corretor."],
    ["Sem resposta", "Clientes esperando o corretor e quem voltou a chamar depois de distribuído."],
    ["Pós-venda", "Auditoria do pós-venda por corretor."],
    ["Arquivados", "Leads arquivados, para consultar ou reativar."],
    ["Distribuição", "Como os leads de hoje da unidade estão sendo distribuídos."],
    ["Entradas e regras", "De onde os leads chegam e para quem vão."],
    ["Plantões", "Escala dos plantões e quem confirmou presença."],
    ["Saúde", "O que falhou na distribuição e por quê."],
    ["Negociações", "Negociações abertas com cada cliente."],
    ["Pessoas", "Corretores, supervisores, unidades e convites."],
    ["Plantões da unidade", "Plantões dos corretores da unidade."],
    ["WhatsApp da equipe", "Números conectados e os avisos para a equipe."],
    ["Aprovação de pagamentos", "Pagamentos que o financeiro mandou você autorizar."],
    ["Treinar a IA", "Diga se a IA acertou nas mudanças de etapa. Cada resposta ensina a próxima leitura."],
    ["Perguntas para a direção", "O que a IA não soube responder ao lead, para você responder e ensinar."],
  ]),
  director: hints("director", [
    ["css:[aria-label=\"Abrir menu principal\"]|Seu menu fica aqui", "Toque para ver as áreas. As dicas de cada uma aparecem quando você abrir."],
    ["Início", "Números do dia, da equipe e do funil. Cada número leva para a tela que explica."],
    ["Conversas", "Todas as conversas do WhatsApp com leads e clientes."],
    ["Leads", "Todos os leads, por etapa, fila e corretor, e quem está sem resposta."],
    ["Distribuição", "Filas, regras, plantões e a saúde da distribuição de leads."],
    ["Comercial", "Vendas, propostas, negociações, clientes, documentos e comissões."],
    ["Financeiro", "Lançamentos, comissões, repasses, solicitações e o fechamento do mês."],
    ["Operação ERP", "Implantação, indicações, metas e inteligência de produção."],
    ["Equipe", "Pessoas, cargos, plantões e o WhatsApp da equipe."],
    ["Atendimento IA", "Agentes, alertas, treino e o jeito de a IA conversar."],
    ["Marketing", "Campanhas da Meta, desempenho por fila e links rastreáveis."],
    ["Configurações", "Conta, empresa, integrações e preferências."],
    ["css:[aria-label=\"Ação rápida\"]|Novo lead, Novo lançamento", "Atalhos no topo do menu para criar sem procurar a tela."],
    ["css:[aria-label=\"Buscar páginas, leads e clientes\"]|Ctrl+K", "Busque qualquer tela, lead ou pessoa pelo nome."],
  ]),
};

export const SASA_TIPS: Record<GuidedRole, readonly SasaTip[]> = {
  supervisor: sasa("supervisor", [
    ["Importe uma lista de contatos", ["Abra Leads Listagens no menu.", "Toque em Importar leads e suba a planilha.", "Escolha os corretores e quantos contatos cada um recebe."], ["Ir para Leads Listagens", "/leads?fonte=listagem", "Importar leads", "Toque em Importar leads e suba a planilha."]],
    ["Distribua o que sobrou da lista", ["Em Leads Listagens, abra a aba Ativas.", "Veja a coluna Para distribuir.", "Toque em Distribuir aos corretores."], ["Ver listas ativas", "/leads?fonte=listagem", "Ativas", "Abra a aba Ativas."]],
    ["Veja quem da lista respondeu", ["Em Leads Listagens, olhe a coluna Responderam.", "Toque na lista para ver os contatos que voltaram a falar."], ["Ver respostas", "/leads?fonte=listagem", "Responderam", "Olhe a coluna Responderam."]],
    ["Acompanhe um corretor de perto", ["Abra Minha equipe.", "Toque no nome do corretor.", "A carteira dele abre com a leitura da IA de cada lead."], ["Abrir Minha equipe", "/equipe/minha"]],
    ["Confira o que está em análise", ["Na carteira do corretor, abra Em análise.", "Leia o motivo e a evidência.", "Toque em Marcar como conferido."], ["Ver em análise", "/equipe/minha"]],
    ["Cobre quem está atrasado", ["Abra Controle.", "Os atrasados aparecem primeiro.", "Toque no nome para ver a conversa."], ["Abrir Controle", "/equipe/controle"]],
    ["Clientes esperando resposta", ["Abra Sem resposta.", "Veja há quanto tempo cada cliente espera.", "Passe o lead para outro corretor se precisar."], ["Ver quem espera", "/leads/sem-resposta"]],
    ["Aprove uma solicitação", ["Abra Solicitações.", "Toque no pedido para ver proposta e comprovante.", "Aprove, ou devolva escrevendo o motivo."], ["Abrir Solicitações", "/equipe/solicitacoes"]],
    ["Peça um corretor emprestado", ["Abra Transferências.", "Toque em Pedir corretor de outra equipe.", "Escolha o corretor e diga por quanto tempo."], ["Abrir Transferências", "/equipe/transferencia", "Pedir corretor de outra equipe", "Toque em Pedir corretor de outra equipe."]],
    ["Convide um corretor", ["Abra Minha equipe.", "Toque em Convidar corretor.", "Informe o código, só números. Ele vai para o fim do nome."], ["Convidar agora", "/equipe/minha", "Convidar corretor", "Informe o código, só números. Ele vai para o fim do nome."]],
    ["Ache um corretor pelo código", ["Na busca da equipe, digite o número.", "Rafael Souza 86 aparece com 86."], ["Buscar na equipe", "/equipe/minha", "css:input[placeholder^=\"Buscar por nome, código\"]", "Digite o número do corretor."]],
    ["Anote sobre um corretor", ["Abra Observações.", "Escolha o corretor e escreva.", "Só você e a gestão leem."], ["Abrir Observações", "/equipe/observacoes"]],
    ["Veja o placar da equipe", ["Abra Desempenho.", "Troque entre Hoje, Semana e Mês."], ["Abrir Desempenho", "/equipe/desempenho", "Hoje", "Troque entre Hoje, Semana e Mês."]],
    ["Quem está de plantão hoje", ["Abra Plantão da equipe.", "Veja quem confirmou e quem faltou."], ["Ver plantão", "/equipe/plantao"]],
  ]),
  broker: sasa("broker", [
    ["Fale em vez de digitar", ["Segure o botão de falar.", "Diga: marca retorno amanhã às 10h.", "A Sasá faz e confirma."], ["Testar agora", "/dashboard", "css:[aria-label^=\"Segure para falar\"]", "Segure o botão e fale."]],
    ["Aceite rápido", ["O lead novo aparece no topo do Início.", "Aceite em até 5 minutos para ele continuar com você."], ["Ver meus leads", "/leads?tab=minha-fila"]],
    ["Peça sua comissão", ["Abra Mais e depois Minhas solicitações.", "Toque em Nova Solicitação.", "Mande a proposta e o comprovante em PDF. A Sasá preenche o resto."], ["Nova Solicitação", "/solicitacoes", "Nova Solicitação", "Toque em Nova Solicitação."]],
    ["Monte uma cotação", ["Abra Cotação.", "Escolha operadora e quantas vidas.", "Envie pelo WhatsApp do cliente."], ["Abrir Cotação", "/cotacao"]],
    ["Confirme seu plantão", ["Abra Plantão.", "Toque em Confirmar presença para receber leads."], ["Abrir Plantão", "/plantoes", "Confirmar presença", "Toque em Confirmar presença para receber leads."]],
    ["Marque um retorno", ["Na conversa, toque em Registrar retorno.", "Escolha dia e hora. O lembrete chega na hora."], ["Ver meus leads", "/leads?tab=minha-fila"]],
    ["Use mensagens prontas", ["Na conversa, toque no ícone de mensagens prontas.", "Escolha a resposta e envie."], ["Abrir conversas", "/dashboard"]],
    ["Corrija a etapa", ["A etapa muda com a leitura da IA.", "Se estiver errada, toque nela e escolha a certa."], ["Ver meus leads", "/leads?tab=minha-fila"]],
    ["Veja seus números", ["Abra Desempenho.", "Compare com a sua meta do mês."], ["Abrir Desempenho", "/desempenho"]],
    ["Clientes que compraram", ["Abra Minha carteira.", "Veja contratos e renovações que estão chegando."], ["Abrir Minha carteira", "/clientes"]],
  ]),
  manager: sasa("manager", [
    ["Troque de unidade", ["Use o seletor no topo.", "A tela inteira muda para a unidade escolhida."]],
    ["Veja a distribuição de hoje", ["Abra Distribuição.", "O Resumo mostra quantos leads chegaram e para quem foram."], ["Abrir Distribuição", "/distribuicao"]],
    ["Mude para onde os leads vão", ["Em Distribuição, abra Entradas e regras.", "Escolha a fila e os corretores."], ["Abrir Entradas e regras", "/distribuicao?view=roteamento"]],
    ["Confira os plantões", ["Abra Plantões da unidade.", "Veja quem confirmou presença hoje."], ["Abrir Plantões", "/equipe/plantoes"]],
    ["Clientes esperando", ["Abra Sem resposta.", "Cobre o corretor ou passe o lead para outro."], ["Ver quem espera", "/leads/sem-resposta"]],
    ["Treine a IA", ["Abra Treinar a IA.", "Para cada mudança de etapa, diga Certo ou Errado.", "Cada resposta ensina a próxima leitura."], ["Abrir Treinar a IA", "/ia/treinar"]],
    ["Responda o que a IA não soube", ["Abra Perguntas para a direção.", "Escreva a resposta. A IA passa a usar."], ["Ver perguntas", "/ia/perguntas"]],
    ["Autorize pagamentos", ["Abra Aprovação de pagamentos.", "Confira o pedido e autorize."], ["Abrir aprovações", "/autorizacoes"]],
    ["Abra a carteira de um corretor", ["Em Equipe, toque no corretor.", "A carteira abre com a leitura da IA."], ["Abrir Equipe", "/equipe"]],
    ["Mande um aviso para a equipe", ["Abra WhatsApp da equipe.", "Escreva o aviso e escolha quem recebe."], ["Abrir avisos", "/integrations/whatsapp"]],
  ]),
  director: sasa("director", [
    ["Crie uma fila", ["Abra Distribuição e depois Filas.", "Toque em Nova fila.", "Diga de onde os leads vêm e para quem vão."], ["Abrir Filas", "/distribuicao?view=filas", "Nova fila", "Toque em Nova fila."]],
    ["Importe leads em massa", ["Abra Leads e depois Importações.", "Toque em Importar leads e suba a planilha."], ["Abrir Importações", "/marketing/importacoes", "Importar leads", "Toque em Importar leads e suba a planilha."]],
    ["Veja o que falhou na distribuição", ["Abra Distribuição e depois Saúde.", "Cada falha mostra o motivo."], ["Abrir Saúde", "/distribuicao?view=saude_historico"]],
    ["Qualidade dos leads por fila", ["Abra Marketing e depois Desempenho.", "Filtre a fila e exporte o CSV."], ["Abrir Desempenho", "/marketing/desempenho"]],
    ["Dê mais de uma unidade a um gestor", ["Em Equipe, abra o gestor.", "Toque em Editar.", "Marque as Outras unidades."], ["Abrir Equipe", "/equipe"]],
    ["Defina o que cada cargo vê", ["Abra Equipe e depois Cargos.", "Escolha o cargo e marque o que ele pode fazer."], ["Abrir Cargos", "/equipe/cargos"]],
    ["Teste a IA antes de valer", ["Abra Atendimento IA e depois Simulador.", "Converse como se fosse o cliente."], ["Abrir Simulador", "/qualificacao?tab=simulator"]],
    ["Treine a IA", ["Abra Treinar a IA.", "Diga Certo ou Errado em cada mudança de etapa."], ["Abrir Treinar a IA", "/ia/treinar"]],
    ["Aprove solicitações", ["Abra Financeiro e depois Solicitações.", "Confira proposta e comprovante e aprove."], ["Abrir Solicitações", "/financeiro/solicitacoes"]],
    ["Ache qualquer coisa", ["Aperte Ctrl+K.", "Digite o nome de uma tela, lead ou pessoa."]],
  ]),
};

export function guidedRoleOf(roleKey: string | null | undefined): GuidedRole | null {
  return roleKey === "supervisor" || roleKey === "broker" || roleKey === "manager" || roleKey === "director" ? roleKey : null;
}
