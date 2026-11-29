# Monitoramento contínuo de atualizações do Cotador FM

Data: 2026-11-11. Estado: **plano de implementação; monitoramento não instalado nem agendado**.

Objetivo: consultar periodicamente os recursos autorizados do Cotador FM, identificar alterações nos dados e na interface, mostrar o antes/depois e preparar versões revisáveis para o nosso cotador. A detecção será automática; a publicação de mudanças comerciais continuará sujeita à revisão definida em DEC-178 / BR-098.

## 1. Contrato de resultado

O sistema deve responder: o que mudou, em qual produto, quando foi observado, qual evidência sustenta a mudança, quais cotações podem ser afetadas e qual ação está pendente. O limite de acesso continua sendo o piloto do corretor Vinicios no tenant configurado. Monitorar a fonte não amplia a liberação do nosso cotador para outros usuários.

“Qualquer atualização” significa qualquer diferença observável dentro do escopo cadastrado e efetivamente coletado. Polling não garante capturar uma mudança que apareceu e desapareceu entre duas consultas. Alterações internas, áreas inacessíveis, documentos sem URL e recursos sem paginação completa não têm cobertura comprovada. O painel deve mostrar essas lacunas, nunca declarar cobertura de 100% sem denominador.

Não inclui atualização de clientes, coleta de conversas, alteração de registros na origem, salvamento de simulações, propostas ou mensagens. Os cenários de teste continuam sintéticos e sem CPF/CNPJ real.

```mermaid
flowchart LR
  A[Agendamento e execução manual] --> B[Coleta autorizada]
  B --> C[Validar cobertura e integridade]
  C --> D[Comparação por entidade e campo]
  D --> E[Histórico e aviso no CRM]
  D --> F[Versão candidata privada]
  F --> G[Revisão comercial]
  G --> H[Publicação atômica e reversível]
```

## 2. Base existente e mudanças necessárias

O piloto publicado em `357e2353` já oferece catálogo privado em R2, hashes, cálculo em centavos, revisão/ocultação no Super-admin, snapshots de proposta e gate de usuário/tenant/papel. A referência inicial possui 4.922 planos, 61.952 preços, 61.741 detalhes e 2.228.042 vínculos com 7.483 unidades. São contagens do snapshot de 11/11, não limites permanentes.

| Reuso | Ajuste necessário para acompanhamento contínuo |
|---|---|
| Capturas e cliente de leitura já usados | Transformar a coleta em adaptador determinístico, com contratos de autenticação, paginação e cobertura |
| `scripts/compile-quote-pilot.py` | Remover data e contagens fixas do snapshot; validar contra manifestos e contagens da execução atual; aceitar aumentos e reduções reconciliados |
| `scripts/publish-quote-pilot.ts` | Separar envio de artefatos de promoção; criar publicação administrativa no servidor, sem depender de CLI nem atribuir ações automáticas a uma pessoa |
| `src/features/global-catalog/pilot/server.ts` | Suportar manifesto versionado e manter leitura das versões antigas; respeitar bloqueios comerciais detectados pelo monitor |
| `reviewedPlanIds` na configuração | Evoluir aprovação por UUID para aprovação vinculada ao conteúdo comercial exato; UUID igual não garante regra/preço igual |
| R2 e Postgres existentes | Guardar evidências privadas, execuções, diferenças, revisões e ponteiros de versão com isolamento e auditoria |
| Padrões de cron/Coolify e leases existentes | Adicionar execução durável e retomável; o lease curto atual não possui heartbeat/fencing suficientes para uma coleta longa |

O `reverse-api-engineer` fica como ferramenta assistida de descoberta e reparo quando a origem mudar de contrato. A rotina normal usa o cliente validado, sem um agente de IA navegando do zero a cada execução. O agent headless anterior não herdou a sessão e parou no login; isso não constitui um cliente de produção pronto.

## 3. Cobertura por área

| Área | Identificar automaticamente |
|---|---|
| Planos | Inclusão, ausência, ativação/inativação confirmada, código, nome, modalidade, contrato, acomodação, coparticipação e abrangência |
| Preços | Valor exato, faixa etária, quantidade/contexto de vidas, prioridade, vigência, inclusão, retirada e conflitos de tabela |
| Regras | Carências, elegibilidade, documentação, idade, vidas, titulares, formação do grupo, CNPJ, taxas, reembolso, campanhas e todos os tipos de detalhe, inclusive novos |
| Comercialização | Municípios, regiões, entidades, administradoras, perfis e vínculos; atendimento e comercialização continuam conceitos distintos |
| Rede | Inclusão/retirada de vínculo, unidade, endereço, contatos, serviços, especialidades, cobertura contextual, competência e conferência |
| Catálogos auxiliares | Operadoras, administradoras, entidades, profissões, cidades, hospitais e intervalos etários |
| Documentos e logos | URL, metadados e conteúdo binário quando a leitura for autorizada; detectar substituição de arquivo mesmo com URL igual |
| Interface | Áreas conhecidas, campos, opções de select, obrigatoriedade, dependências condicionais, rotas e comportamento das respostas |
| Vigência | Entrada/saída de vigência pelo relógio, mesmo sem mudança de conteúdo; registrar como transição temporal, separada de atualização da fonte |

Preservar cada universo: operadoras da tela principal, da rede e da elegibilidade têm conjuntos diferentes. Na captura inicial eram 41/43/43; cidades e administradoras também divergem entre áreas. Unificar essas listas silenciosamente produziria falsas inclusões/remoções.

## 4. Frequência e compromisso de cobertura

Cadência inicial **proposta**, configurável no Super-admin e condicionada à medição de carga e limites da fonte:

| Consulta | Cadência proposta | Garantia pretendida |
|---|---|---|
| Sinais leves: IDs, totais, metadados e versões, onde existirem | 15 minutos | Identificação antecipada de sinais; não prova ausência de mudanças nos filhos |
| Conteúdo completo de planos e preços | 1 hora | Verificar todos os preços conhecidos, mesmo sem alteração do timestamp do plano |
| Conteúdo completo de regras/detalhes e catálogos auxiliares | 6 horas | Encontrar alteração de regra que não atualize o plano pai |
| Reconciliação completa de rede e binários acessíveis | 24 horas, em janela distribuída | Cobrir todos os planos/arquivos conhecidos, sem depender do contador resumido |
| Percurso de campos/selects e cenários sintéticos conhecidos | 24 horas | Detectar mudanças nos caminhos exercitados; não equivale a todos os estados possíveis |
| Auditoria de cobertura do inventário inteiro | Semanal | Revisar recursos, áreas e casos não cobertos e medir divergências entre áreas |

Um sinal pode antecipar a coleta do produto afetado. Toda área mantém também sua varredura completa periódica: timestamp, contagem e resumo não substituem conteúdo. A rede tinha 1.003 diferenças entre resumo e detalhe; manter a contagem não garante que os mesmos prestadores continuem presentes.

O atraso esperado é intervalo da área + duração da coleta + eventuais falhas. Sem um changelog/webhook confiável oferecido pela própria fonte, não anunciar atualização instantânea. Se esse recurso vier a existir e for autorizado, ele poderá antecipar buscas; as reconciliações continuam como verificação independente.

Antes da ativação, medir requisições, bytes realmente transferidos, duração, memória e 429/5xx por área. Uma varredura de rede já envolve aproximadamente 4.922 consultas quando há uma página por plano. O lote comprimido atual ocupa cerca de 337 MB; isso é tamanho de armazenamento, não medição de tráfego HTTP. Não repetir essa coleta a cada 15 minutos nem estimar custo de nuvem a partir desse tamanho.

## 5. Coleta confiável e autenticação

1. Cadastrar uma fonte governada, vinculada ao tenant/piloto no servidor, com conta autorizada e referência privada da credencial. Segredo e sessão não entram em Git, manifesto de negócio, logs, prompts ou navegador do CRM.
2. Reutilizar apenas endpoints e operações de leitura observados/autorizados. POST de RPC de consulta deve estar em allowlist explícita; login é uma operação de autenticação distinta. Nunca liberar qualquer POST só porque veio do navegador.
3. Usar requests determinísticos e paginação validada. Navegador isolado somente para autenticação/percursos que precisem dele; nada de depender da janela aberta no computador do usuário.
4. Renovar sessão somente pelos mecanismos normais da fonte. 401/403 interrompe a área e gera `auth_required`; captcha/2FA exige intervenção humana. Não trocar role/chave, repetir senha indefinidamente ou procurar acesso alternativo.
5. Aplicar limite global de requisições por fonte, inclusive entre workers. Começar conservador: até duas requisições simultâneas e no máximo um início por segundo, como configuração técnica a calibrar; reduzir diante de 429 e respeitar `Retry-After`. Até três tentativas transitórias com backoff/jitter e orçamento total. Sem retry infinito.
6. Conservar checkpoint por página e partição, hash, IDs, origem, horário e versão do adaptador. Reconciliar pais e filhos independentemente. A paginação já observada pode repetir a última página ou devolver mais linhas que o limite; deduplicar por identidade e detectar repetição, sem concluir que `rows < limit` é prova suficiente de fim.
7. Registrar cobertura por área: esperado, lido, válido, rejeitado, pendente e motivo. Recurso sem total/cursor recebe cobertura desconhecida. Ausência não é uma remoção confirmada.
8. Como a origem não ofereceu snapshot transacional, verificar marcos/IDs/contagens antes e depois. Quando mudarem durante a coleta, repetir a partição até uma leitura reconciliada dentro do orçamento; caso contrário, marcar instável e impedir promoção desse grupo. Não prometer atomicidade da fonte.

Documentos externos exigem allowlist de host, validação de redirects/DNS, limites de tamanho/tempo e proteção contra SSRF. URL nova fica pendente de autorização do conector. `ETag`/`Last-Modified` só são otimizações depois de confirmar seu comportamento; revalidar conteúdo periodicamente para detectar arquivo alterado sob a mesma URL. Referência sem URL continua lacuna visível.

## 6. Comparação e vocabulário proposto

- **Execução**: tentativa identificável de coletar um conjunto de áreas, com checkpoints e cobertura próprios.
- **Última leitura íntegra**: execução completa e reconciliada de uma área. Não confundir com a hora da última tentativa ou última resposta 200.
- **Observação de mudança**: diferença comprovada entre conteúdos comparáveis de duas leituras, com antes/depois e evidência.
- **Versão candidata**: conjunto revisável, ainda sem autoridade para substituir a versão comercial publicada.
- **Aprovação comercial**: decisão autorizada sobre um conteúdo específico, com autoria, motivo e evidência; não é atributo permanente do ID do plano.
- **Suspensão comercial**: impedimento reversível de nova formalização para um produto afetado por mudança material ainda não revista.

Termos propostos neste plano; consolidar em `CONTEXT.md` quando os contratos de implementação forem validados. Não registrar escolhas propostas como decisões já aprovadas.

Manter três hashes com funções diferentes: bytes da resposta para evidência; objeto canônico para comparar registros; conteúdo comercial para vincular aprovação e prontidão. Excluir do hash comercial somente metadados técnicos explicitamente classificados. Preservar vigências, competência, confirmação, ordenação de regra e datas comerciais. Campo novo desconhecido gera diferença estrutural e revisão, nunca descarte silencioso.

Normalizar ordem de chaves e representações financeiras sem float. Ordenar arrays apenas quando representarem conjuntos; conservar ordem significativa. A mudança de `capturedAt` do coletor ou da ordem das chaves não deve produzir um alerta de reajuste. O `_capture` atualmente embutido nos shards de rede deve ser separado da identidade semântica do conteúdo, conservando sua proveniência em manifesto.

Identidade sempre inclui a fonte e o contexto: plano por ID; preço por ID e dimensões de contratação; detalhe por ID; vínculo por plano + unidade + contexto. A mesma unidade pode ter dados/serviços/isenções diferentes por plano: não reduzir os 62.624 hashes contextuais observados a um cadastro global sobrescrito. Mesmo código com ID novo sugere possível substituição, mas não autoriza fusão automática.

Exemplo de evento: fonte, execução, entidade, produto, caminho do campo, valor anterior, novo valor, hash anterior/novo, primeira/última observação, vigência, classificação, evidência privada e estado de revisão. Informação ausente, `null`, vazia, falsa e zero continuam distintas quando a fonte as distinguir.

Comparar a leitura nova com a última leitura íntegra para descobrir o delta; compará-la também com a versão publicada para manter a pendência comercial. Não sobrescrever a referência publicada apenas porque um coletor terminou.

## 7. Classificação, bloqueio e publicação

| Tipo | Tratamento proposto |
|---|---|
| Preço, vigência, faixa, quantidade de vidas ou regra de cálculo | Alerta comercial, nova revisão e suspensão de nova formalização afetada |
| Elegibilidade, idade, grupo, carência, coparticipação, taxa ou documento obrigatório | Mesmo bloqueio; reavaliar os perfis que dependem da condição |
| Rede, serviço, região ou confirmação comercial | Revisão material; bloquear a prontidão afetada, sem afirmar equivalência de redes |
| Nome, logo ou formatação sem efeito comprovado na contratação | Pendência informativa, sem herdar classificação cosmética para campos desconhecidos |
| Item não encontrado | Candidato a ausência; confirmar em duas leituras completas e, quando permitido, consultar o status do ID conhecido; não apagar |
| Quebra de schema, permissão, total ou cobertura | Incidente do conector; suspender promoção, preservar o último catálogo e informar a lacuna |

A suspensão automática por mudança material é uma política **proposta** para aprovação na implementação. Não significa publicar o preço novo. Até revisar, a tela pode identificar o valor anterior como “Último valor aprovado; atualização em revisão”, com data, sem apresentá-lo como valor recém-confirmado na fonte. Se a atualidade do preço não puder ser sustentada, não o rotular como vigente.

Reaproveitar uma aprovação apenas se o hash comercial e os critérios relevantes forem idênticos. Alteração material invalida aprovação e prontidão afetadas. O atual `reviewedPlanIds` não é suficiente. A migração inicial não converte autorizações antigas em aprovações de conteúdos novos; o piloto atual tem zero produtos homologados automaticamente.

Nenhuma falha, resposta vazia suspeita ou execução parcial produz exclusão em massa ou “sem novidades”. Pode gerar aviso de incidente e evidência provisória, mas não um delta comercial confirmado de remoção. Preservar o último dado e mostrar a data da última verificação íntegra. A fonte indisponível exige política explícita de validade para continuar formalizando; não inventar um prazo comercial.

Publicação: validar dependências do produto (plano, preços, regras, referências e rede aplicável), rodar testes, carregar artefatos privados, ler de volta e conferir hashes; então trocar o ponteiro em transação curta com comparação da versão esperada. Se houver coleta/revisão mais nova, abortar a promoção antiga. Não promover um produto com dependência incompleta; uma política futura de promoção parcial precisa de unidades e dependências explícitas.

Propostas/snapshots históricos continuam imutáveis. Nova formalização recalcula na versão autorizada. Não alterar preço de lead, venda ou contrato já registrado. Identificar histórico afetado para nova conferência, com acesso escopado. Não é possível revogar um PDF que já foi baixado fora do sistema.

## 8. Execução, armazenamento e estados

Worker próprio para coleta no ambiente Coolify existente, separado das requisições da tela e do worker de WhatsApp. Agendamento apenas enfileira trabalhos em Postgres; workers executam por área/partição com limites. Sem introduzir Redis, BullMQ ou novo provedor por suposição: a API consultada possui Fastify, não uma fila genérica comprovada para esta finalidade.

Propor registros `source_connections`, `source_scan_runs`, `source_scan_partitions`, `source_change_events`, `source_review_decisions`, `source_catalog_releases` e outbox de notificações. Aproveitar tabelas já existentes quando houver equivalência real, após o contexto de módulo. Identidade de serviço nas execuções automáticas; autoria de pessoa somente na ação que ela realizou. Não criar um bot com privilégios de Super-admin para contornar autenticação.

Estado da execução: `queued → running → succeeded | partial | failed | auth_required | canceled`. Resultado sem mudanças é atributo de uma execução íntegra, não substitui seu estado. Estado comercial separado: `observed → pending_review → approved | rejected → published | superseded`. Uma área pode ter concluído enquanto outra exige autenticação.

Lease com heartbeat, expiração, dono e fencing token por fonte/partição; checkpoint e conclusão só são aceitos do dono vigente. Retomar após crash e limitar reexecução. Não manter transação ou socket do banco aberto durante navegação/download. Desligar o monitor cancela novos trabalhos e faz os em andamento pararem no próximo checkpoint; a trava comercial continua verificada na formalização.

R2 privado para evidências e conteúdo; Postgres para estados e índices. Deduplicar conteúdos por hash, com metadados da captura fora do blob estável. Uma evolução do manifesto pode apontar blobs imutáveis compartilhados; o leitor deve validar prefixo permitido e hash e continuar aceitando o formato atual. Começar com a compatibilidade atual se necessário, medindo o custo de republicar shards, antes de otimizar.

Definir quotas por fonte para requisições, bytes, duração, navegador e armazenamento. Retenção de evidências e coleta de lixo exigem política aprovada e referências/pins: nunca remover conteúdo necessário a versão publicada, revisão, rollback ou snapshot histórico. Nenhum segredo em captura bruta distribuída; sanitização e autorização também se aplicam ao download de evidências.

## 9. Experiência e governança

Super-admin em `/super-admin/catalogo`: fonte, áreas monitoradas, liga/desliga, frequência, orçamento, última tentativa, última leitura íntegra por área, próxima execução, cobertura e incidentes. Ação principal: **Revisar alterações**. Execução manual e configuração ficam como ações secundárias.

Lista de alterações com filtros por operadora, produto, categoria, período e estado. Abrir item mostra antes/depois, evidência, vigência, produtos afetados e motivo do bloqueio. Aprovador pode aprovar, rejeitar, pedir nova captura e restaurar versão anterior, sempre com motivo e auditoria no servidor. A interface deve detectar uma revisão desatualizada em vez de sobrescrever a decisão de outra pessoa.

Corretor Vinicios: aviso contextual no produto afetado, data real da conferência e possibilidade de abrir o resumo da mudança. Início com notificações dentro do CRM para esse piloto e Super-admin; não enviar e-mail/WhatsApp nem ampliar destinatários automaticamente. Alertas deduplicados por entidade/hash evitam repetir o mesmo aviso em cada varredura; incidente de autenticação deve gerar um aviso de abertura e um de recuperação.

Preservar componentes/tokens Arc e compartilhados, filtros progressivos e sheets existentes. Estados obrigatórios: sem novidades verificadas, alterações pendentes, execução em curso/parcial, conexão expirada, orçamento excedido, fonte indisponível, candidato antigo, erro de revisão, desativado e recuperação. Sem indicador verde genérico baseado só em HTTP 200. Novas transições deverão seguir `transitions-dev`; este plano não muda UI nem o gate do redesign.

## 10. Entrega em fases pequenas

| Fase | Escopo | Pronto quando |
|---|---|---|
| M0: contratos e orçamento | Inventário autorizado, autenticação, identidade, política de bloqueio, horários, schemas, testes de paginação e compilador sem constantes do snapshot | Cada área tem contrato/limite explícito e uma coleta de medição; novos números não quebram o importador por comparação com 4.922 |
| M1: monitor em sombra | Agendador/worker, conectores de planos/preços/referências, checkpoints e histórico; nenhuma mudança no catálogo ou prontidão | Execuções reconciliadas, retomada após crash e nenhuma repetição de alertas com fonte estável |
| M2: regras, rede e documentos | Cobertura de filhos, contexto plano-unidade, binários acessíveis, varredura completa, controles de custo | Uma mudança de rede sem alterar a contagem e um PDF substituído na mesma URL são detectados |
| M3: revisão no CRM | Lista/detalhe de diferenças, alertas internos, approvals por hash e suspensão comercial aprovada | Alteração de preço/regra não passa com aprovação antiga do mesmo UUID; usuários fora do piloto não veem os dados |
| M4: promoção e rollback | Manifesto candidato, validação financeira, leitura de volta, troca atômica, cache por hash e histórico | Apenas candidato revisado e íntegro entra no cotador; rejeição/rollback conservam propostas antigas |
| M5: vigilância de interface | Percursos conhecidos, campos/selects, schema e canários sintéticos; recuperação assistida com RAE | Contrato novo gera incidente/tarefa com evidência, sem executar código gerado nem alterar registros na origem |
| M6: operação contínua | Observação de duas reconciliações diárias e um ciclo semanal completo, métricas, limites e runbook | Reinício, credencial expirada, 429/5xx, coleta parcial e revogação foram exercitados; cobertura e custo medidos |

Primeiro corte recomendado: M0 + M1, em sombra. Depois completar a cobertura e ativar revisão/publicação. Não anunciar o monitor como integralmente entregue antes de M2–M6 e da superfície de governança operacional.

## 11. Critérios de aceite e testes de falha

- Mesmo conteúdo com paginação/ordem de chaves/timestamp do coletor diferentes: zero delta comercial.
- Alterar somente um preço, regra de filho ou vínculo sem alterar o plano pai: detectar na respectiva varredura completa.
- Trocar um hospital por outro mantendo a contagem e alterar o contexto da mesma unidade em apenas um plano: detectar corretamente sem propagar atributo aos demais planos.
- Resposta 200 contendo HTML de login, página repetida, total divergente, preço ambíguo ou JSON incompatível: invalidar a cobertura; não publicar nem registrar “sem mudanças”.
- 401/403, 429, 5xx, captcha, interrupção de worker e esgotamento de orçamento: retomada/alerta corretos, sem duplicar trabalhos nem perder o histórico válido.
- Novos IDs, campos, tipos de detalhe, modalidades e enums: preservar evidência e indicar necessidade de adaptação; não descartar nem inferir significado comercial.
- Ausência temporária por filtro/permissão: não tratar como exclusão confirmada. Alteração que volta ao valor anterior: encerrar a pendência com histórico, sem promover uma revisão antiga pendurada.
- Dois workers e dois aprovadores concorrentes: só o dono da execução e o candidato/versão esperados concluem a operação; candidato antigo não vence atualização mais nova.
- Troca de release ou bloqueio material entre simulação e PDF: o servidor recusa a formalização antiga. Snapshots históricos não mudam.
- Conta, tenant ou papel incorreto, endpoint direto, evidência privada ou payload com tenant forjado: negar antes de buscar os dados privados.
- Desativação no Super-admin impede novas coletas e promoções; todos os ajustes, aprovações, bloqueios e recuperações ficam auditados com identidade correta.
- Reutilizar os 5.292 totais e os cenários sintéticos anteriores como regressão do cálculo; isso não substitui a revisão dos novos produtos ou a cobertura de todas as condições.

## 12. Parâmetros pendentes e próximos contratos

Antes de ativar, confirmar a cadência/orçamento medidos, responsável pela conexão de origem, credencial/renovação disponível em produção, política de suspensão por mudança material, validade quando a fonte estiver indisponível e retenção de evidências. São propostas, não configurações já aceitas ou instaladas. A descoberta automática de mudança não é autorização para publicar preço nem reinterpretar condição de venda.

Rotas e tabelas indicadas são desenhos propostos. A implementação deverá ler as guias locais de Next.js para cron/handlers/actions, validar as fronteiras do módulo, seguir grill-with-docs e registrar decisões novas antes do código. Dependências adicionais para navegador/worker exigem autorização própria quando forem necessárias; a instalação isolada anterior do RAE não muda as dependências do CRM.

## 13. Referências e entrega documental

- Plano e escopo do catálogo existente: [cotador real do corretor](2026-11-11-cotador-corretor-catalogo-real.md), especialmente o corte operacional e os limites restantes.
- Regra aprovada: [DEC-178](../../decision-log.md) e [BR-098](../../business-rules.md). Nenhuma decisão comercial nova é registrada como aprovada neste plano.
- Contratos observados, paginação, diferenças de universos e limites de cobertura: `C:/Users/kyper/.codex/outputs/cotadorfm-2026-11-11/API.md`, `REPORT.md`, `SIMULATIONS.md` e respectivos manifestos. São evidências da captura de 11/11, não garantia de que os endpoints permaneçam iguais.
- Implementação base: `src/features/global-catalog/pilot/`, `scripts/compile-quote-pilot.py`, `scripts/publish-quote-pilot.ts` e `src/shared/db/job-lease.ts`, no checkout isolado `ancorahub-cotador`.
- Evidência de revisão documental: `reports/agent/verification/2026-11-11-cotador-monitoramento-plano.md`.

Esta entrega cria o plano e seu registro. Não instala bibliotecas, agenda cron, altera produção, acessa novamente a conta de origem nem ativa monitoramento.
