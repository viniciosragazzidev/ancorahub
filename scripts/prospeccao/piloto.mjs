#!/usr/bin/env node
/**
 * Piloto de dados da prospecção ativa para plano de saúde PME (fase 1).
 * Não contata ninguém e não grava no banco.
 *
 * Foco: só o que decide uma venda de plano PME.
 *   elegibilidade  CNPJ ativo, tempo de abertura, MEI
 *   vidas          sócios (QSA) + porte da Receita, virando uma faixa de vidas estimadas
 *   decisor        sócio administrador
 *   plano hoje     se o site cita plano de saúde como benefício (troca) ou não diz nada
 *   momento        contratando (mais vidas chegando)
 *   contato        WhatsApp comercial, celular ou fixo
 *
 * Etapas, cada uma com cache em disco para não gastar crédito duas vezes:
 *   receita  filtra um Estabelecimentos*.zip da Receita para a cidade do Rio (ativas)
 *   mapa     busca negócios por categoria e bairro no Firecrawl Maps (Alexandria)
 *   sites    lê a página inicial de cada site (1 crédito) e tira CNPJ, WhatsApp, e-mail e sinais
 *   cnpj     casa cada lugar com a Receita (telefone, CEP + nome) e completa pela BrasilAPI
 *   saida    deduplica, pontua e grava alvos.csv e resumo.md
 *
 * Uso:
 *   node scripts/prospeccao/piloto.mjs <etapa|tudo> --dir <pasta de saída> [--receita <zip>] [--max-sites 200]
 *
 * A chave da Firecrawl vem de FIRECRAWL_API_KEY ou das credenciais do firecrawl-cli.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

const args = process.argv.slice(2);
const stage = args[0] ?? "tudo";
const flag = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
};
const OUT = flag("dir", "./.prospeccao-piloto");
const RECEITA_ZIP = flag("receita", null);
const MAX_SITES = Number(flag("max-sites", "200"));
mkdirSync(OUT, { recursive: true });

/** Público do piloto: empresas de saúde e escritórios na Barra, Recreio e Jacarepaguá. */
const BAIRROS = ["Barra da Tijuca", "Recreio dos Bandeirantes", "Jacarepaguá"];
const CATEGORIAS = [
  { grupo: "saúde", busca: "clínica de fisioterapia" },
  { grupo: "saúde", busca: "clínica odontológica" },
  { grupo: "saúde", busca: "clínica médica" },
  { grupo: "escritórios", busca: "escritório de contabilidade" },
  { grupo: "escritórios", busca: "escritório de advocacia" },
  { grupo: "escritórios", busca: "escritório de arquitetura" },
];

const file = (name) => join(OUT, name);
const readJson = (name, fallback) => (existsSync(file(name)) ? JSON.parse(readFileSync(file(name), "utf8")) : fallback);
const writeJson = (name, value) => writeFileSync(file(name), JSON.stringify(value, null, 1));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function firecrawlKey() {
  if (process.env.FIRECRAWL_API_KEY) return process.env.FIRECRAWL_API_KEY;
  const path = join(process.env.APPDATA ?? join(process.env.HOME ?? "", ".config"), "firecrawl-cli", "credentials.json");
  const cred = JSON.parse(readFileSync(path, "utf8"));
  return cred.apiKey ?? cred.api_key ?? cred.key;
}

const creditos = readJson("creditos.json", { mapa: 0, sites: 0 });
async function firecrawl(body, etapa) {
  for (let tentativa = 1; tentativa <= 3; tentativa += 1) {
    const response = await fetch("https://api.firecrawl.dev/v2/scrape", {
      method: "POST",
      headers: { Authorization: `Bearer ${firecrawlKey()}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (response.status === 429) {
      await sleep(5_000 * tentativa);
      continue;
    }
    const json = await response.json().catch(() => ({}));
    const custo = json?.data?.alexandria?.[0]?.creditsCost ?? json?.data?.metadata?.creditsUsed ?? (response.ok ? 1 : 0);
    creditos[etapa] += Number(custo) || 0;
    writeJson("creditos.json", creditos);
    return { ok: response.ok && json?.success !== false, status: response.status, json };
  }
  return { ok: false, status: 429, json: {} };
}

// ---------- utilidades ----------
const semAcento = (value) => String(value ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const PALAVRAS_VAZIAS = new Set(["de", "da", "do", "das", "dos", "ltda", "eireli", "clinica", "escritorio", "centro", "instituto", "barra", "tijuca", "recreio", "rio", "janeiro",
  // palavras do ramo: sozinhas não identificam a empresa
  "advogados", "advocacia", "associados", "contabilidade", "contabil", "assessoria", "consultoria", "servicos", "saude",
  "medica", "medico", "medicos", "odontologia", "odontologica", "odonto", "fisioterapia", "fisio", "arquitetura",
  "clinicas", "consultorio", "sociedade", "grupo", "unidade", "freguesia", "jacarepagua", "bandeirantes", "empresa"]);
const tokens = (value) => new Set(semAcento(value).replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((t) => t.length > 2 && !PALAVRAS_VAZIAS.has(t)));
function parecido(a, b) {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.size || !tb.size) return 0;
  let comum = 0;
  for (const t of ta) if (tb.has(t)) comum += 1;
  return comum / Math.min(ta.size, tb.size);
}
const digitos = (value) => String(value ?? "").replace(/\D/g, "");
const cepDe = (texto) => digitos(String(texto ?? "").match(/\b\d{5}-?\d{3}\b/)?.[0]);
const dominio = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
};
const SITES_GENERICOS = /(blogspot|wixsite|facebook|instagram|linktr\.ee|doctoralia|google|wa\.me|whatsapp|bit\.ly|negocio\.site|ueniweb|webnode)/i;

function cnpjValido(value) {
  const d = digitos(value);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const calc = (base) => {
    let soma = 0;
    let peso = base.length - 7;
    for (const n of base) {
      soma += Number(n) * peso;
      peso = peso === 2 ? 9 : peso - 1;
    }
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  return calc(d.slice(0, 12)) === Number(d[12]) && calc(d.slice(0, 13)) === Number(d[13]);
}

// ---------- etapa receita ----------
async function etapaReceita() {
  if (!RECEITA_ZIP) throw new Error("Informe --receita <Estabelecimentos*.zip>");
  const saida = [];
  let total = 0;
  // A cidade inteira passa de 1 milhão de ativas e estoura a memória: com o mapa feito, guarda só quem
  // tem o CEP ou o telefone de algum lugar encontrado (é o que a etapa cnpj usa para casar).
  const lugares = Object.values(readJson("mapa.json", {}));
  const ceps = new Set(lugares.map((l) => cepDe(l.address)).filter(Boolean));
  const fones = new Set(lugares.map((l) => digitos(l.phone_e164).slice(-10)).filter((t) => t.length === 10));
  const filtra = ceps.size > 0 || fones.size > 0;
  // Aceita vários arquivos separados por vírgula (Estabelecimentos0.zip a Estabelecimentos9.zip).
  for (const zip of RECEITA_ZIP.split(",")) {
  const unzip = spawn("unzip", ["-p", zip]);
  const decoder = new TextDecoder("latin1");
  const linhas = createInterface({ input: unzip.stdout.map((chunk) => decoder.decode(chunk, { stream: true })) });
  for await (const linha of linhas) {
    total += 1;
    const c = linha.split(";").map((v) => v.replace(/^"|"$/g, ""));
    // uf, município (6001 = Rio de Janeiro na tabela da Receita) e situação 02 (ativa)
    if (c[19] !== "RJ" || c[20] !== "6001" || c[5] !== "02") continue;
    const telefones = [c[21] + c[22], c[23] + c[24]].map(digitos).filter((t) => t.length >= 10);
    if (filtra && !ceps.has(c[18]) && !telefones.some((t) => fones.has(t.slice(-10)))) continue;
    saida.push({ cnpj: `${c[0]}${c[1]}${c[2]}`, fantasia: c[4], cep: c[18], telefones });
  }
  console.log(`Receita: ${zip} lido, ${saida.length.toLocaleString("pt-BR")} ativas no Rio até aqui.`);
  }
  writeJson("receita-rio.json", saida);
  console.log(`Receita: ${total.toLocaleString("pt-BR")} linhas lidas, ${saida.length.toLocaleString("pt-BR")} ativas na cidade do Rio.`);
}

// ---------- etapa mapa ----------
async function etapaMapa() {
  const lugares = readJson("mapa.json", {});
  const feitas = new Set(readJson("mapa-buscas.json", []));
  for (const bairro of BAIRROS) {
    for (const categoria of CATEGORIAS) {
      const query = `${categoria.busca} em ${bairro}, Rio de Janeiro`;
      if (feitas.has(query)) continue;
      const resposta = await firecrawl(
        {
          alexandria: {
            provider: "firecrawl-maps",
            capability: "businesses/search",
            options: { query, country: "br", language: "pt-BR", locality: bairro, limit: 20, include_opening_hours: false },
          },
        },
        "mapa",
      );
      const resultados = resposta.json?.data?.alexandria?.[0]?.data?.results ?? [];
      for (const lugar of resultados) {
        const chave = lugar.feature_id ?? lugar.place_id;
        if (!lugares[chave]) lugares[chave] = { ...lugar, buscas: [] };
        lugares[chave].buscas.push({ bairro, categoria: categoria.busca, grupo: categoria.grupo });
      }
      console.log(`Mapa: ${query} -> ${resultados.length} lugares (status ${resposta.status})`);
      // Só marca como feita a busca que respondeu: limite de taxa (429) tenta de novo na próxima rodada.
      if (resposta.ok) feitas.add(query);
      else await sleep(10_000);
      writeJson("mapa.json", lugares);
      writeJson("mapa-buscas.json", [...feitas]);
    }
  }
  console.log(`Mapa: ${Object.keys(lugares).length} lugares únicos, ${creditos.mapa} créditos.`);
}

// ---------- etapa sites ----------
function extrairDoSite(markdown) {
  const texto = String(markdown ?? "");
  const cnpjs = [...new Set((texto.match(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g) ?? []).map(digitos).filter(cnpjValido))];
  const whatsapp = [
    ...new Set([...texto.matchAll(/(?:wa\.me\/|api\.whatsapp\.com\/send\/?\?phone=|whatsapp\.com\/send\?phone=)(\+?\d{10,13})/gi)].map((m) => digitos(m[1]))),
  ];
  const emails = [
    ...new Set(
      (texto.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [])
        .map((e) => e.toLowerCase())
        .filter((e) => !/\.(png|jpe?g|webp|gif|svg)$/.test(e) && !/sentry|wixpress|example|seudominio/.test(e)),
    ),
  ];
  // "Aceitamos convênios" numa clínica fala dos pacientes, não da equipe: não conta.
  const planoComoBeneficio = /(benef[ií]cios?[^.\n]{0,80}(plano de sa[uú]de|assist[eê]ncia m[eé]dica))|((plano de sa[uú]de|assist[eê]ncia m[eé]dica)[^.\n]{0,40}(para (a )?equipe|colaboradores|funcion[aá]rios))/i.test(texto);
  const contratando = /trabalhe conosco|vagas? abertas?|estamos contratando|envie seu curr[ií]culo|venha fazer parte/i.test(texto);
  const unidades = (texto.match(/\bunidade\s+[A-ZÁÉÍÓÚ][\wÀ-ú]+/g) ?? []).length;
  return { cnpjs, whatsapp, emails, planoComoBeneficio, contratando, unidades };
}

async function etapaSites() {
  const lugares = readJson("mapa.json", {});
  const sites = readJson("sites.json", {});
  const fila = Object.values(lugares)
    .filter((l) => l.website && !SITES_GENERICOS.test(l.website) && l.business_status === "operational")
    .filter((l) => !sites[l.feature_id])
    .slice(0, Math.max(0, MAX_SITES - Object.keys(sites).length));
  console.log(`Sites: ${fila.length} para ler.`);
  const trabalhar = async (lugar) => {
    const resposta = await firecrawl(
      { url: lugar.website, formats: ["markdown"], onlyMainContent: false, timeout: 30_000, location: { country: "BR", languages: ["pt-BR"] } },
      "sites",
    );
    // Limite de taxa não é resposta do site: fica fora do cache para tentar de novo depois.
    if (resposta.status === 429) return;
    const markdown = resposta.json?.data?.markdown ?? "";
    sites[lugar.feature_id] = { ok: resposta.ok && markdown.length > 0, status: resposta.status, ...extrairDoSite(markdown) };
  };
  // Plano grátis: 10 leituras por minuto. Uma por vez, a cada 6,5 s.
  const intervalo = Number(flag("intervalo-ms", "6500"));
  for (let i = 0; i < fila.length; i += 1) {
    const inicio = Date.now();
    await trabalhar(fila[i]);
    writeJson("sites.json", sites);
    if (i % 20 === 0) console.log(`Sites: ${i + 1}/${fila.length}, ${creditos.sites} créditos.`);
    await sleep(Math.max(0, intervalo - (Date.now() - inicio)));
  }
  console.log(`Sites: ${Object.keys(sites).length} lidos, ${creditos.sites} créditos.`);
}

// ---------- etapa cnpj ----------
async function brasilApi(cnpj) {
  for (let tentativa = 1; tentativa <= 3; tentativa += 1) {
    // Sem User-Agent a BrasilAPI responde 403 para o fetch do Node.
    const response = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, {
      headers: { "User-Agent": "ancorahub-prospeccao/1.0", Accept: "application/json" },
    });
    if (response.status === 403) throw new Error("BrasilAPI recusou o pedido (403). Confira o User-Agent.");
    if (response.status === 429 || response.status >= 500) {
      await sleep(3_000 * tentativa);
      continue;
    }
    if (!response.ok) return null;
    return response.json();
  }
  return null;
}

async function etapaCnpj() {
  const lugares = readJson("mapa.json", {});
  const sites = readJson("sites.json", {});
  const receita = readJson("receita-rio.json", []);
  const porTelefone = new Map();
  const porCep = new Map();
  for (const e of receita) {
    for (const t of e.telefones) porTelefone.set(t.slice(-10), e);
    if (!porCep.has(e.cep)) porCep.set(e.cep, []);
    porCep.get(e.cep).push(e);
  }
  const casamentos = readJson("cnpj.json", {});
  for (const lugar of Object.values(lugares)) {
    // Refaz quem tem CNPJ sem ficha (a BrasilAPI pode ter falhado); o casamento é local e não gasta crédito.
    const anterior = casamentos[lugar.feature_id];
    if (anterior && (anterior.brasil || !anterior.cnpj)) continue;
    let cnpj = null;
    let como = null;
    const doSite = sites[lugar.feature_id]?.cnpjs ?? [];
    if (doSite.length === 1) {
      cnpj = doSite[0];
      como = "site";
    }
    const telefone = digitos(lugar.phone_e164).slice(-10);
    // O telefone na Receita muitas vezes é o do contador: só vale se o nome também bater.
    if (!cnpj && telefone && porTelefone.has(telefone) && parecido(lugar.name, porTelefone.get(telefone).fantasia) >= 0.5) {
      cnpj = porTelefone.get(telefone).cnpj;
      como = "receita: telefone";
    }
    if (!cnpj) {
      const candidatos = porCep.get(cepDe(lugar.address)) ?? [];
      const melhor = candidatos.map((e) => ({ e, nota: parecido(lugar.name, e.fantasia) })).sort((a, b) => b.nota - a.nota)[0];
      if (melhor && melhor.nota >= 0.5) {
        cnpj = melhor.e.cnpj;
        como = "receita: CEP e nome";
      }
    }
    let brasil = null;
    if (cnpj) {
      const raw = await brasilApi(cnpj);
      await sleep(400);
      if (raw) {
        const qsa = raw.qsa ?? [];
        const administrador = qsa.find((s) => /administrador/i.test(s.qualificacao_socio ?? "")) ?? qsa[0];
        // Casamento pela Receita (não pelo site) só fica se o nome da empresa conferir.
        if (como !== "site" && parecido(lugar.name, `${raw.razao_social ?? ""} ${raw.nome_fantasia ?? ""}`) < 0.5) {
          casamentos[lugar.feature_id] = { cnpj: null, como: `descartado: ${como}, nome não confere (${raw.razao_social})`, brasil: null };
          writeJson("cnpj.json", casamentos);
          continue;
        }
        brasil = {
          razao: raw.razao_social,
          municipio: raw.municipio,
          porte: raw.porte ?? raw.descricao_porte,
          mei: raw.opcao_pelo_mei === true,
          abertura: raw.data_inicio_atividade,
          cnae: String(raw.cnae_fiscal ?? ""),
          cnaeDescricao: raw.cnae_fiscal_descricao,
          situacao: raw.descricao_situacao_cadastral,
          natureza: raw.natureza_juridica,
          socios: qsa.length,
          decisor: administrador ? { nome: administrador.nome_socio, qualificacao: administrador.qualificacao_socio } : null,
        };
      }
    }
    casamentos[lugar.feature_id] = { cnpj, como, brasil };
    writeJson("cnpj.json", casamentos);
  }
  const achados = Object.values(casamentos).filter((c) => c.cnpj);
  console.log(`CNPJ: ${achados.length}/${Object.keys(lugares).length} lugares com CNPJ.`);
}

// ---------- foco plano de saúde ----------
/**
 * Faixa de vidas estimadas. A Receita não dá número de funcionários: usamos o porte
 * (ME até 9, EPP de 10 a 49, demais 50 ou mais, aproximação do Sebrae para serviços),
 * os sócios como vidas certas e 0,6 dependente por titular, média de mercado para PME.
 */
function vidasEstimadas(b) {
  if (!b) return null;
  const socios = Math.max(1, b.socios || 1);
  const porte = semAcento(b.porte);
  let [min, max] = b.mei ? [1, 2] : porte.includes("micro") ? [2, 9] : porte.includes("pequeno") ? [10, 49] : porte.includes("demais") ? [50, 199] : [socios, socios + 5];
  min = Math.max(min, socios);
  max = Math.max(max, socios);
  return { titularesMin: min, titularesMax: max, vidasMin: Math.round(min * 1.6), vidasMax: Math.round(max * 1.6) };
}

function elegibilidade(b) {
  if (!b) return { status: "sem CNPJ", pontos: 0 };
  if (!/ativa/i.test(b.situacao ?? "")) return { status: "CNPJ não ativo", pontos: 0 };
  const meses = b.abertura ? (Date.now() - new Date(b.abertura).getTime()) / 2_629_800_000 : 0;
  if (meses < 6) return { status: "CNPJ com menos de 6 meses", pontos: 5 };
  if (b.mei) return { status: "MEI (aceito por algumas operadoras, mínimo 2 vidas)", pontos: 10 };
  return { status: "elegível PME", pontos: 20 };
}

function pontuar(lugar, site, ficha) {
  const b = ficha?.brasil;
  const motivos = [];
  let nota = 0;
  const soma = (pontos, motivo) => {
    nota += pontos;
    motivos.push(`${pontos >= 0 ? "+" : ""}${pontos} ${motivo}`);
  };

  const eleg = elegibilidade(b);
  soma(eleg.pontos, eleg.status);

  const vidas = vidasEstimadas(b);
  if (!vidas) soma(0, "vidas desconhecidas");
  else if (vidas.titularesMin >= 10 && vidas.titularesMax <= 49) soma(25, "faixa de 10 a 49 titulares");
  else if (vidas.titularesMin >= 50) soma(5, "empresa grande: a decisão costuma ficar na matriz");
  else if (vidas.titularesMin >= 2) soma(15, `${vidas.titularesMin} sócios ou mais, até 9 titulares`);
  else soma(8, "até 9 titulares");

  if (b?.decisor) soma(10, "sócio administrador identificado");

  if (site?.whatsapp?.length) soma(15, "WhatsApp comercial no site");
  else if (/^\+55\d{2}9\d{8}$/.test(lugar.phone_e164 ?? "")) soma(10, "telefone comercial é celular");
  else if (lugar.phone_e164) soma(5, "telefone fixo confirmado");

  soma(10, "bairro com rede forte das operadoras");

  if (site?.contratando) soma(10, "contratando agora");
  if (site?.planoComoBeneficio) soma(5, "já oferece plano: oportunidade de troca");
  if ((lugar.review_count ?? 0) >= 100) soma(5, "movimento alto (100+ avaliações)");

  // Sem CNPJ não dá para cotar PME: no máximo revisão.
  const foraDoRio = b?.municipio && semAcento(b.municipio) !== "rio de janeiro";
  if (foraDoRio) motivos.push(`CNPJ de ${b.municipio}: provável matriz de rede`);
  const grande = vidas && vidas.titularesMin >= 50;
  // Sem CNPJ não dá para cotar PME; rede grande ou matriz de fora decide longe da unidade: no máximo revisão.
  const teto = !b || foraDoRio || grande ? "revisar" : "abordar";
  const faixaPorNota = nota >= 70 ? "abordar" : nota >= 40 ? "revisar" : "descartar";
  const faixa = faixaPorNota === "abordar" && teto === "revisar" ? "revisar" : faixaPorNota;
  return { nota, faixa, motivos, vidas, eleg };
}

const csvCampo = (value) => {
  const texto = value === null || value === undefined ? "" : String(value);
  return /[;"\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
};

function etapaSaida() {
  const lugares = readJson("mapa.json", {});
  const sites = readJson("sites.json", {});
  const casamentos = readJson("cnpj.json", {});
  const vistos = { cnpj: new Set(), telefone: new Set(), dominio: new Set() };
  const linhas = [];
  let duplicados = 0;
  let fechados = 0;
  for (const lugar of Object.values(lugares)) {
    if (lugar.business_status !== "operational") {
      fechados += 1;
      continue;
    }
    const site = sites[lugar.feature_id];
    const ficha = casamentos[lugar.feature_id];
    const raiz = ficha?.cnpj?.slice(0, 8);
    const telefone = lugar.phone_e164;
    const dom = lugar.website && !SITES_GENERICOS.test(lugar.website) ? dominio(lugar.website) : null;
    if ((raiz && vistos.cnpj.has(raiz)) || (telefone && vistos.telefone.has(telefone)) || (dom && vistos.dominio.has(dom))) {
      duplicados += 1;
      continue;
    }
    if (raiz) vistos.cnpj.add(raiz);
    if (telefone) vistos.telefone.add(telefone);
    if (dom) vistos.dominio.add(dom);
    const p = pontuar(lugar, site, ficha);
    const b = ficha?.brasil;
    const busca = lugar.buscas[0];
    linhas.push({
      nota: p.nota,
      faixa: p.faixa,
      empresa: b?.razao || lugar.name,
      nome_no_mapa: lugar.name,
      segmento: `${busca.grupo}: ${busca.categoria}`,
      bairro: busca.bairro,
      elegibilidade: p.eleg.status,
      vidas_estimadas: p.vidas ? `${p.vidas.vidasMin} a ${p.vidas.vidasMax}` : "",
      socios: b?.socios ?? "",
      porte: b?.porte ?? "",
      mei: b ? (b.mei ? "sim" : "não") : "",
      abertura: b?.abertura ?? "",
      decisor: b?.decisor ? `${b.decisor.nome} (${b.decisor.qualificacao})` : "",
      plano_hoje: site?.planoComoBeneficio ? "oferece plano (troca)" : "desconhecido",
      contratando: site?.contratando ? "sim" : "",
      whatsapp_comercial: site?.whatsapp?.[0] ?? "",
      telefone: lugar.phone ?? "",
      email_comercial: site?.emails?.[0] ?? "",
      site: lugar.website ?? "",
      cnpj: ficha?.cnpj ?? "",
      cnpj_origem: ficha?.como ?? "",
      atividade: b?.cnaeDescricao ?? "",
      cep: cepDe(lugar.address),
      motivos: p.motivos.join(", "),
    });
  }
  linhas.sort((a, b) => b.nota - a.nota);
  const colunas = Object.keys(linhas[0] ?? {});
  const csv = [colunas.join(";"), ...linhas.map((l) => colunas.map((c) => csvCampo(l[c])).join(";"))].join("\r\n");
  writeFileSync(file("alvos.csv"), "﻿" + csv);

  const total = linhas.length;
  const pct = (n) => `${n} de ${total} (${total ? Math.round((n / total) * 100) : 0}%)`;
  const conta = (fn) => linhas.filter(fn).length;
  const lidos = Object.values(sites);
  const totalCreditos = creditos.mapa + creditos.sites;
  const resumo = [
    "# Piloto de dados da prospecção, fase 1",
    "",
    `Gerado em ${new Date().toLocaleString("pt-BR")}. Público: saúde e escritórios na Barra, Recreio e Jacarepaguá.`,
    "",
    "## Volume",
    "",
    `- Lugares no mapa: ${Object.keys(lugares).length}; fechados ou suspensos: ${fechados}; duplicados removidos: ${duplicados}`,
    `- Alvos únicos: ${total}`,
    `- Faixas: abordar ${conta((l) => l.faixa === "abordar")}, revisar ${conta((l) => l.faixa === "revisar")}, descartar ${conta((l) => l.faixa === "descartar")}`,
    "",
    "## O que importa para plano PME",
    "",
    `- CNPJ achado: ${pct(conta((l) => l.cnpj))} (site ${conta((l) => l.cnpj_origem === "site")}, telefone na Receita ${conta((l) => l.cnpj_origem === "receita: telefone")}, CEP e nome ${conta((l) => l.cnpj_origem === "receita: CEP e nome")})`,
    `- Elegível PME (ativo, 6 meses ou mais, não MEI): ${pct(conta((l) => l.elegibilidade === "elegível PME"))}`,
    `- MEI: ${pct(conta((l) => l.mei === "sim"))}`,
    `- Com faixa de vidas estimada: ${pct(conta((l) => l.vidas_estimadas))}`,
    `- Na faixa de 10 a 49 titulares (EPP): ${pct(conta((l) => /pequeno/i.test(l.porte)))}`,
    `- Sócio decisor identificado: ${pct(conta((l) => l.decisor))}`,
    `- Contratando agora: ${pct(conta((l) => l.contratando))}`,
    `- Já oferece plano (troca): ${pct(conta((l) => l.plano_hoje !== "desconhecido"))}`,
    "",
    "## Contato",
    "",
    `- WhatsApp comercial publicado no site: ${pct(conta((l) => l.whatsapp_comercial))}`,
    `- Telefone comercial é celular: ${pct(conta((l) => /^\(\d{2}\) 9/.test(l.telefone)))}`,
    `- Telefone confirmado no mapa: ${pct(conta((l) => l.telefone))}`,
    `- E-mail comercial no site: ${pct(conta((l) => l.email_comercial))}`,
    `- Sites lidos com sucesso: ${lidos.filter((s) => s.ok).length} de ${lidos.length}`,
    "",
    "## Custo",
    "",
    `- Créditos Firecrawl: mapa ${creditos.mapa}, sites ${creditos.sites}, total ${totalCreditos}`,
    `- Por alvo único: ${total ? (totalCreditos / total).toFixed(1) : "-"} créditos`,
    `- Por alvo elegível PME: ${conta((l) => l.elegibilidade === "elegível PME") ? (totalCreditos / conta((l) => l.elegibilidade === "elegível PME")).toFixed(1) : "-"} créditos`,
  ].join("\n");
  writeFileSync(file("resumo.md"), resumo + "\n");
  console.log(resumo);
}

const etapas = { receita: etapaReceita, mapa: etapaMapa, sites: etapaSites, cnpj: etapaCnpj, saida: etapaSaida };
if (stage === "tudo") {
  if (RECEITA_ZIP && !existsSync(file("receita-rio.json"))) await etapaReceita();
  for (const nome of ["mapa", "sites", "cnpj", "saida"]) await etapas[nome]();
} else if (etapas[stage]) {
  await etapas[stage]();
} else {
  console.error(`Etapa desconhecida: ${stage}`);
  process.exit(1);
}
