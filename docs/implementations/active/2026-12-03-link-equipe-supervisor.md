# Link de cadastro da equipe

Em Minha equipe, o supervisor escolhe o vínculo e gera um convite individual de 72 horas. O corretor preenche o primeiro acesso e entra na unidade e equipe do emissor. A emissão não cria um corretor pendente. O servidor valida o escopo antes de ativar a conta e consome o link na mesma transação. O Super-admin controla o recurso pelo catálogo de flags.

Validação de 03/12: TypeScript passou. ESLint nos arquivos alterados passou com seis avisos preexistentes. Passaram 27 testes direcionados e dois testes com PostgreSQL isolado, incluindo cadastro concorrente e conferência da unidade e do supervisor. O harness global registrou falhas de encoding preexistentes e esgotou a memória na checagem de tipos. Build em validação.
Verificação full adicional: lint e type-check passaram. A suíte parou no primeiro teste legado de leads com snapshot desatualizado, fora dos arquivos da feature. O build Webpack de produção passou e a rota /onboarding?equipe respondeu no servidor standalone.
