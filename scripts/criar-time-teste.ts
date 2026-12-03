/**
 * Time de teste (03/12/2026): uma "Unidade Teste" (sem receber leads), um "Supervisor Teste", um "Corretor Teste"
 * ligado a esse supervisor e um "Financeiro Teste" (cargo Financeiro), todos com login por e-mail e senha. Pode rodar de novo: atualiza em vez de duplicar
 * (rodar de novo troca a senha pela nova).
 *
 * O banco de produção só é alcançável de dentro do Coolify, então o padrão é IMPRIMIR o SQL (com a senha já
 * criptografada) para colar no terminal do ancorahub-db (psql -U postgres -d ancorahub). Nada é gravado daqui.
 *
 * Uso:
 *   npx tsx scripts/criar-time-teste.ts                      (imprime o SQL; gera uma senha e mostra no final)
 *   npx tsx scripts/criar-time-teste.ts --senha "MinhaSenha1" (usa essa senha)
 *   npx tsx scripts/criar-time-teste.ts --empresa <slug>      (empresa pelo slug; sem isso, a que tem mais pessoas)
 *   npx tsx scripts/criar-time-teste.ts --apply               (grava direto, só onde o DATABASE_URL alcança o banco)
 */
import { randomBytes } from "node:crypto";

import { loadEnvConfig } from "@next/env";
import { hashPassword } from "better-auth/crypto";

loadEnvConfig(process.cwd());

const EMAILS = { supervisor: "supervisor.teste@ancorahub.test", corretor: "corretor.teste@ancorahub.test", financeiro: "financeiro.teste@ancorahub.test" } as const;
const IDS = {
  unidade: "teste-unidade",
  supervisor: "teste-supervisor",
  corretor: "teste-corretor",
  financeiro: "teste-financeiro",
} as const;

function arg(name: string) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const q = (value: string) => `'${value.replace(/'/g, "''")}'`;

function buildSql(passwordHash: string, empresa: string | undefined) {
  const tenant = empresa
    ? `(SELECT id FROM tenants WHERE slug = ${q(empresa)})`
    : "(SELECT tenant_id FROM tenant_memberships GROUP BY tenant_id ORDER BY count(*) DESC LIMIT 1)";
  const person = (id: string, name: string, email: string) => `
INSERT INTO "user" (id, name, email, email_verified, active, status)
VALUES (${q(id)}, ${q(name)}, ${q(email)}, true, true, 'active')
ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, active = true, status = 'active', email_verified = true, updated_at = now();

INSERT INTO account (id, account_id, provider_id, issuer, user_id, password)
SELECT ${q(`${id}-senha`)}, u.id, 'credential', 'local:credential', u.id, ${q(passwordHash)} FROM "user" u WHERE u.email = ${q(email)}
ON CONFLICT (provider_id, account_id) DO UPDATE SET password = EXCLUDED.password, issuer = EXCLUDED.issuer, updated_at = now();`;
  const membership = (email: string, role: "supervisor" | "broker" | "manager", supervisorEmail: string | null, jobTitle: string = role) => `
INSERT INTO tenant_memberships (id, tenant_id, user_id, branch_id, supervisor_id, role, job_title, status, ranking_opt_out)
SELECT ${q(`teste-acesso-${jobTitle}`)}, t.id, u.id, ${q(IDS.unidade)}, ${supervisorEmail ? `(SELECT id FROM "user" WHERE email = ${q(supervisorEmail)})` : "NULL"}, '${role}', ${q(jobTitle)}, 'active', true
FROM alvo t, "user" u WHERE u.email = ${q(email)}
ON CONFLICT (tenant_id, user_id) DO UPDATE SET branch_id = EXCLUDED.branch_id, supervisor_id = EXCLUDED.supervisor_id, role = EXCLUDED.role, job_title = EXCLUDED.job_title, status = 'active', updated_at = now();`;

  return `BEGIN;

CREATE TEMP TABLE alvo ON COMMIT DROP AS SELECT ${tenant} AS id;
DO $$ BEGIN IF (SELECT id FROM alvo) IS NULL THEN RAISE EXCEPTION 'Empresa não encontrada'; END IF; END $$;

-- Unidade Teste: não recebe leads nem entra na distribuição.
INSERT INTO branches (id, tenant_id, name, external_id, status, accepting_leads, auto_distribute)
SELECT ${q(IDS.unidade)}, id, 'Unidade Teste', 'unidade-teste', 'active', false, false FROM alvo
ON CONFLICT (id) DO UPDATE SET status = 'active', accepting_leads = false, auto_distribute = false, updated_at = now();
${person(IDS.supervisor, "Supervisor Teste", EMAILS.supervisor)}
${person(IDS.corretor, "Corretor Teste", EMAILS.corretor)}
${person(IDS.financeiro, "Financeiro Teste", EMAILS.financeiro)}
${membership(EMAILS.supervisor, "supervisor", null)}
${membership(EMAILS.corretor, "broker", EMAILS.supervisor)}
-- Financeiro: cargo Financeiro (perfil de gestor por dentro), com o início e o menu próprios.
${membership(EMAILS.financeiro, "manager", null, "finance")}

SELECT u.name, u.email, m.role, m.job_title, b.name AS unidade
FROM tenant_memberships m JOIN "user" u ON u.id = m.user_id JOIN branches b ON b.id = m.branch_id
WHERE b.id = ${q(IDS.unidade)};

COMMIT;
`;
}

async function main() {
  const informed = arg("--senha");
  if (informed !== undefined && informed.length < 8) throw new Error("A senha precisa ter pelo menos 8 caracteres.");
  const password = informed ?? `Teste-${randomBytes(4).toString("hex")}`;
  const sql = buildSql(await hashPassword(password), arg("--empresa"));

  if (process.argv.includes("--apply")) {
    const { getDatabase } = await import("../src/shared/db/client");
    const { sql: raw } = await import("drizzle-orm");
    await getDatabase().execute(raw.raw(sql));
    console.log("Gravado.");
  } else {
    console.log("-- Cole no terminal do ancorahub-db (psql -U postgres -d ancorahub):\n");
    console.log(sql);
  }
  console.log(`\n-- Logins: ${EMAILS.supervisor}, ${EMAILS.corretor} e ${EMAILS.financeiro}`);
  console.log(`-- Senha dos três: ${password}`);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
