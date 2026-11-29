# Documentação do CorreTop

## Como usar este diretório

| Documento | Finalidade | Fonte/estado |
|---|---|---|
| `product/CorreTop_Documento_Requisitos.md` | Requisitos, escopo e pesquisa de produto | Fonte de referência v1.0 |
| `architecture/CorreTop_Arquitetura_Desenvolvimento.md` | Arquitetura e processo de engenharia | Fonte de referência |
| `ux/UX_REDESIGN_CONTRACT.md` | Filosofia e regras de UX/redesign | Norma visual vigente |
| `ux/UX_REDESIGN_CONTROL.md` | Etapa atual e próxima ação permitida | Controle obrigatório de UX |
| `../AI_RULES.md` | Instruções operacionais para IA | Norma de execução vigente |
| `implementations/active/2026-11-12-cotador-interno-sem-api-externa.md` | Cotador próprio por documentos oficiais: curadoria, revisão e automação interna | Plano; preferência sem API externa confirmada |
| `implementations/active/2026-11-11-cotador-monitoramento-atualizacoes.md` | Monitoramento automático de alterações do Cotador FM, revisão e publicação governada | Plano proposto; monitoramento não ativado |
| [Fontes confiáveis para o cotador](<../reports/Fontes confiáveis para o cotador.md>) | Pesquisa de fontes comerciais, regulatórias e licenças para cotador próprio de saúde/odonto no RJ | Pesquisa entregue; fornecimento, vigência, licença e SLA ainda a obter |
| `business-rules.md` | Regras de domínio consolidadas e rastreáveis | Norma de comportamento vigente |
| `product/resume-dashboard-plan.md` | Conteúdo e prioridades da home executiva `/resume` | Plano de produto vigente |
| `product/corretor-resume-dashboard-plan.md` | Conteúdo e prioridades da home pessoal do Corretor | Plano de produto vigente |
| `product/financeiro-role-based-plan.md` | Plano do Financeiro por papel, com governança, auditoria e controle do Super-admin | Plano de produto vigente |
| `product/reporting-root-plan.md` | Plano da camada de inteligência operacional `/relatorios`: catálogo canônico de métricas, famílias, drill-down e fases | Plano de produto vigente (DEC-090, ADR-0040) |
| `product/visao-de-mercado-e-funcionalidades.md` | Visão executiva, funcional e de impacto comercial do AncoraHub | Material de mercado e operação |
| `product/plano-simplificacao-filas.md` | Diagnóstico e plano de simplificação das filas de leads, plantões e exceções | Proposta de produto pendente de decisões de operação |
| `decision-log.md` | Decisões tomadas e pendências | Controle de decisão vigente |
| `engineering-checklist.md` | Critérios para iniciar e concluir trabalho | Norma de qualidade vigente |
| `setup-tutorial-pattern.md` | Padrão reutilizável para tutoriais de configuração em etapas | Norma de composição de onboarding |
| `lead-distribution-implementation-status.md` | Estado, regras operacionais e pendências da distribuição de leads | Plano executado parcialmente |
| `lead-intake-test-plan.md` | Fluxo observado, matriz de testes e lacunas do recebimento de leads | Referência de qualidade vigente |
| `whatsapp-review-service.md` | Fronteira Fastify, controles e implantação do envio de revisão da Meta | Norma de integração vigente |
| `plugin-first-architecture.md` | Direção arquitetural modular, contratos de domínio, plugins, eventos e hosts | Norma arquitetural vigente |
| `crm-enterprise-grade.md` | Requisitos, automação e arquitetura para CRM enterprise de grandes equipes | Visão funcional & roadmap |
| `features-log.md` | Histórico de funcionalidades adicionadas ao sistema por versão/etapa | Histórico de controle vigente |
| `../src/utils/README.md` | Convenções do núcleo de utilitários compartilhados e seus limites | Norma de organização de código |
| `adr/` | Decisões de arquitetura imutáveis | Criar quando houver decisão relevante |

## Processo de mudança

1. Identifique o RF/RNF afetado e atualize a regra de negócio correspondente.
2. Caso haja escolha de produto ou arquitetura, registre-a em `decision-log.md`; crie
   ADR quando a decisão for duradoura e tiver alternativas relevantes.
3. Atualize requisitos ou design quando a mudança alterar contrato, experiência ou
   escopo.
4. Só então implemente e valide pelo checklist de engenharia.

O arquivo de requisitos preserva o contexto completo. O catálogo de regras não o
substitui: ele torna o que é implementável, testável e auditável mais fácil de localizar.
# Referência de UX

Comece por `ux/README.md`. O Controle de Execução define a etapa permitida e deve ser
atualizado antes de iniciar qualquer novo lote de redesign. As regras obrigatórias
complementares estão em `../AI_RULES.md` e no pre-flight de
`engineering-checklist.md`. A referência de infraestrutura continua em
`architecture/system_design.md`.
