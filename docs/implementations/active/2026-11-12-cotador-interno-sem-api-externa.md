# Cotador interno da Âncora sem API externa

Data: 12/11/2026. Estado: **desenho operacional e plano; sem implementação ou ativação nesta entrega**.

Direção confirmada pelo Vinicios: construir e manter o cotador interno sem depender de API externa. O desenho abaixo dispensa API de cotação de outro fornecedor e não exige serviços externos de IA/OCR para processar os materiais. O CRM calcula e consulta seu próprio catálogo. A infraestrutura já existente permanece; o propósito desta restrição é a independência do fornecimento e processamento comercial, não afirmar que um sistema hospedado funciona sem infraestrutura de rede.

Esta direção substitui a avaliação de API de agregador como estratégia principal. A [pesquisa de fontes](<../../../reports/Fontes confiáveis para o cotador.md>) continua útil para identificar canais e limites; o [plano de vigiar o Cotador FM](2026-11-11-cotador-monitoramento-atualizacoes.md) não é a dependência operacional deste modelo.

## 1. O que significa ter um cotador próprio completo

Um catálogo interno completo precisa unir preços, regras, documentos, rede, controle de vigência, cálculo, comparação, proposta, histórico e uma operação de atualização. A tela é uma parte desse sistema. A completude deve ser declarada por oferta/modalidade/região que tenha dados efetivamente homologados, não pela quantidade de registros importados.

A Âncora mantém sua base e seu processo. A operadora/administradora continua sendo a autoridade sobre preço, condições e rede de seus produtos. Sem API externa, a informação nova chega por documento comercial, arquivo exportado ou confirmação oficial recebida pela equipe. A automação interna não descobre, por si só, uma alteração que nunca chegou à Âncora.

```mermaid
flowchart LR
  A[Materiais oficiais recebidos] --> B[Entrada de arquivos]
  B --> C[Leitura e validação locais]
  C --> D[Diferenças e pendências]
  D --> E[Revisão comercial]
  E --> F[Versão publicada]
  F --> G[Cotação no banco da Âncora]
  G --> H[Proposta e histórico]
```

## 2. Como obter os materiais

Designar um responsável por cada fonte/linha comercial e registrar seu canal: operadora, administradora ou assessoria autorizada. Solicitar os originais vigentes e alinhar o uso no CRM interno e nas cotações aos clientes, conforme os contratos existentes. Assinatura de outro cotador não substitui essa verificação.

Para cada conjunto comercial, reunir:

- Tabela de preços em Excel/CSV, quando disponível, ou PDF original; distinguir saúde/odonto e PF/PME/adesão.
- Início/fim de vigência, regiões/municípios, acomodação, coparticipação, modalidade e condições do canal.
- Manual comercial: idades, vidas, titulares, vínculos, entidade/profissão, perfil/tempo de empresa, documentação, carências, reembolso, taxas e promoções.
- Rede aplicável ao produto, segmentação e serviço, em arquivo autorizado. Guia da operadora serve à conferência, sem autorizar copiar automaticamente sua base inteira.
- Boletins de alteração, suspensão de venda e substituição de tabelas, incluindo a instrução sobre qual versão deixa de valer.
- Contato responsável por confirmar dúvidas e fornecer correções.

Começar pelo portfólio efetivamente vendido pela Âncora no RJ. Os canais documentais identificados na pesquisa incluem Qualicorp, SulAmérica, Hapvida SP/RJ, CORPe, Allcare e ASSIM. A ordem depende dos contratos e vendas reais da Âncora; as contagens do snapshot não medem sua carteira.

Documentos de e-mail/WhatsApp comercial podem ser depositados por upload em uma entrada única. Não misturar documentos pessoais de clientes com materiais de catálogo. Link de portal ou aviso informal sem preço/regra completos gera tarefa de obtenção, não dado comercial confirmado.

## 3. A base que a equipe precisa manter

| Conjunto | Dados indispensáveis |
|---|---|
| Fonte e documento | Emissor, canal, responsável, original, hash, data de recebimento, competência/vigência e indicação de uso autorizado |
| Produto e variante comercial | Operadora/registro, produto/ANS quando identificado, administradora, entidade/canal, modalidade, região, acomodação, coparticipação, abrangência e identificador interno |
| Preços | Valores exatos em centavos, faixa de idade, unidade/contexto de vidas, composição, prioridade e vigência; taxas e opcionais separados conforme a fonte |
| Regras | Critérios explícitos, exceções, documentação, carências/reduções, limites e restrições; campo não informado permanece pendente |
| Rede | Unidade, identificação, município, tipo, vínculo com produto, serviços/restrições, fonte e competência; preservar diferenças da mesma unidade entre planos |
| Publicação | Versão, aprovador, evidência por campo relevante, mudanças, data efetiva, situação e motivo de bloqueio |
| Cotação | Perfil mínimo necessário, produto/versão escolhidos, cálculo por vida, condições apresentadas e snapshot imutável |

Produto ANS não é uma tabela comercial única. Um mesmo produto pode ter diversas ofertas por canal, entidade, região e grupo. Não unificar por nome parecido nem inferir que faixa de preço “59+” é limite de aceitação. Preços por pacote/quantidade também não podem ser tratados automaticamente como preço unitário.

O arquivo original deve continuar consultável: cada preço aponta para sua célula/linha/página; cada regra, para o trecho que a sustenta. A pessoa consegue conferir sem procurar em dezenas de PDFs.

## 4. Quem faz o quê

São papéis operacionais, não necessariamente novas contratações. Minha recomendação é dividir preparação e conferência das mudanças comerciais entre duas pessoas.

| Papel | Rotina e responsabilidade |
|---|---|
| Responsável pela fonte | Receber boletins/tabelas, solicitar o que falta, confirmar a vigência e manter contato com o canal comercial |
| Curador do catálogo | Enviar originais, identificar contexto, corrigir extração com evidência e organizar pendências |
| Revisor comercial | Conferir alterações de preço/regra/rede, testar os casos afetados e aprovar ou devolver com motivo |
| Corretor | Consultar a versão publicada e sinalizar divergência com produto/versão e evidência, sem editar preço por conta própria |
| Vinicios / Super-admin | Governar o recurso, permissões, fontes, parâmetros, suspensão/publicação e rollback; acompanhar a saúde da operação |

Os papéis de curadoria/revisão devem operar no escopo autorizado da Âncora, sem conceder Super-admin à equipe inteira. Quem pode preparar, revisar e publicar é configuração a aprovar na implementação. O piloto continua restrito ao Vinicios até autorização específica de expansão.

## 5. Fluxo de atualização de ponta a ponta

1. **Receber:** o responsável coloca o original na entrada e informa fonte/canal/modalidade e a vigência que constar no documento. Arquivo repetido é reconhecido pelo hash.
2. **Preparar:** um job interno identifica formato/modelo, extrai conteúdo e propõe os campos. Preço de arquivo estruturado é preferível à leitura de imagem. Tipo de arquivo novo, senha, layout incompatível ou dado ambíguo entram em pendência.
3. **Validar:** checar tipos, centavos, moedas, faixas, grupos, municípios, datas, referências, linhas faltantes, duplicatas e conflitos. Não executar macros nem fórmulas arbitrárias de documentos recebidos.
4. **Comparar:** mostrar inclusões/alterações/ausências contra a versão anterior, conservando o antes/depois e o contexto. Diferença de metadado técnico não deve se tornar falso reajuste.
5. **Revisar:** curador trata pendências e revisor confere as alterações comerciais contra o original. Confiança alta do OCR ou aprovação anterior do mesmo ID não substituem essa revisão.
6. **Testar:** executar cenários afetados e regressões, confrontando valores com o material oficial. Desconto, taxa, requisito ou preço ausente nunca são inventados para fazer o cenário passar.
7. **Aprovar/agendar:** vincular a aprovação ao hash do conteúdo, contexto e vigência. A mudança fica pronta para a data aprovada; resolver sobreposições e substituição antes da promoção.
8. **Publicar:** trocar atomicamente a versão comercial autorizada; atualizar o catálogo do corretor e registrar auditoria. Falha de importação não altera o catálogo publicado.
9. **Acompanhar:** avisar dentro do CRM sobre alterações relevantes e pendências. Propostas passadas mantêm seu snapshot; novas formalizações usam a versão vigente conferida.

Estados do conteúdo: recebido → em extração → aguardando conferência → aprovado → agendado/publicado → substituído/expirado. Duplicado, rejeitado, bloqueado e erro de extração devem ter motivo e tratamento explícitos. O estado do job é separado do estado comercial do material.

Uma tabela futura não deve ser confundida com alteração já efetiva no perfil cotado hoje. O sistema precisa conservar a data e o alcance da mudança; as políticas de agendamento e suspensão por impacto devem ser confirmadas antes do código.

## 6. O que automatizar sem API externa

| Automatizar internamente | Manter confirmação humana |
|---|---|
| Detectar arquivo novo enviado à entrada/pasta administrada | Garantir que o canal enviou os materiais atuais e completos |
| Identificar duplicatas e organizar por fonte/modelo | Confirmar identidade de produto/canal quando não for inequívoca |
| Ler CSV/Excel e texto de PDF localmente | Conferir preço/regra ambíguos, novo layout e exceções |
| OCR local de PDF escaneado, se a ferramenta for aprovada | Conferir valores da imagem e a evidência do reconhecimento |
| Validar campos, comparar versões e montar a fila de mudanças | Aprovar o conteúdo comercial e esclarecer regras ausentes |
| Rodar testes e verificar vencimentos | Confirmar material substituto e suspensões com o fornecedor |
| Publicar versão já aprovada na data programada | Autorizar a promoção e o alcance da alteração |
| Criar lembretes internos, tarefas e indicadores reais | Tratar o que está atrasado e manter os responsáveis definidos |
| Preservar histórico, trilha de auditoria e permitir rollback | Decidir o que está comercialmente liberado para vender |

Não há necessidade de usar IA para ler todas as tabelas. Começar com importadores por modelo e extração local reduz dependências e facilita testar o resultado. PDF escaneado exige OCR local ou digitação assistida com revisão; ferramentas adicionais não foram instaladas. Modelo local de IA, se futuramente fizer sentido, é opcional e precisa de avaliação própria de recursos/qualidade. Nenhum serviço externo de IA/OCR é requisito deste plano.

A primeira entrega usa upload/entrada de arquivos. Recebimento automatizado de e-mails ou sincronização de pasta poderá ser desenhado separadamente se desejado e autorizado; não há conexão nova de e-mail, WhatsApp, Google Drive ou portal nesta proposta já ativada. Dados continuam chegando de fora, mas a cotação não consulta um fornecedor externo a cada cálculo.

## 7. Rotina sustentável da equipe

Cadência operacional inicial proposta, a ajustar ao volume e aos canais reais:

- **Todo dia útil:** responsável confere comunicações comerciais e materiais novos; curador trata a entrada e a fila de erro; revisor avalia mudanças que precisam entrar em vigor. O sistema mostra pendências, responsáveis e datas reais.
- **A cada arquivo recebido:** processar por evento, sem ficar relendo a mesma tabela. Gerar alerta interno para mudança material ou ausência de informação obrigatória.
- **Diariamente, em segundo plano:** checar vigências, publicações agendadas, documentos sem conferência dentro da política aprovada e falhas de processamento; criar tarefas internas para o responsável.
- **Semanalmente:** reconciliar o portfólio prioritário com os canais oficiais, conferir cenários reais sem dados pessoais e revisar fontes que pararam de enviar material.
- **Mensalmente e a cada campanha/mudança comunicada:** revisar portfólio, calendários, canais, rede, modelos de documento e casos que exigiram intervenção. Calendário mensal não substitui boletim imediato.

O painel precisa responder: quais ofertas estão vendáveis, quais têm atualização pendente, o que vence, quem deve agir e qual foi a última conferência íntegra. Definir metas de atendimento por categoria depois de medir a operação; não prometer “dez minutos por dia” ou cobertura nacional completa sem conhecer a carga.

Uma conferência interna sem documento novo não reinicia automaticamente a vigência informada pelo emissor. Ausência de data final também não autoriza inventar prazo: registrar o que a fonte informa e definir a política de reconfirmação com a direção/canal.

## 8. Rede credenciada exige um processo próprio

Para rede inteiramente interna, obter arquivos autorizados e identificáveis por produto/serviço e manter suas alterações. É um esforço diferente de importar preços. O catálogo anterior tinha mais de dois milhões de vínculos plano-unidade; converter isso em cadastro interno não garante atualidade.

Quando a fonte só disponibiliza pesquisa online e não oferece arquivo, a equipe precisa obter fornecimento autorizado, cadastrar/conferir um recorte ou manter o guia oficial como referência externa claramente identificada. Sem evidência suficiente, não anunciar a rede interna como completa. A decisão de formalizar depende da informação relevante ao caso estar confirmada; não usar rede genérica da operadora como rede de todo produto.

Arquivos públicos da ANS podem auxiliar a conferência sem uma integração de API; continuam com os limites de produto, competência e cobertura descritos na pesquisa. CNES e terminologias também não comprovam credenciamento. Nem toda operadora fornecerá todos os campos no mesmo formato, e isso precisa aparecer na cobertura por fonte.

## 9. Aproveitamento do CRM e fronteiras técnicas

Reutilizar o piloto atual: interface de cotação, cálculo em centavos, comparação, condições/rede sob disclosure, catálogo privado e snapshots. Evoluir o módulo de catálogo e criar a operação documental, sem reconstruir tudo nem usar o snapshot de terceiro como fonte permanente automaticamente homologada.

Proposta técnica com a infraestrutura já existente:

- Banco próprio da aplicação para catálogo normalizado, regras, estados, permissões, revisões e índices. Manter contratos de tenant e fonte no servidor.
- Armazenamento privado para originais, evidências e versões. Metadados de captura separados da identidade comercial; controlar permissões e retenção.
- Jobs internos duráveis por documento/partição, com idempotência, checkpoints e lease renovável. Não processar arquivos longos dentro da requisição da tela nem manter transação aberta durante extração.
- Adaptadores para modelos de PDF/planilha, validação no servidor e suíte de cenários. Reaproveitar bibliotecas de extração já presentes; instalação adicional só com autorização.
- Rascunho normalizado separado de publicação. Leitor compatível com as versões existentes e publicação por troca de ponteiro após validar os artefatos.
- Trilha auditável para envio, correção, revisão, publicação, suspensão e exportação; jobs automáticos identificados como serviço, sem fingir ação humana.
- Componentes e tokens compartilhados do design atual. Entrada, comparação, fila e evidência em telas operacionais simples; novas animações seguem `transitions-dev`.

O compilador atual tem data e contagens específicas do snapshot de 11/11: deve virar importador parametrizado, validando a contagem real de cada documento/execução. Aprovações precisam acompanhar o hash comercial/contexto, não apenas a lista de IDs. Essas são mudanças futuras, não funcionalidades já concluídas.

## 10. Qualidade, bloqueios e recuperação

Manter a decisão aprovada de mostrar pendências e bloquear proposta final até revisão autorizada (DEC-178 / BR-098). Não colocar selo de conferido apenas porque a importação terminou ou a conta do emissor estava ativa.

Critérios mínimos de homologação:

- Novo material tem fonte/contexto identificados, original e vigência coerentes; campos essenciais não foram completados por suposição.
- Preço por vida e total fecham em centavos; faixas, grupos, taxas e exceções são testados nos limites.
- Todos os campos comerciais alterados foram conferidos; divergências e linhas sem interpretação não entram como aprovadas.
- Condições e rede relevantes são rastreáveis, e a prontidão reflete o que efetivamente foi confirmado.
- Publicação não altera propostas, vendas e documentos históricos. Corrigir um catálogo não corrige retroativamente o que já foi entregue.
- Duas revisões concorrentes não sobrescrevem decisões; mudanças de versão/bloqueio são reconferidas no servidor antes da proposta.
- Falha, arquivo vazio, layout novo, malware suspeito ou duplicata não apagam ofertas em massa nem trocam o preço publicado.
- Produto vencido ou informação obrigatória não confirmada fica com motivo e tarefa responsável; a política de vencimento e suspensão deve ser aprovada e configurável.

Rollback recupera uma versão técnica/comercial ainda válida. Não deve restaurar uma tabela vencida como condição de venda corrente. O histórico permanece disponível com identificação de versão e data.

## 11. Implantação recomendada

| Etapa | Entrega | Condição para avançar |
|---|---|---|
| I0: abastecimento e responsabilidades | Escolher 3–5 ofertas/linhas prioritárias do RJ; obter os materiais atuais, permissões de uso e os responsáveis | Cada oferta tem pacote documental suficiente e pendências conhecidas |
| I1: central de materiais | Upload, arquivo privado, hashes, metadados, fonte/contexto e fila | Originais e versões são recuperáveis sem dados de clientes |
| I2: importadores e conferência | Planilhas/PDFs dos modelos reais, validações, antes/depois e evidência | Resultados são reproduzíveis e layouts desconhecidos não geram aprovação silenciosa |
| I3: publicação e cotação | Revisão autorizada, agendamento, histórico, prontidão e proposta | Só conteúdo homologado e vigente é formalizado; regressões e casos comerciais passam |
| I4: automação operacional | Jobs por arquivo, vencimentos, lembretes, tarefas, retomada e painel de saúde | A equipe consegue manter o recorte sem intervenção de desenvolvimento a cada tabela |
| I5: expansão de cobertura | Mais modelos, operadoras, modalidades e rede; posterior expansão da equipe usuária | Há fontes, capacidade de conferência e permissão para cada novo recorte |

Primeiro homologar ofertas completas, em vez de tentar aprovar os 4.922 registros herdados de uma vez. A suíte de 5.292 totais já comparados ajuda a proteger o motor, mas não homologa as novas fontes nem substitui a conferência comercial. Medir tempo de curadoria, volume de pendências e taxa de erro antes de estimar prazo/custo de expansão.

## 12. Decisões para a implementação

**Confirmado:** preferência por cotador interno sem API externa. **Já aprovado:** bloqueio de proposta para condição pendente. **Proposto neste documento:** fontes/documentos do primeiro recorte, pessoas/papéis, revisão entre duas pessoas, cadência, permissões, política de reconfirmação e impacto de tabelas futuras.

Antes de escrever código, validar essas propostas no processo `grill-with-docs`, consultar o contexto do módulo e as guias locais do Next.js e registrar as decisões pertinentes. Não introduzir dependências, integrações, envio de mensagens ou mudanças de acesso por inferência. Manter capacidade configurável e reversível no Super-admin, com auditoria.

Esta entrega apenas documenta o modelo e o processo da equipe. Não conecta caixas de e-mail, não instala OCR/IA, não agenda jobs, não altera dados de produção e não contrata fornecedor.
