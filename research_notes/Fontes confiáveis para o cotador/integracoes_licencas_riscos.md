# Fornecedores independentes, integrações, licenças e riscos para o cotador

## 1. Quais fornecedores reais podem servir um CRM próprio?

### Takeaway

Pesquisa consultada em **12/11/2026**, para saúde e odonto no Brasil. Approvita é o candidato com oferta pública mais explícita de **API de preços para sistema próprio**; Simulador On-Line comprova uma oferta de integração de site; Planium e Kuint comprovam produtos white-label. Isso comprova ofertas anunciadas, não homologação técnica, licença assinada ou cobertura integral. Nenhuma API de catálogo de saúde desses candidatos foi encontrada com documentação técnica pública completa, SLA e direitos de armazenamento verificáveis juntos.

### Cited Findings

| Candidato | Oferta pública comprovada | Cobertura e atualização anunciadas | Limite da evidência / caminho de contratação |
|---|---|---|---|
| **Approvita** | API REST de consulta de valores de saúde e odonto; uso em CRM, site, chatbot e comparativos próprios. O fornecedor diz liberar acesso e documentação após conversa comercial. | Valores por operadora, região e tipo de plano; equipe mantém tabelas. A alegação de tempo real descreve consulta ao sistema, sem provar recaptura direta da operadora a cada chamada. | Preço depende de volume e caso de uso. Não há matriz pública completa por UF, operadora/modalidade, carências ou rede no contrato da API. Não encontrei OpenAPI público, SLA, versionamento, cache nem direitos de retenção após saída. **API comercial anunciada; documentação privada.** [API Approvita](https://approvita.com.br/api-approvita) |
| **Simulador On-Line** | SaaS de multicálculo saúde/odonto, tabelas, rede e carências. Anuncia integração do site do corretor às tabelas e cálculos, mediante avaliação e taxa única. | Planos Estadual e Nacional. Não apresenta nessa página uma matriz exaustiva de municípios, modalidades e operadoras, nem prazo contratual de atualização. | Publica assinatura mensal de **R$30 estadual / R$50 nacional para 1 usuário**. Esses preços são de SaaS, **não de API**; integração tem preço sob avaliação. O rótulo “Headless SaaS” no rodapé não substitui documentação ou licença de dados. [Página oficial](https://www.simuladoronline.com/) |
| **Planium** | Página própria de vendas personalizada para corretoras (**white-label**), conexão com operadoras/administradoras e produtos de venda digital, governança e retenção. | Site declara mais de 150 operadoras e exibe marcas como Amil, Hapvida, Allcare, Seguros Unimed, Qualicorp, MedSenior e Sami. | Uma operadora ser cliente da plataforma não prova que seu catálogo esteja disponível para qualquer corretora. Não encontrei catálogo nacional licenciável ou API pública de preços para terceiros. Preço e escopo dependem de proposta. [Planium](https://www.planium.io/) |
| **Kuint** | **Hannah**, jornada white-label de cotação e venda digital com geração de links e transmissão de propostas; **Soll**, assistente de cotação. | Soll anuncia 42 operadoras e presença em **SP, RJ e DF**, com coparticipação, coberturas e comparativos. | Não generalizar a cobertura da Soll para Hannah nem para catálogo exportável. A página não comprova API de dados, odonto, atualização contratual ou cache. Preço sob consulta. [Kuint](https://kuint.com.br/) |
| **Koter** | SaaS de cotação com PF, PME, adesão, saúde e odonto. Página de produto anuncia PDF com marca e link para cliente, equipe atualizando tabelas e algumas integrações ao vivo. | A homepage anuncia **mais de 200 operadoras**, enquanto a página do cotador mostra **30+**. Há divergência pública de escopo/contagem; confirmar lista efetiva por praça e produto. | API de operadora consumida pela Koter não equivale a API licenciada para o nosso CRM. Exportar clientes ou compartilhar uma proposta não equivale a exportar catálogo. Termos restritivos detalhados na seção 2. [Cotador](https://koter.app/produtos/cotador), [Homepage](https://koter.app/) |
| **Cotador Simplificado** | Anuncia cotações PF/PME, links com identidade da corretora e integrações por API, webhooks, CRM e sistemas personalizados. | Regras por operadora, região, faixa etária e carência. | Marketing de integração não esclarece quais recursos do catálogo a API entrega. Os termos públicos localizados têm como objeto **API de WhatsApp**, não licença do catálogo de planos. Não tratar esse documento como autorização para alimentar nosso cotador. [Sobre](https://cotadorsimplificado.com.br/sobre), [Termos encontrados](https://app.cotadorsimplificado.com.br/termos) |
| **SIMP / AgênciaLINK** | Aplicativo de simulação e envio de cotações, com acesso web/celular. | A oferta pública encontrada apresenta ferramenta de uso do corretor, sem matriz de fornecimento de dados. | Candidato a ferramenta pronta/personalização; não encontrei evidência de API pública licenciável para catálogos. Não confundir **SIMP**, **Simulador On-Line** e **Simpro**. [SIMP](https://www.simuladorpersonalizado.com.br/index.php) |
| **Cotador FM** | Plataforma comercial para cotação, rede, CRM e apresentação; canal comercial aceita parcerias e condições para corretoras. | Termos exigem confirmar condições nos materiais oficiais antes da contratação. | Negociar eventual feed/API autorizada é uma possibilidade comercial, não um produto comprovado. Endpoints internos observados não são documentação de uma API contratada. [Termos](https://www.cotadorfm.com.br/termos), [Suporte/comercial](https://www.cotadorfm.com.br/suporte) |

- **Falso positivo importante:** o site **Planium Bank** anuncia APIs para cobranças, recebimentos, comissões e integração financeira. Essa evidência não comprova API nacional de preços de planos de saúde. [Planium Bank](https://www.planiumbank.com.br/)

### Inferences

- **Primeira rodada de diligência recomendada:** Approvita e Simulador On-Line para alimentar o CRM existente; Planium e Kuint caso uma jornada externa/embutida com marca própria seja aceitável. Trata-se de seleção pela aderência da oferta pública, sem ranking de qualidade testada.
- Koter seria candidato apenas com **acordo específico escrito** para acesso ao catálogo por terceiro; sua assinatura comum não é substituto desse acordo. Cotador FM também merece consulta comercial pelo relacionamento já existente e pela continuidade dos identificadores, sem presumir disponibilidade da integração.
- O escopo ideal para a primeira cotação de fornecimento é a praça e o portfólio efetivamente vendidos pela Âncora, especialmente RJ, em vez de contratar “Brasil inteiro” sem matriz verificável.

### Gaps

- **i9Cotador:** buscas por “i9Cotador”, “i9 Cotador” e variações não identificaram fornecedor oficial confiável. Não recomendar, atribuir API, cobertura ou preço sem identificação do nome/domínio correto.
- **Simpro:** não foi comprovado como sinônimo do Simulador On-Line. Resultados homônimos de software de serviços de campo e tabelas de materiais médicos não provam uma API de cotação de planos. Usar o nome oficial Simulador On-Line na consulta comercial.
- Nenhum fornecedor foi contratado, contatado, autenticado ou testado. Não foram executadas cotações nem chamados endpoints restritos.
- Para todos: faltam confirmação contratual de catálogo por UF/município/operadora/modalidade, elegibilidade por entidade, produtos fechados/exclusivos, odonto, redes por registro de plano, documentos originais e campanhas.

## 2. O que os termos e o snapshot comprovam sobre uso e licença?

### Takeaway

Conta de corretor, capacidade técnica de obter JSON e permissão para enviar uma proposta ao cliente são permissões distintas de copiar uma base para outro sistema. O snapshot preserva evidência e pode orientar avaliação técnica; não permite concluir, sozinho, quem autorizou o fornecimento e quais reutilizações são licenciadas.

### Cited Findings

- **Koter, termos atualizados em outubro/2026:** §§15-16 apresentam licença revogável de uso da plataforma e vedam extração automatizada, cópia em massa, redistribuição e abastecimento de sistemas de terceiros/IA com dados do catálogo sem autorização prévia escrita. A restrição diz aplicar-se inclusive a titular da conta, tokens, API e automação. §12 permite tokens, mas sem garantia de nível de serviço; §17 permite exportar dados inseridos pelo usuário. §§7-8 admitem API, integração direta e automação assistida, atribuindo ao usuário cumprimento dos termos dos portais e conferência final. **São posições contratuais declaradas pelo fornecedor, não conclusão desta pesquisa sobre validade jurídica de toda cláusula.** [Termos Koter](https://koter.app/termos)
- **Cotador FM, versão 09/09/2026:** proíbe extrações automatizadas abusivas e revenda de acessos sem autorização; prevê limitação/bloqueio por abuso ou segurança. Afirma proteção dos materiais próprios e mantém dados/marcas de terceiros com seus responsáveis. Exige confirmação oficial de preço, rede, elegibilidade e demais condições. Não foi encontrada concessão pública de direito de copiar integralmente e republicar o catálogo em outro CRM. A palavra “abusivas” não foi convertida nesta pesquisa em proibição de qualquer automação, nem em autorização para a coleta existente. [Termos Cotador FM](https://www.cotadorfm.com.br/termos)
- **Simulador On-Line:** termos concedem licença temporária de material informativo e restringem cópia, transferência e espelhamento em outro servidor; admitem encerramento da licença e exclusão do material baixado. Também não garantem precisão, completude ou atualidade e não assumem compromisso de atualizar. A coexistência com uma oferta comercial de integração exige esclarecer o contrato específico que a rege. [Termos Simulador](https://www.simuladoronline.com/termos)
- **Snapshot local, coletado em 11/11/2026:** relatório informa 4.922 planos ativos, 61.952 preços e **362 referências textuais de fonte / 22 URLs**, com apenas **um PDF de rede** obtido. Há referências que são nomes de arquivos sem URL; ativo não foi equiparado a vigente; notas pendentes e material histórico foram preservados. **Essas referências não provam autorização de redistribuição nem que os documentos originais tenham sido integralmente auditados.** [REPORT.md](C:/Users/kyper/.codex/outputs/cotadorfm-2026-11-11/REPORT.md)
- **API.md local:** descreve rotas web e REST observadas em frontend autenticado, incluindo tabelas/relações do backend, projeções expandidas e limites de tratamento de 401/403. Trata-se de documentação da observação técnica, não de contrato de API, SLA ou licença pública. [API.md](C:/Users/kyper/.codex/outputs/cotadorfm-2026-11-11/API.md)
- A ANPD explica que dados pessoais relativos à saúde, quando vinculados a uma pessoa natural, são sensíveis; tratamento de dados pessoais exige hipótese legal, com regras próprias do art.11 para sensíveis. A agência também observa que acesso público não afasta a LGPD. Isso se refere aos dados das pessoas, não transforma tabela comercial genérica em dado clínico. [Perguntas frequentes ANPD](https://www.gov.br/anpd/pt-br/acesso-a-informacao/perguntas-frequentes)

### Inferences

- A permissão para uma captura original e eventual licença negociada precisam ser verificadas nos instrumentos efetivamente aceitos e nas autorizações específicas. Os termos públicos consultados não permitem julgar retroativamente a situação contratual do usuário.
- Campos `fonte`, `exportavel_pdf` ou `usar_na_ia`, nomes de arquivos, links ANS e logos são metadados de origem/funcionalidade; não são cadeia documental de titularidade nem sublicença.
- A garantia necessária para nosso uso é expressa: o fornecedor pode fornecer os dados à Âncora, autoriza armazenamento/cache e transformação, permite apresentação em interface/PDF próprios e esclarece marcas, documentos de terceiros e acesso dos corretores/tenants. Isso reduz incerteza; não elimina erros, indisponibilidade ou disputas.
- **Escopo comercial separado:** uso interno da Âncora por seus corretores é diferente de oferecer um SaaS a outras corretoras/tenants, sublicenciar catálogo ou cobrar de terceiros. A segunda hipótese precisa estar expressamente prevista; licença interna, PDF com marca e token técnico não comprovam autorização de redistribuição multi-tenant.
- Dados pessoais usados numa proposta precisam de análise própria de finalidade e base legal. Para consulta inicial de catálogo, preferir faixas/quantidades, município e perfil sem identificadores quando isso atender ao cálculo.

### Gaps

- Não foram fornecidos o contrato de assinatura, versão de termos aceita originalmente, autorização específica do titular do serviço nem acordos com operadoras. Não declarar que o catálogo é “nosso”, “livre”, “ilegal” ou que a autorização do usuário equivale à do fornecedor.
- As URLs do Planalto para Lei 9.610 e LGPD redirecionaram para uma verificação antiautomação; não se insistiu. Por isso esta nota evita emitir conclusão sobre proteção autoral de cada informação isolada e usa ANPD para as afirmações de privacidade.
- O link “Termos” da homepage Approvita retornou à homepage, sem texto contratual distinto na consulta. Licença efetiva, cache, direitos de marca, responsabilidade e saída permanecem pendentes de minuta.

## 3. O que negociar e operar para reduzir risco de desatualização e dependência?

### Takeaway

O caminho de menor fragilidade aparente é **fornecimento contratual e técnico explícito**, acompanhado de validação de vigência e origem. White-label reduz o trabalho de manter o motor, mas preserva dependência do fornecedor; dados locais autorizados melhoram continuidade, desde que o contrato permita e a validade comercial seja controlada.

### Cited Findings

- A Approvita anuncia API para uso no CRM/site e equipe mantenedora de preços, mas condiciona orçamento ao volume/caso de uso e documentação à liberação comercial. É necessário converter as promessas de atualização em obrigações mensuráveis. [API Approvita](https://approvita.com.br/api-approvita)
- Koter informa que preços salvos na proposta só atualizam quando solicitado, e os termos exigem conferência final e ressalvam falhas de portais/terceiros. Uma cotação persistida não é prova de vigência contínua. [Homepage](https://koter.app/), [Termos](https://koter.app/termos)
- O Cotador FM caracteriza dados como apoio comercial e exige confirmação dos materiais oficiais antes de contratar; não garante aceitação. Isso também impede tratar a troca de fornecedor como garantia automática da correção comercial. [Termos](https://www.cotadorfm.com.br/termos)

### Inferences

**Perguntas contratuais e de homologação propostas**, não fatos comprovados sobre fornecedores:

1. **Objeto e autorização:** a licença cobre preços, elegibilidade, carências, coparticipações, redes, entidades, campanhas e documentos ou só o total calculado? Existe autorização dos detentores das marcas e materiais para o uso proposto? É permitido mostrar ao cliente em nosso domínio/PDF, com nossa marca e para nossos corretores/tenants? Há restrição de sublicença, IA ou redistribuição?
2. **Armazenamento e histórico:** podemos baixar lote inicial, manter cache, banco normalizado, derivados e cópia para contingência? Qual TTL e prazo de expurgo? Podemos reter propostas, fonte e tabela histórica para auditoria após encerramento, com acesso restrito? Exportar nossos clientes é diferente de levar o catálogo do fornecedor.
3. **Cobertura verificável:** exigir anexo com operadora, registro de plano, produto, UF/município, modalidade, administradora, entidade e quantidade de vidas suportadas; separar tabela pública, canal exclusivo e preço que depende de cotação/aceitação individual.
4. **Atualização:** de onde vem cada campo, qual vigência e quando foi conferido? Qual prazo máximo entre recebimento do material oficial e publicação? Como chegam reajustes retroativos, suspensões de venda, correções de rede e campanhas? Há eventos/webhooks, cursor incremental, exclusões e replay? O que significa “tempo real” para cada operadora?
5. **Operação:** disponibilidade/SLA, suporte com prioridade comercial, recuperação, incidentes, limites por minuto/dia, custo excedente, chave por ambiente, sandbox, documentação de erros, versionamento, aviso prévio de mudanças e descontinuação. Identificar quando existe RPA/credencial de portal por trás de uma integração e quem autoriza e responde pelo bloqueio.
6. **Qualidade e responsabilidade:** validar amostra com materiais oficiais vigentes e perfis autorizados da praça da Âncora; testar limites de idade/vidas, MEI/CNPJ, adesão, IOF, carências, rede e odonto. Definir correção e comunicação de erro, responsabilidade proporcional, prazo de suporte e procedimento quando o dado estiver vencido/inconclusivo.
7. **Saída e continuidade:** formato de exportação de dados próprios, aviso de término, transição, assistência de migração, preservação autorizada de histórico, revogação de chaves e comprovação de exclusão de dados pessoais.
8. **Privacidade:** papéis de controlador/operador, finalidade, subprocessadores, localização, transferência internacional quando houver, retenção, exclusão, segurança e incidentes. Evitar mandar nome/CPF/documentos/declaração de saúde para uma API que só precisa de composição etária e município.

**Comparação dos caminhos**, como recomendação de engenharia/comercial:

| Caminho | Quando faz sentido | Condição necessária / risco que permanece |
|---|---|---|
| Feed/API licenciada de agregador | Preservar nosso CRM e centralizar integração | Licença de dados e cobertura aprovadas, não só token. Continua dependência de origem/fornecedor, erros e indisponibilidade. |
| White-label contratado | Colocar jornada comercial no ar sem manter todo motor | Validar domínio/marca, fluxo, integração, dados e saída. Não implica direito de exportar catálogo para reconstruir o motor. |
| Acordo direto de fornecimento com responsáveis pelo material | Portfólio prioritário ou produto/regra que agregador não cobre | Acordar formato, canal de atualização, uso permitido e responsável. Pode ser entrega periódica de documento, sem API. |
| Importação de PDFs/planilhas oficiais autorizados | Canal estável, autorizado e rastreável | Guardar documento/hash/vigência, revisar extração e ativação. Documento acessível e documento autorizado para republicação são questões distintas. |
| Scraping expressamente autorizado | Último recurso quando não existe canal estruturado | Autorização escrita, rotas/volumes combinados, respeito a bloqueio, mudança de layout e contingência; continua a ser tecnicamente frágil. |

- Controle interno recomendado: cada versão guarda fornecedor, ID original, documento/URL, data de obtenção, competência/vigência e revisão; comparação detecta alteração e exclusão; revisão comercial precede ativação. Dado vencido ou sem confirmação vira consulta pendente antes da proposta final. Este é desenho recomendado, não funcionalidade já comprovada de todos os candidatos.
- Não oferecer “atualizado e sem riscos”: apresentar **prazo de atualização contratado, origem comprovável, validade exibida, conferência final e contingência**. O 403 é sinal para interromper e esclarecer acesso; trocar tecnologia de extração sem ajustar autorização e contrato não resolve o problema de base.

**Texto proposto para solicitação comercial, para copiar; não foi enviado:**

> Olá! Somos a Âncora e já temos um CRM próprio. Procuramos fornecimento autorizado de dados para um cotador de saúde e odonto, inicialmente para uso interno da corretora e atendimento de clientes no RJ. Vocês oferecem API REST ou feed licenciado, além do uso no painel de vocês?
>
> Precisamos conhecer a cobertura por operadora, município, modalidade (PF, PME e adesão), administradora/entidade, vidas, preços, elegibilidade, carências, coparticipação e rede, indicando quais campos e modalidades a API realmente entrega. Podem fornecer documentação técnica, amostra sem dados pessoais e condições para um teste de homologação?
>
> Enviem também proposta com preços, implantação, limites e excedentes; origem dos dados e prazo de atualização; vigências e histórico; SLA e suporte; versionamento e aviso de descontinuação. A minuta precisa esclarecer autorização para armazenar/cachear dados, montar comparativos e PDFs com nossa marca, mostrar resultados em nosso domínio e reter propostas/histórico para auditoria, inclusive na saída do contrato. Precisamos saber quais direitos vocês podem conceder sobre dados, documentos e marcas de operadoras.
>
> Informem se alguma integração usa automação de portal e credenciais da corretora, quais autorizações são necessárias e como tratam bloqueio/indisponibilidade. Descrevam exportação, transição, dados pessoais, subprocessadores e exclusão. Caso a oferta para uma corretora seja diferente de licenciamento para SaaS com várias corretoras/tenants, separem os dois escopos e preços. Nosso interesse imediato é o uso interno; não presumimos direito de redistribuição.

### Gaps

- A seleção final depende de proposta e demonstração documentada com **RJ + operadoras/modalidades efetivamente vendidas**, preço total de API/integração e minuta de licença. Ainda não é possível escolher um vencedor com cobertura e SLA comprovados.
- Cache, réplica local, uso de marca própria, marcas das operadoras, exibição pública, direitos de histórico, versionamento e saída são **perguntas abertas** para as ofertas analisadas; não atribuir esses direitos por silêncio de uma página comercial.

