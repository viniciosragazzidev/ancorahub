/**
 * Cargos enxutos (03/12/2026, docs/implementations/active/2026-12-03-cargos-enxutos.md).
 *
 * Sem --apply só mostra o que mudaria (nada é gravado):
 *  - Plantão: quem é Diretor com o cargo personalizado "Plantões" (a Tainá) vira o cargo Plantão. Antes, confere se o
 *    "Plantões" do banco dá exatamente os mesmos acessos do cargo Plantão do código; se não der, mostra a diferença e
 *    não troca ninguém (passe --force só depois de decidir que a diferença pode sumir).
 *  - Financeiro e Adm: quem tem esses cargos passa a ter o perfil de gestor por dentro, sem cargo personalizado.
 *  - Operações e Suporte: só lista quem tem, para decidir o destino de cada um.
 *
 * Uso: npx tsx scripts/migrar-cargos.ts            (só mostra)
 *      npx tsx scripts/migrar-cargos.ts --apply    (grava)
 */
import { loadEnvConfig } from "@next/env";
import { and, eq, inArray } from "drizzle-orm";

loadEnvConfig(process.cwd());

async function main() {
  const apply = process.argv.includes("--apply");
  const force = process.argv.includes("--force");
  const { getDatabase, schema } = await import("../src/shared/db/client");
  const { CARGOS } = await import("../src/shared/auth/cargos");
  const db = getDatabase();
  const m = schema.tenantMemberships;

  const members = await db.select({
    id: m.id, tenantId: m.tenantId, role: m.role, jobTitle: m.jobTitle, customRoleId: m.customRoleId,
    name: schema.user.name, customRoleName: schema.customRoles.name,
  }).from(m)
    .innerJoin(schema.user, eq(schema.user.id, m.userId))
    .leftJoin(schema.customRoles, eq(schema.customRoles.id, m.customRoleId));

  // 1. Plantão
  const plantao = [...(CARGOS.plantao.permissions ?? [])].sort();
  const onDuty = members.filter((row) => row.role === "director" && row.customRoleName === "Plantões");
  console.log(`\nPlantão: ${onDuty.length} pessoa(s) com Diretor + "Plantões".`);
  for (const row of onDuty) {
    const grants = await db.select({ key: schema.customRolePermissions.permissionKey })
      .from(schema.customRolePermissions).where(eq(schema.customRolePermissions.customRoleId, row.customRoleId!));
    const current = grants.map((grant) => grant.key).sort();
    const lost = current.filter((key) => !plantao.includes(key));
    const gained = plantao.filter((key) => !current.includes(key));
    const same = !lost.length && !gained.length;
    console.log(`- ${row.name}: ${same ? "mesmos acessos" : "acessos diferentes"}`);
    if (lost.length) console.log(`  perderia: ${lost.join(", ")}`);
    if (gained.length) console.log(`  ganharia: ${gained.join(", ")}`);
    if (apply && (same || force)) {
      await db.update(m).set({ jobTitle: "plantao", customRoleId: null }).where(eq(m.id, row.id));
      console.log("  trocado para o cargo Plantão.");
    } else if (apply) console.log("  NÃO trocado: acessos diferentes (decida e rode com --force).");
  }

  // 2. Financeiro e Adm com o perfil de gestor
  const office = members.filter((row) => (row.jobTitle === "finance" || row.jobTitle === "admin_manager") && (row.role !== "manager" || row.customRoleId));
  console.log(`\nFinanceiro e Adm: ${office.length} pessoa(s) para ajustar.`);
  for (const row of office) {
    console.log(`- ${row.name} (${CARGOS[row.jobTitle as "finance" | "admin_manager"].label}): perfil ${row.role}${row.customRoleName ? `, cargo personalizado "${row.customRoleName}"` : ""} → gestor, sem cargo personalizado`);
    if (apply) await db.update(m).set({ role: "manager", customRoleId: null }).where(eq(m.id, row.id));
  }

  // 3. Operações e Suporte: só a lista
  const legacy = await db.select({ name: schema.user.name, jobTitle: m.jobTitle, role: m.role })
    .from(m).innerJoin(schema.user, eq(schema.user.id, m.userId))
    .where(and(inArray(m.jobTitle, ["operations", "support"])));
  console.log(`\nOperações e Suporte: ${legacy.length} pessoa(s).`);
  for (const row of legacy) console.log(`- ${row.name}: ${row.jobTitle} (perfil ${row.role})`);

  console.log(apply ? "\nGravado. As pessoas veem o novo menu em até 20 segundos." : "\nNada gravado. Rode com --apply para gravar.");
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
