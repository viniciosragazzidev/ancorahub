# Contexto de domínio do CorreTop

## Experiência de uso

- **Experiência do corretor**: interface Lite obrigatória para o corretor; a antiga experiência normal está aposentada para esse papel.

## Identidade visual e assistentes

- **Capitão Âncora**: mascote principal da Âncora Saúde; marinheiro adulto, acolhedor e experiente, representado com uniforme branco e azul-marinho, âncora dourada, bigode branco curvado e detalhes dourados.
- **Assistente de convés**: personagem auxiliar no mesmo estilo visual, com uniforme simples e pequena âncora, sem as listras do Capitão.
- **Sasá**: assistente de convés da conversa de avisos e perguntas do corretor; nome, arte e voz não alteram a rota, permissões, ações ou dados da conversa.
- **Ilustração funcional de área**: ícone objetual que identifica uma rota do app, como Leads, Plantão ou Agenda; é independente dos personagens.

## Atendimento e pós-venda

- **Lead**: oportunidade comercial e unidade de atendimento; pode representar uma família.
- **Contexto de propriedade**: identifica o corretor responsável e a unidade responsável por um registro operacional. Para o Diretor, a unidade deve aparecer sempre que a visualização puder reunir mais de uma filial; um registro sem filial é explicitamente geral/sem unidade.
- **Lead distribuído**: lead que possui um corretor responsável no CRM. Na Central de Conversas, a aba Distribuídos apresenta somente conversas desses leads dentro do escopo autorizado ao papel.
- **Beneficiário**: pessoa incluída na contratação de um lead. Todo lead deve ter um titular; dependentes são beneficiários adicionais.
- **Titular**: beneficiário marcado como responsável principal pela contratação. Há exatamente um titular por lead.
- **Cotação**: versão histórica e imutável de uma proposta para um lead; seus itens detalham plano, beneficiário e valor calculado.
- Simulação demonstrativa de cotação: estimativa local, não vinculante e feita com dados fictícios; não consulta o catálogo oficial, não cria uma Cotação e não persiste vínculo com lead.
- **Catálogo oficial**: base de operadoras, planos, tabelas e versões comerciais mantida pela plataforma. Não pertence a uma corretora e somente o Super-admin pode publicá-la.
- **Extensão privada de catálogo**: operadora ou plano de acordo exclusivo de uma corretora. Pertence a exatamente um tenant, não é compartilhável e pode ser administrada apenas pelo Diretor desse tenant.
- **Tabela comercial**: identidade lógica das condições de um plano; não é o preço em si.
- **Versão de tabela**: publicação imutável de uma tabela comercial, com vigência e valores por faixa. Cotação, venda e PDF devem guardar a versão usada.
- **Pendência comercial**: condição de um produto que ainda exige confirmação ou revisão para a contratação. Um preço vigente pode ser exibido com esse aviso; a pendência impede a proposta final até ser resolvida por revisão autorizada.
- **Disponibilidade de catálogo**: decisão administrativa que habilita um plano oficial para um tenant e, opcionalmente, o restringe em uma unidade. Uma restrição nunca reabilita um item oculto acima dela.
- **Documento por beneficiário**: evidência individual, como identidade ou declaração de saúde. Documentos familiares, como comprovante de residência, não precisam apontar para uma pessoa.
- **Venda**: registro da contratação aprovada pela operadora; a data de registro, o início da vigência e o valor aprovado são fatos diferentes.
- **Cliente ativo**: vínculo pós-venda criado a partir de uma venda aprovada, com vigência e aniversário contratual próprios.
- **Cancelamento**: encerramento do cliente ativo informado à corretora; não desconta dinheiro automaticamente e gera pendências financeiras auditáveis.
- **Estorno pendente**: sinalização de uma parcela já paga que pode estar dentro da janela de chargeback; sua resolução é manual.

## Distribuição de leads

- **Pré-confirmação do plantão seguinte**: registro administrativo de presença para a próxima participação do mesmo corretor quando ela começa exatamente ao fim do turno confirmado.
- **Participação na escala**: compromisso de um corretor com um plantão, distinto da elegibilidade para receber leads. Pode ser planejada para um cadastro desativado sem reativar seu acesso ou torná-lo disponível para distribuição.
- **Plantão multiunidade/multidia**: criação coordenada de regras de plantão independentes para mais de uma unidade e/ou dia da semana. Não é uma regra compartilhada: cada combinação de unidade, fila e dia conserva escala, cobertura e histórico próprios.
- **Central de distribuição**: superfície operacional única para configurar filas, acompanhar exceções e explicar decisões. Ela não substitui o motor: toda ação manual, qualificação e automação deve usar o mesmo resolver determinístico.
- **Decisão de distribuição**: resultado explicável de uma tentativa de roteamento, contendo fila, candidatos elegíveis, estratégia, corretor selecionado — quando houver — e os motivos de exclusão ou fallback.
- **Regra de roteamento**: definição ordenada que combina um destino com filtros de entrada; uma condição vazia significa qualquer valor, exceto status desqualificado, que exige seleção explícita e encaminhamento manual. Status desqualificado, `not_qualified` e `meta_blocked` nunca iniciam oferta automática. O destino pode ser uma fila, unidade, corretor/grupo ou todas as unidades ativas.
- **Modo manual de roteamento**: a regra encaminha o lead ao destino sem criar oferta ou proprietário; o lead aguarda ação explícita da gestão.
- **Escopo de entrada**: conjunto de atributos que decide quais leads uma regra pode receber. Canal/origem é filtrado na matriz; campanha, anúncio e formulário Meta são regras de entrada próprias em Filas e campanhas.
- **Fila de espera**: estado recuperável de um lead ainda sem corretor elegível ou sem aceite. O executor recorrente tenta novos ciclos automáticos sem apagar o histórico; a ação humana permanece disponível, mas a espera não encerra a automação.
- **Lote de leads**: conjunto importado por CSV que preserva a unidade e a fila escolhidas. Cada lead é persistido sem owner e entra individualmente no motor durável de ofertas; a importação não constitui uma atribuição paralela.
- **Agenda pessoal do corretor**: janelas semanais declaradas pelo próprio corretor, no fuso operacional. Elas determinam quando ele entra na distribuição automática e não revogam a possibilidade de atribuição manual assistida.
- **Roster ativo do plantão da fila**: corretores com vínculo ativo no tenant e escala vigente em um plantão ativo explicitamente ligado à fila do lead e compatível com sua origem. A seleção pode atravessar unidades; a unidade do lead não é alterada pela atribuição manual.
- **Ocorrência do plantão**: instância de uma escala recorrente em uma data local específica, delimitada por horário de início e fim no fuso configurado. Confirmações se aplicam apenas a essa ocorrência, nunca ao plantão recorrente em geral.
- **Histórico de ocorrência**: registro consultável de um turno já encerrado, com os eventos de distribuição e os corretores ligados à data; não encerra a regra semanal recorrente.
- **Tipo de plantão**: rótulo configurado por uma corretora para organizar e comunicar uma escala. É classificatório e não decide quais leads ou corretores participam.
- **Cota mensal de plantões**: quantidade planejada de ocorrências para um corretor dentro de um mês definido; pode ficar parcialmente não atendida quando as restrições não permitem alocação segura.
- **Rascunho de escala**: proposta revisável de ocorrências datadas, sem efeito para o atendimento até ser publicada pela gestão.
- **Escala publicada**: versão aprovada pela gestão que comunica as ocorrências aos corretores e conserva o histórico de publicação e mudanças.

## Canais de comunicação

- **Agente de atendimento**: capacidade governada que conduz uma conversa com um lead pelo canal autorizado, preserva seu estado e pode solicitar ações CRM somente por ferramentas validadas. Na primeira entrega, ele só responde após mensagem inbound no WhatsApp oficial.
- **Sessão de atendimento automatizado**: estado persistido, único por tenant, lead e canal, que registra os campos coletados, perguntas pendentes e o ponto seguro de retomada de uma conversa do agente.
- **Canal de comunicação**: identidade operacional de um provedor associada a um tenant e, opcionalmente, a uma unidade. Para WhatsApp oficial, a chave externa é o `phone_number_id` da Meta.
- **Canal Meta Cloud**: canal empresarial conectado por Embedded Signup; seu token é cifrado no servidor e nunca é devolvido ao navegador.
- **Fonte Meta Lead Ads**: vínculo auditável entre uma Página Meta compartilhada e um tenant/unidade. A Página identifica o tenant no webhook; a credencial técnica de leitura é central da plataforma e nunca pertence ao cliente.
- **Conexão de aquisição Meta**: conexão canônica, pertencente a uma corretora, que autoriza explicitamente os ativos de Marketing usados pelo CRM. Ela é a fonte de campanhas, atribuição e performance; tokens permanecem privados no servidor.
- **Atribuição Meta**: conjunto imutável de IDs oficiais de Página, conta, campanha, conjunto, anúncio, formulário e leadgen que explica de qual ativo um lead entrou. Nomes servem apenas para leitura.
- **Regra de entrada Meta**: configuração que resolve uma fila a partir da atribuição de mídia. Ela nunca escolhe um corretor; depois dela, o motor central de distribuição decide elegibilidade, capacidade e responsável.
- **Elegibilidade de captura Meta**: autorização do CRM para receber leads de uma campanha ou ativo. Uma campanha elegível estende a regra aos anúncios e formulários atribuídos a ela; isso não altera a veiculação configurada na Meta.
- **Status de veiculação Meta**: estado de entrega informado pela Meta para campanha/anúncio. É independente da elegibilidade de captura definida no CRM.
- **Catálogo de integrações**: ponto de entrada administrativo que lista conectores disponíveis e planejados. Ele não concede acesso por si só: cada conector conserva sua própria autorização, configuração e controles de capacidade.
- **Canal legado OpenWA**: conexão temporária por QR Code mantida apenas durante a migração. Não deve receber novas capacidades estruturais.
- **Requalificacao de lead frio**: revisao ou reenvio governado do template Meta FIRST_CONTACT para lead frio sem corretor e sem opt-out; cadencia pode ser ligada por fila, e resposta retoma a qualificacao oficial sem liberar distribuicao antes de ficar morno/quente.
- **Histórico de conversa**: conjunto de mensagens armazenadas pelo CRM para um telefone dentro de um tenant. Excluir o histórico não exclui o lead, cliente, integrante da equipe, convite ou demais registros operacionais vinculados.
- **Atendimento externo ao cliente**: as mensagens do WhatsApp pessoal não são sincronizadas como se fossem o chat interno do time. O corretor inicia o atendimento pelo fluxo auditado e abre o WhatsApp pelo número autorizado do lead.

## Extensão CorreTop Assistant

- **CorreTop Assistant**: painel contextual privado do CRM que acompanha somente a conversa aberta no WhatsApp Web; não é um disparador nem uma caixa de entrada paralela.
- **Sessão da extensão**: vínculo revogável por dispositivo, derivado de uma autorização temporária iniciada no CRM; nunca aceita tenant, unidade ou permissões enviados pelo navegador como autoridade.
- **Lead acessível**: lead cuja visibilidade foi confirmada pelo backend para o tenant, unidade, carteira e papel do corretor; telefone sozinho nunca concede acesso.
- **Sugestão de resposta**: texto gerado ou selecionado pelo backend a partir do contexto autorizado, que pode ser inserido no compositor sem executar o envio.

## Relatórios

- **Relatório operacional supervisionado**: exportação de leads, qualificação, tarefas, distribuição, conversão e desempenho restrita aos corretores ativos vinculados ao Supervisor. Nunca contém valores ou comissões.
- **Relatório consolidado**: exportação autorizada no escopo do Diretor (tenant) ou Gestor (filial atual), com as limitações da permissão do relatório.
- **Métrica canônica**: definição versionada de um indicador (identificador estável, numerador, denominador e dimensões permitidas) mantida no catálogo de métricas. Toda superfície consome a mesma definição; nenhuma tela recalcula o indicador localmente.
- **Temperatura de qualificação**: classificação comercial explícita do lead (`quente`, `morno` ou `frio`) persistida pelo fluxo autorizado. É diferente da completude da qualificação e não é, por si só, uma probabilidade de venda.
- **Completude da qualificação**: medida de quantos campos necessários foram coletados. Ela descreve o preenchimento do perfil, não a intenção de compra.
- **Análise de qualidade de leads**: leitura agregada da coorte de entrada, da temperatura persistida atual, da origem e dos resultados observados. Não recalcula a classificação nem promete causalidade ou desempenho futuro.
- **Taxa de conversão (coorte de entrada)**: leads recebidos em um período que alcançaram o estágio `converted` divididos pelos leads recebidos no mesmo período, excluídos duplicados e descartados. Numerador e denominador pertencem à mesma população de leads.
- **Família de relatórios**: agrupamento de análises sobre o mesmo recorte do negócio (Visão geral, Comercial, Equipe, Unidades, Financeiro) dentro da rota única de relatórios. Não é uma rota nem uma regra de negócio própria.
- **Drill-down**: caminho de um número agregado até a população exata de registros que o compõe, respeitando o escopo da sessão. Todo número de relatório precisa ter um drill-down explicável.
- **Item de atenção**: contagem derivada de fatos persistidos (não de opinião) que aponta uma pendência operacional atual, com threshold configurável pelo Diretor e população recuperável por drill-down.
- **Janela anterior equivalente**: período imediatamente anterior ao selecionado, com a mesma duração, usado para comparação. Diferenças entre taxas são apresentadas em pontos percentuais, nunca como variação percentual.
- **Resultado do plantão**: resumo diário de leads por fila original e ofertas aceitas, calculado no dia civil de São Paulo; não é um retrato da fila atual.

- **Implantação de contrato**: ativação do contrato na operadora, comprovada pela informação de aprovação e início da cobertura. Não comprova pagamento.
- **Pagamento de mensalidade**: liquidação, pelo cliente, da parcela devida à operadora. Não equivale à entrada de comissão na corretora.
- **Comissão recebida pela corretora**: entrada efetiva da remuneração devida à corretora pela operação comercial. É diferente do valor vendido e do repasse ao corretor.
- **Repasse ao corretor**: liquidação da remuneração devida ao corretor, identificando as obrigações e compensações que compõem o valor.

## Engenharia

- **Engineering Harness**: contrato versionado que orienta descoberta de contexto, execução limitada, verificação e registro de evidências para mudanças no CorreTop.
- **Gate de aceite**: conjunto proporcional de verificações objetivas que precisa passar antes de uma mudança ser considerada concluída.
- **Registro de implementação**: evidência durável que relaciona objetivo, escopo, decisões, validações, riscos e rollback de uma entrega técnica.

- **Análise contextual da qualificação**: leitura auxiliar do histórico que propõe campos e correções explicitamente declarados; não escolhe etapa, ordem de pergunta, temperatura, distribuição, handoff ou texto da resposta. Em falha, o extrator determinístico segue sem espera prolongada.

## Comunicação interna da equipe

- Chat interno: conversas privadas do mesmo tenant entre vínculos ativos que não sejam corretores; a sessão e o servidor autorizam cada leitura, envio e download.
- Conversa direta: thread única entre dois membros administrativos ativos; não duplica a conversa do WhatsApp de um lead.
- Grupo interno: thread com nome e participantes administrativos ativos; somente Diretor pode criar grupos na primeira entrega.
- Anexo do chat: arquivo ou áudio ligado a uma mensagem, armazenado no R2 privado e servido por endpoint autenticado que confere participação atual.
