import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import type { DatabaseExecutor } from "@/shared/db";
import { issueSignupLink, signupTeamPreview, claimSignupLink } from "./supervisor-signup";

const mocks = vi.hoisted(() => ({
  db: vi.fn(), flag: vi.fn(), checkPermission: vi.fn(), invite: vi.fn(),
}));
vi.mock("@/shared/db", async () => ({
  schema: await import("@/shared/db/schema"), getDatabase: mocks.db,
}));
vi.mock("@/features/system-settings/queries", () => ({
  getFeatureFlag: mocks.flag, FEATURE_FLAGS: { SUPERVISOR_TEAM_SIGNUP: "signup", SUPERVISOR_MANAGEMENT_SHELL: "shell" },
}));
vi.mock("@/shared/auth/authorization", () => ({ requireCargoCapability: mocks.checkPermission }));
vi.mock("./onboarding-helpers", () => ({ generateNextInternalCode: () => "COR-000001", createBrokerInvitation: mocks.invite }));
vi.mock("@/features/erp/rules/advance-rules-server", () => ({ isBrokerBondReady: () => true }));

const scope = { tenantId: "company", branchId: "unit", supervisorId: "supervisor", bond: "interno" } as const;
const registration = { name: "Teste Equipe", email: "teste@example.test", phone: "21900001111" };
function database() {
  const values = vi.fn();
  const lockedTeam = vi.fn().mockResolvedValue([{ role: "supervisor", jobTitle: "supervisor", customRoleId: null }]);
  const limit = vi.fn().mockReturnValue({ for: lockedTeam });
  const query = { innerJoin: () => query, where: () => query, limit };
  // O link é lido (e travado) no cadastro, nunca apagado.
  const returning = vi.fn().mockResolvedValue([{ value: JSON.stringify(scope) }]);
  const linkQuery = { where: () => linkQuery, limit: () => ({ for: returning }) };
  const remove = vi.fn();
  const tx = {
    select: (fields: Record<string, unknown>) => ({ from: () => (Object.keys(fields ?? {}).join() === "value" ? linkQuery : query) }),
    insert: () => ({ values }),
    delete: remove,
    execute: vi.fn(),
  };
  mocks.db.mockReturnValue({ transaction: (run: (cx: typeof tx) => unknown) => run(tx) });
  return { tx: tx as unknown as DatabaseExecutor, values, returning, lockedTeam, limit, remove };
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.flag.mockResolvedValue("true");
  mocks.invite.mockResolvedValue({ id: "invitation" });
});

describe("links de cadastro da equipe", () => {
  it("grava o hash e o escopo e audita a emissão sem criar perfil", async () => {
    const { values } = database();
    const token = await issueSignupLink(scope);
    expect(token).toMatch(/^[\w-]{43}$/);
    expect(values).toHaveBeenCalledTimes(2);
    const [record] = values.mock.calls[0];
    expect(record.id).toBe("supervisor-team-signup:" + createHash("sha256").update(token).digest("hex"));
    expect(JSON.parse(record.value)).toEqual(scope);
    expect(record.expiresAt.getTime() - Date.now()).toBeCloseTo(72 * 3600000, -3);
    expect(JSON.stringify(values.mock.calls)).not.toContain(token);
  });
  it("bloqueia emissão e uso quando o Super-admin desativa", async () => {
    mocks.flag.mockResolvedValue("false");
    const { tx, returning, values } = database();
    await expect(issueSignupLink(scope)).rejects.toThrow("desativado");
    await expect(claimSignupLink(tx, "a".repeat(43), registration)).rejects.toThrow("expirou");
    await expect(signupTeamPreview("inválido")).rejects.toThrow();
    expect(values).not.toHaveBeenCalled();
    expect(returning).not.toHaveBeenCalled();
  });
  it("recusa link vencido e equipe que deixou de estar ativa", async () => {
    const { tx, returning, values, lockedTeam } = database();
    returning.mockResolvedValueOnce([]);
    await expect(claimSignupLink(tx, "a".repeat(43), registration)).rejects.toThrow("expirou");
    lockedTeam.mockResolvedValueOnce([]);
    await expect(claimSignupLink(tx, "a".repeat(43), registration)).rejects.toThrow("equipe");
    expect(values).not.toHaveBeenCalled();
  });
  it("o mesmo link cadastra vários corretores e continua valendo", async () => {
    const { tx, limit, returning, remove } = database();
    limit.mockImplementation(() => Object.assign(Promise.resolve([]), { for: () => Promise.resolve([{ role: "supervisor" }]) }));
    await claimSignupLink(tx, "a".repeat(43), registration);
    await claimSignupLink(tx, "a".repeat(43), { ...registration, email: "outro@example.test", phone: "21900002222" });
    expect(returning).toHaveBeenCalledTimes(2);
    expect(remove).not.toHaveBeenCalled();
    expect(mocks.invite).toHaveBeenCalledTimes(2);
  });
  it("atribui o corretor à unidade e ao supervisor gravados na emissão", async () => {
    const { tx, limit, values } = database();
    limit.mockReturnValueOnce({ for: () => [{ role: "supervisor" }] }).mockResolvedValue([]);
    await claimSignupLink(tx, "a".repeat(43), { ...registration, tenantId: "outra", supervisorId: "outro", role: "director" });
    expect(values).toHaveBeenCalledWith(expect.objectContaining({ tenantId: scope.tenantId, branchId: scope.branchId, managerId: scope.supervisorId }));
    expect(mocks.invite).toHaveBeenCalledWith(tx, scope.tenantId, scope.branchId, expect.any(String), registration.email,
      "broker", "broker", null, { supervisorId: scope.supervisorId });
  });
});
