/**
 * WhatsApp do plantão de hoje (30/11/2026): regras puras, sem I/O.
 * Quem está escalado hoje (escala efetiva: semanal mais a publicada do dia, sem pausados) e a situação do WhatsApp
 * pessoal (WAHA) de cada um. Um corretor em dois plantões conta uma vez só.
 */
import { filterPausedDutyAssignmentsBeforeResolution, selectEffectiveDutyAssignments } from "@/features/lead-distribution/dated-duty-roster";
import { getDutyWindowOnDate } from "@/features/lead-distribution/duty-presence-domain";

import type { NumeroEmpresaAviso } from "./aviso-whatsapp";
import { classificarSituacao, ordenarLinhas, type ConexaoSalva, type SituacaoWhatsApp } from "./situacao";

export type EscalaHojeLinha = {
  id: string;
  scheduleId: string;
  scheduleName: string;
  scheduleTimezone: string;
  scheduleValidFrom: Date;
  scheduleValidUntil: Date | null;
  brokerId: string;
  brokerName: string;
  dayOfWeek: number;
  startsAt: string;
  endsAt: string;
  validFrom: Date;
  validUntil: Date | null;
  dutyDate: string | null;
  pausedAt: Date | null;
  status: string;
};

export type PlantonistaHoje = { corretorId: string; nome: string; plantoes: string[] };

/** Plantonistas de `hoje` (data de São Paulo, AAAA-MM-DD), um por corretor, com os nomes dos plantões do dia. */
export function plantonistasDeHoje(linhas: readonly EscalaHojeLinha[], hoje: string, publicados: ReadonlySet<string> | null): PlantonistaHoje[] {
  const grupos = new Map<string, EscalaHojeLinha[]>();
  for (const linha of filterPausedDutyAssignmentsBeforeResolution(linhas.filter((item) => item.status === "active"))) {
    const chave = `${linha.scheduleId}|${linha.brokerId}`;
    grupos.set(chave, [...(grupos.get(chave) ?? []), linha]);
  }
  const porCorretor = new Map<string, PlantonistaHoje>();
  for (const grupo of grupos.values()) {
    for (const linha of selectEffectiveDutyAssignments(grupo, hoje, publicados)) {
      const janela = getDutyWindowOnDate({ dayOfWeek: linha.dayOfWeek, startsAt: linha.startsAt, endsAt: linha.endsAt, timezone: linha.scheduleTimezone }, hoje);
      if (!janela) continue;
      if (janela.startsAt < linha.validFrom || (linha.validUntil && janela.startsAt >= linha.validUntil)) continue;
      if (janela.startsAt < linha.scheduleValidFrom || (linha.scheduleValidUntil && janela.startsAt >= linha.scheduleValidUntil)) continue;
      const atual = porCorretor.get(linha.brokerId) ?? { corretorId: linha.brokerId, nome: linha.brokerName, plantoes: [] };
      if (!atual.plantoes.includes(linha.scheduleName)) atual.plantoes.push(linha.scheduleName);
      porCorretor.set(linha.brokerId, atual);
    }
  }
  return [...porCorretor.values()];
}

export type PlantonistaWhatsApp = PlantonistaHoje & { situacao: SituacaoWhatsApp; desde: string | null };

export type WhatsAppDoPlantao = {
  /** Data do plantão (AAAA-MM-DD, São Paulo). */
  data: string;
  total: number;
  /** Plantões diferentes com gente escalada hoje. */
  plantoes: number;
  conectados: PlantonistaWhatsApp[];
  /** Caiu, esperando o QR ou nunca conectou; quem caiu primeiro. */
  semWhatsApp: PlantonistaWhatsApp[];
  /** O WhatsApp da empresa, por onde o "Avisar para conectar" também sai (30/11/2026). Ausente: não consultado. */
  numeroEmpresa?: NumeroEmpresaAviso;
};

export type ConexaoDoCorretor = NonNullable<ConexaoSalva> & { updatedAt: Date | string | null };

/** Junta a escala do dia com as conexões salvas (uma por corretor: a `ready`, senão a mais recente). */
export function resumirWhatsAppDoPlantao(data: string, plantonistas: readonly PlantonistaHoje[], conexoes: ReadonlyMap<string, ConexaoDoCorretor>): WhatsAppDoPlantao {
  const linhas = plantonistas.map((plantonista): PlantonistaWhatsApp => {
    const conexao = conexoes.get(plantonista.corretorId) ?? null;
    return {
      ...plantonista,
      situacao: classificarSituacao(conexao),
      desde: conexao?.updatedAt ? new Date(conexao.updatedAt).toISOString() : null,
    };
  });
  const ordenadas = ordenarLinhas(linhas);
  return {
    data,
    total: linhas.length,
    plantoes: new Set(linhas.flatMap((linha) => linha.plantoes)).size,
    conectados: ordenadas.filter((linha) => linha.situacao === "conectado"),
    semWhatsApp: ordenadas.filter((linha) => linha.situacao !== "conectado"),
  };
}

/** Janela de 15 minutos do aviso manual: apertar duas vezes seguidas não avisa ninguém duas vezes. */
export const JANELA_AVISO_PLANTAO_MS = 15 * 60_000;

export function chaveAvisoPlantaoSemWhatsapp(corretorId: string, agora: Date) {
  return `whatsapp-reconexao-plantao:${corretorId}:${Math.floor(agora.getTime() / JANELA_AVISO_PLANTAO_MS)}`;
}

export const MENSAGEM_AVISO_PLANTAO_HOJE =
  "Você está de plantão hoje e seu WhatsApp não está conectado. Abra Configurações e escaneie o QR para suas conversas com os clientes entrarem no CRM.";
