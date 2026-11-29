# Corretor altera a própria unidade

Status: parcial — implementação e TypeScript concluídos; build de produção pendente.

## Regra aprovada — DEC-170

Corretor ativo pode mudar imediatamente para outra unidade ativa da mesma empresa.
O servidor deriva tenant e identidade da sessão; a ação atualiza membership e
broker profile juntos, remove a relação de supervisão anterior e audita unidade
de origem/destino. Leads já existentes não mudam de responsável/unidade, e papel
e cargo permanecem iguais. A capacidade é desligável pelo Super-admin.

## Escopo

- Ação server-side autenticada, validada e transacional.
- Configuração própria em `/settings`, nas experiências Lite e padrão do corretor.
- Chave global `feature_broker_self_unit_change_enabled`, controlada e auditada no
  Super-admin.

## Validação

- `npm run type-check` — passou.
- `npm run agent:docs` — passou; 18 referências verificadas.
- ESLint dirigido nos seis arquivos de código — sem erros; duas advertências preexistentes em `super-admin/actions.ts` (linhas 589 e 1266, variáveis sem uso fora deste trecho).
- `git diff --check` — passou.
- `npm run build -- --webpack` — iniciou, mas permaneceu sem saída por vários minutos no worktree com `node_modules` ligado por junction externa; interrompido. O build Turbopack não foi usado porque rejeita essa junction fora da raiz do worktree.
- Testes automatizados não foram adicionados nem executados.

## Arquivos e fluxos

- `src/app/(dashboard)/settings/actions.ts` e `src/app/(dashboard)/settings/page.tsx` — ação segura e entrada em Configurações.
- `src/app/(dashboard)/settings/_components/broker-unit-change.tsx` — seleção, confirmação e feedback.
- `src/shared/feature-flags/catalog.ts`, `src/app/(platform-admin)/super-admin/actions.ts` e `src/app/(platform-admin)/super-admin/settings/page.tsx` — controle global auditado pelo Super-admin.
- `docs/decision-log.md`, `docs/business-rules.md`, `docs/features-log.md` e `docs/ux/UX_CHANGELOG.md` — decisão, regra e registro.
