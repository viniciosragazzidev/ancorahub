import { beforeEach, describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";

import type { TenantContext } from "@/shared/auth/types";

const state = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown>>, waiting: [] as Array<Record<string, unknown>>, setting: null as string | null }));
const database = vi.hoisted(() => {
  const chain: Record<string, unknown> = {};
  for (const method of ["select", "from", "leftJoin"]) chain[method] = vi.fn(() => chain);
  chain.where = vi.fn(async () => state.rows);
  return chain as Record<string, ReturnType<typeof vi.fn>>;
});
vi.mock("server-only", () => ({}));
vi.mock("@/shared/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/db")>()),
  getDatabase: () => database,
}));
vi.mock("@/features/system-settings/queries", () => ({ getSystemSetting: vi.fn(async () => state.setting) }));
vi.mock("./queries", () => ({ loadCustomerWaitingLeads: vi.fn(async () => state.waiting) }));

import { loadCustomerWaitingLeads } from "./queries";
import { clearWaitingCache, countWaitingLeads, listWaitingLeads } from "./waiting-list";

const render = (query: Parameters<PgDialect["sqlToQuery"]>[0]) => new PgDialect().sqlToQuery(query);
const director: TenantContext = { userId: "dir-1", tenantId: "t-1", role: "director", jobTitle: "director", branchId: null };

const assessment = (minutes: number, unanswered: number, start: string) => ({
  waitingBusinessMinutes: minutes, unansweredCount: unanswered, customerQuote: "Oi, alguém aí? Preciso da cotação ainda hoje por favor, obrigada pela atenção de vocês", clockStartedAt: start, urgent: false,
});

beforeEach(() => {
  clearWaitingCache();
  vi.clearAllMocks();
  state.setting = null;
  state.waiting = [
    { leadId: "l-1", brokerId: "b-1", assessment: assessment(20, 1, "2026-11-27T12:00:00.000Z") },
    { leadId: "l-2", brokerId: "b-2", assessment: assessment(300, 8, "2026-11-25T12:00:00.000Z") },
    { leadId: "l-3", brokerId: "b-1", assessment: assessment(20, 3, "2026-11-27T12:00:00.000Z") },
  ];
  state.rows = [{ id: "l-1", nome: "Ana" }, { id: "l-2", nome: "Jane Lidia" }, { id: "l-3", nome: "Caio" }];
});

describe("lista Esperando resposta", () => {
  it("ordena de quem espera há mais tempo; empate vai para quem tem mais mensagens sem resposta", async () => {
    const { rows } = await listWaitingLeads(director);
    expect(rows.map((row) => row.id)).toEqual(["l-2", "l-3", "l-1"]);
    expect(rows[0]!.waiting).toMatchObject({ waitingMinutes: 300, unansweredCount: 8 });
    expect(rows[0]!.waiting.customerQuote!.length).toBeLessThanOrEqual(70);
  });

  it("usa os tempos da empresa na regra de espera", async () => {
    state.setting = JSON.stringify({ brokerMinutes: 10, teamMinutes: 30, directorMinutes: 90, redistributeMinutes: 200 });
    const { settings } = await listWaitingLeads(director);
    expect(settings.brokerMinutes).toBe(10);
    expect(loadCustomerWaitingLeads).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "t-1", policy: { acknowledgeMinutes: 10, secondChargeMinutes: 30, directorMinutes: 90, reassignMinutes: 200 } }));
  });

  it("diretor: a empresa, só os leads que estão esperando", async () => {
    await listWaitingLeads(director);
    const where = render(database.where.mock.calls[0]![0]);
    expect(where.params).toEqual(expect.arrayContaining(["t-1", "l-1", "l-2", "l-3"]));
    expect(where.sql).not.toContain('"leads"."corretor_id" = ');
  });

  it("corretor: só os clientes dele, também no banco", async () => {
    const broker: TenantContext = { ...director, role: "broker", jobTitle: "broker", userId: "b-1", branchId: "br-1" };
    await listWaitingLeads(broker);
    const where = render(database.where.mock.calls[0]![0]);
    expect(where.params).not.toContain("l-2");
    expect(where.params).toEqual(expect.arrayContaining(["l-1", "l-3", "b-1"]));
    expect(where.sql).toContain('"leads"."corretor_id" = ');
  });

  it("gestor: só a unidade dele", async () => {
    await listWaitingLeads({ ...director, role: "manager", jobTitle: "manager", branchId: "br-7" });
    const where = render(database.where.mock.calls[0]![0]);
    // 03/12: fila da unidade ou corretor da unidade (sem frios), pela unidade escolhida no menu.
    expect(where.sql).toContain("uq.branch_id in");
    expect(where.params).toContain("br-7");
  });

  it("supervisor com equipe: só os corretores da equipe", async () => {
    await listWaitingLeads({ ...director, role: "supervisor", jobTitle: "supervisor", branchId: "br-7", userId: "sup-1", supervisorTeamScope: true });
    const where = render(database.where.mock.calls[0]![0]);
    expect(where.sql.toLowerCase()).toContain("supervisor");
    expect(where.params).toContain("sup-1");
  });

  it("ninguém esperando: não consulta os leads", async () => {
    state.waiting = [];
    expect((await listWaitingLeads(director)).rows).toEqual([]);
    expect(database.where).not.toHaveBeenCalled();
  });
});

describe("contador do menu", () => {
  it("conta no escopo de quem vê", async () => {
    state.rows = [{ value: 3 }];
    expect(await countWaitingLeads(director)).toBe(3);
  });

  it("corretor sem cliente esperando: zero sem consultar", async () => {
    expect(await countWaitingLeads({ ...director, role: "broker", jobTitle: "broker", userId: "b-9" })).toBe(0);
    expect(database.where).not.toHaveBeenCalled();
  });
});
