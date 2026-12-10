#!/usr/bin/env node
/**
 * Carrega a base da Receita Federal da cidade do Rio (estabelecimentos ativos) na tabela receita_rio_establishments
 * (migração 0262), usada pela Prospecção para achar o CNPJ pelo telefone e pelo CEP e nome.
 *
 * Uso (uma vez por mês, depois de baixar Estabelecimentos0.zip a Estabelecimentos9.zip da Receita):
 *   node --env-file=<arquivo com PROD_WRITE_DATABASE_URL> scripts/prospeccao/importar-receita.mjs <pasta com os zips>
 *
 * Grava em lotes (insert com atualização) e, no fim, apaga quem não veio nesta carga (fechou ou saiu do Rio).
 * Não usa TRUNCATE: o usuário de escrita só tem DML.
 */
import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

import postgres from "postgres";

const folder = process.argv[2];
const url = process.env.PROD_WRITE_DATABASE_URL || process.env.DATABASE_URL;
if (!folder || !url) {
  console.error("Uso: node --env-file=<env> scripts/prospeccao/importar-receita.mjs <pasta com Estabelecimentos*.zip>");
  process.exit(1);
}
const zips = readdirSync(folder).filter((name) => /^Estabelecimentos\d\.zip$/i.test(name)).sort().map((name) => join(folder, name));
if (!zips.length) {
  console.error(`Nenhum Estabelecimentos*.zip em ${folder}`);
  process.exit(1);
}

const sql = postgres(url, { ssl: false, max: 2, idle_timeout: 20, connect_timeout: 30 });
const startedAt = new Date();
const digits = (value) => String(value ?? "").replace(/\D/g, "");
const tail = (ddd, number) => {
  const d = digits(ddd) + digits(number);
  return d.length >= 10 ? d.slice(-10) : null;
};
const toDate = (value) => (/^\d{8}$/.test(value) && value !== "00000000" ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}` : null);

let batch = [];
let saved = 0;
async function flush() {
  if (!batch.length) return;
  const rows = batch;
  batch = [];
  await sql`
    insert into receita_rio_establishments ${sql(rows, "cnpj", "trade_name", "cep", "phone1", "phone2", "opened_at", "cnae", "loaded_at")}
    on conflict (cnpj) do update set
      trade_name = excluded.trade_name, cep = excluded.cep, phone1 = excluded.phone1, phone2 = excluded.phone2,
      opened_at = excluded.opened_at, cnae = excluded.cnae, loaded_at = excluded.loaded_at`;
  saved += rows.length;
}

for (const zip of zips) {
  const unzip = spawn("unzip", ["-p", zip]);
  const decoder = new TextDecoder("latin1");
  const lines = createInterface({ input: unzip.stdout.map((chunk) => decoder.decode(chunk, { stream: true })) });
  let read = 0;
  for await (const line of lines) {
    read += 1;
    const c = line.split(";").map((v) => v.replace(/^"|"$/g, ""));
    // uf, município (6001 = Rio de Janeiro na tabela da Receita) e situação 02 (ativa)
    if (c[19] !== "RJ" || c[20] !== "6001" || c[5] !== "02") continue;
    batch.push({
      cnpj: `${c[0]}${c[1]}${c[2]}`,
      trade_name: c[4] || null,
      cep: digits(c[18]) || null,
      phone1: tail(c[21], c[22]),
      phone2: tail(c[23], c[24]),
      opened_at: toDate(c[10]),
      cnae: c[11] || null,
      loaded_at: startedAt,
    });
    if (batch.length >= 2000) await flush();
  }
  await flush();
  console.log(`${zip}: ${read.toLocaleString("pt-BR")} linhas lidas, ${saved.toLocaleString("pt-BR")} gravadas até aqui.`);
}

const removed = await sql`delete from receita_rio_establishments where loaded_at < ${startedAt}`;
const [{ total }] = await sql`select count(*)::int as total from receita_rio_establishments`;
console.log(`Pronto: ${total.toLocaleString("pt-BR")} estabelecimentos ativos no Rio; ${removed.count.toLocaleString("pt-BR")} antigos removidos.`);
await sql.end();
