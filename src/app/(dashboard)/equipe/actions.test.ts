import { beforeEach, describe, expect, it, vi } from "vitest";

// ── Mock state ───────────────────────────────────────────────────────
const state = vi.hoisted(() => {
  const schema = {
    leads: Symbol("leads"),
    leadInteractions: Symbol("leadInteractions"),
    leadDistributionEvents: Symbol("leadDistributionEvents"),
    auditLogs: Symbol("auditLogs"),
    user: Symbol("user"),
    session: Symbol("session"),
    extensionSessions: Symbol("extensionSessions"),
    tenantMemberships: Symbol("tenantMemberships"),
    customRoles: Symbol("customRoles"),
    branches: Symbol("branches"),
    brokerProfiles: Symbol("brokerProfiles"),
    brokerInvitations: Symbol("brokerInvitations"),
    // Zod enum values — must match production schema shape
    teamJobTitleValues: [
      "manager",
      "broker",
      "marketing",
      "finance",
      "operations",
      "support",
    ] as const,
  };

  const inserts: Array<{ table: symbol; values: Record<string, unknown> }> = [];
  const updates: Array<{ table: symbol; values: Record<string, unknown>; condition?: unknown }> = [];
  const deletes: Array<{ table: symbol }> = [];

  // ── Helper: builds a flexible chain of query methods ────────────────
  function queryChain({ rows, useLimit = true }: { rows: unknown[]; useLimit?: boolean }) {
    // If the chain ends without .limit(), make .where() return a thenable
    const whereResult = useLimit
      ? { limit: vi.fn(async () => rows) }
      : { then: vi.fn(async (cb: (value: unknown[]) => unknown) => cb(rows)) };
    const chain: Record<string, ReturnType<typeof vi.fn>> = {};
    chain.innerJoin = vi.fn(() => chain);
    chain.leftJoin = vi.fn(() => chain);
    chain.where = vi.fn(() => whereResult);
    return { from: vi.fn(() => chain) };
  }

  const db = {
    select: vi.fn(() => queryChain({ rows: [] })),
    insert: vi.fn((table: symbol) => ({
      values: vi.fn(async (values: Record<string, unknown>) => {
        inserts.push({ table, values });
      }),
    })),
    update: vi.fn((table: symbol) => ({
      set: vi.fn((values: Record<string, unknown>) => ({
        where: vi.fn(async (condition: unknown) => {
          updates.push({ table, values, condition });
        }),
      })),
    })),
    delete: vi.fn((table: symbol) => ({
      where: vi.fn(async () => {
        deletes.push({ table });
      }),
    })),
    transaction: vi.fn(async (callback: (tx: typeof db) => Promise<unknown>) => callback(db)),
  };

  // ── Helper to reconfigure db.select for a specific query pattern ──
  function setSelectResult(
    pattern: "member" | "leads" | "profile" | "memberAndLeads",
    rows: unknown[],
  ) {
    // For simplicity, just override select to return a chain matching the
    // most specific pattern needed. We use callCount inside the implementation.
    db.select.mockImplementation(() => {
      if (pattern === "member") {
        return queryChain({ rows, useLimit: true });
      }
      if (pattern === "leads") {
        return queryChain({ rows, useLimit: false });
      }
      if (pattern === "profile") {
        return queryChain({ rows, useLimit: true });
      }
      // Default: member + leads + profile (3 sequential selects)
      return queryChain({ rows, useLimit: true });
    });
  }

  return {
    schema,
    inserts,
    updates,
    deletes,
    db,
    queryChain,
    setSelectResult,
    mockTenantContext: {
      tenantId: "tenant-test",
      userId: "director-test",
      role: "director" as "director" | "manager" | "supervisor",
      branchId: "branch-test",
      jobTitle: "director",
    },
  };
});

// ── Mocks ─────────────────────────────────────────────────────────────
vi.mock("server-only", () => ({}));
vi.mock("@/features/team/broker-unit-move", () => ({ moveBrokerBookToUnit: vi.fn(async () => ({ leads: 0, clients: 0 })) }));
vi.mock("@/shared/db", () => ({
  getDatabase: () => state.db,
  schema: state.schema,
}));

vi.mock("@/shared/auth/tenant-context", () => ({
  getRequiredTenantContext: () => Promise.resolve(state.mockTenantContext),
  invalidateTenantContextCache: () => undefined,
}));

vi.mock("@/shared/auth/team-permissions", () => ({
  canManageMember: (context: { userId: string; role: string; branchId: string | null }, target: { userId: string; role: string; branchId: string | null }) => {
    if (context.role === "director") return context.userId !== target.userId;
    if (context.userId === target.userId || target.branchId !== context.branchId) return false;
    if (context.role === "manager") return target.role === "broker" || target.role === "supervisor";
    return context.role === "supervisor" && target.role === "broker";
  },
  requireCanManageMember: vi.fn(),
  requireCanCreateRole: vi.fn(),
  requireCanUpdateMemberAuthority: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

const supervision = vi.hoisted(() => ({ detach: vi.fn(async () => {}), sync: vi.fn(async () => {}), clear: vi.fn(async () => {}) }));
vi.mock("@/features/team/supervised-brokers", () => ({
  detachFromSupervision: supervision.detach,
  syncSupervisedBrokers: supervision.sync,
  clearSupervisedBrokers: supervision.clear,
  supervisedBrokersField: { parse: () => undefined },
}));

vi.mock("drizzle-orm", () => ({
  and: vi.fn((...args: unknown[]) => args),
  isNull: vi.fn((field: unknown) => ({ field, isNull: true })),
  inArray: vi.fn((field: unknown, values: unknown[]) => ({ field, values })),
  eq: vi.fn((a: unknown, b: unknown) => ({ field: a, value: b })),
  ne: vi.fn((a: unknown, b: unknown) => ({ field: a, value: b })),
  or: vi.fn((...args: unknown[]) => args),
  sql: vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => ({ sql: strings.join("?"), values })),
}));

const resend = vi.hoisted(() => vi.fn<(id: unknown) => Promise<{ token: string; whatsappStatus: string }>>(async () => ({ token: "token-1", whatsappStatus: "queued" })));
vi.mock("@/features/team/resend-invitation", () => ({ resendTeamInvitation: (id: unknown) => resend(id) }));

import { deleteTeamMemberAction, resendInviteAction, revokeInviteAction, updateTeamMemberAction, toggleTeamMemberStatusAction, bulkToggleTeamMemberStatusAction } from "./actions";

// ── Helpers ────────────────────────────────────────────────────────────
function inserted(table: symbol) {
  return state.inserts.filter((item) => item.table === table).map((item) => item.values);
}

function updated(table: symbol) {
  return state.updates.filter((item) => item.table === table).map((item) => item.values);
}

function deleted(table: symbol) {
  return state.deletes.filter((item) => item.table === table);
}

function makeFormData(memberId = "00000000-0000-4000-8000-000000000001") {
  const fd = new FormData();
  fd.append("memberId", memberId);
  return fd;
}

describe("updateTeamMemberAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.inserts.length = 0;
    state.updates.length = 0;
    state.deletes.length = 0;
  });

  it("persists authority changes and revokes the member sessions", async () => {
    let callCount = 0;
    state.db.select.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return state.queryChain({
          rows: [{
            membershipId: "membership-test",
            userId: "broker-test",
            profileId: "profile-test",
            role: "broker",
            jobTitle: "broker",
            customRoleScope: null,
            branchId: "00000000-0000-4000-8000-000000000010",
            status: "active",
          }],
          useLimit: true,
        });
      }
      if (callCount === 2) {
        return state.queryChain({
          rows: [{ id: "00000000-0000-4000-8000-000000000020" }],
          useLimit: true,
        });
      }
      return state.queryChain({ rows: [], useLimit: true });
    });

    const formData = new FormData();
    formData.set("memberId", "00000000-0000-4000-8000-000000000001");
    formData.set("name", "Gestor Atualizado");
    formData.set("email", "gestor@example.com");
    formData.set("role", "manager");
    formData.set("jobTitle", "manager");
    formData.set("branchId", "00000000-0000-4000-8000-000000000020");

    const result = await updateTeamMemberAction({}, formData);

    expect(result).toEqual({ success: true });
    expect(updated(state.schema.tenantMemberships)).toContainEqual(
      expect.objectContaining({
        role: "manager",
        jobTitle: "manager",
        branchId: "00000000-0000-4000-8000-000000000020",
      }),
    );
    expect(deleted(state.schema.session)).toHaveLength(1);
    expect(updated(state.schema.extensionSessions)).toEqual([{ revokedAt: expect.any(Date) }]);
    const revocation = state.updates.find((item) => item.table === state.schema.extensionSessions);
    expect(revocation?.condition).toEqual(expect.arrayContaining([expect.objectContaining({ value: "broker-test" }), expect.objectContaining({ value: "tenant-test" })]));
    expect(inserted(state.schema.auditLogs)).toContainEqual(
      expect.objectContaining({
        entidade: "tenant_membership",
        acao: "revogou_sessoes_por_alteracao_de_autoridade",
      }),
    );
  });

  it("updates the broker profile when the member is rendered from broker_profiles", async () => {
    let callCount = 0;
    state.db.select.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return state.queryChain({ rows: [], useLimit: true });
      }
      if (callCount === 2) {
        return state.queryChain({
          rows: [{
            profileId: "00000000-0000-4000-8000-000000000030",
            userId: null,
            role: "broker",
            jobTitle: "broker",
            customRoleId: null,
            customRoleScope: null,
            branchId: "00000000-0000-4000-8000-000000000010",
          }],
          useLimit: true,
        });
      }
      if (callCount === 3) {
        return state.queryChain({ rows: [{ id: "00000000-0000-4000-8000-000000000010" }], useLimit: true });
      }
      return state.queryChain({ rows: [], useLimit: true });
    });

    const formData = new FormData();
    formData.set("memberId", "00000000-0000-4000-8000-000000000030");
    formData.set("name", "Corretora Atualizada");
    formData.set("email", "corretora.atualizada@example.com");
    formData.set("role", "broker");
    formData.set("jobTitle", "broker");
    formData.set("branchId", "00000000-0000-4000-8000-000000000010");

    const result = await updateTeamMemberAction({}, formData);

    expect(result).toEqual({ success: true });
    expect(updated(state.schema.brokerProfiles)).toContainEqual(expect.objectContaining({
      professionalName: "Corretora Atualizada",
      invitedEmail: "corretora.atualizada@example.com",
    }));
  });
});

describe("revokeInviteAction scope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.inserts.length = 0; state.updates.length = 0; state.deletes.length = 0;
    Object.assign(state.mockTenantContext, { tenantId: "tenant-test", userId: "manager-test", role: "manager", branchId: "branch-test" });
  });

  it("rejects a pending invite outside the manager unit", async () => {
    state.db.select.mockImplementation(() => state.queryChain({ rows: [{ id: "invite-1", status: "PENDING", userId: null, role: "broker", branchId: "branch-other", supervisorId: null, membershipRole: null }], useLimit: true }));
    const form = new FormData(); form.set("invitationId", "invite-1");
    const result = await revokeInviteAction({}, form);
    expect(result.success).toBe(false);
    expect(updated(state.schema.brokerInvitations)).toHaveLength(0);
  });

  it("revokes a pending invite in the manager unit", async () => {
    state.db.select.mockImplementation(() => state.queryChain({ rows: [{ id: "invite-1", status: "PENDING", userId: null, role: "broker", branchId: "branch-test", supervisorId: null, membershipRole: null }], useLimit: true }));
    const form = new FormData(); form.set("invitationId", "invite-1");
    const result = await revokeInviteAction({}, form);
    expect(result).toEqual({ success: true });
    expect(updated(state.schema.brokerInvitations)).toContainEqual(expect.objectContaining({ status: "REVOKED" }));
  });
});

describe("resendInviteAction from the Lite team list (membership id)", () => {
  // Each select answers in order: pending invitation, then membership, then profile.
  const selects = (...results: unknown[][]) => {
    for (const rows of results) state.db.select.mockImplementationOnce(() => state.queryChain({ rows, useLimit: true }));
  };
  const resendWith = (memberId: string) => {
    const form = new FormData(); form.set("memberId", memberId);
    return resendInviteAction({}, form);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    state.db.select.mockReset();
    state.db.select.mockImplementation(() => state.queryChain({ rows: [] }));
    Object.assign(state.mockTenantContext, { tenantId: "tenant-test", userId: "director-test", role: "director", branchId: "branch-test" });
  });

  it("resends a pending invitation found through the member id", async () => {
    selects([{ id: "invite-1", status: "PENDING", userId: "user-1", role: "broker", branchId: "branch-test", supervisorId: null, membershipRole: "broker", memberBranchId: "branch-test" }]);
    const result = await resendWith("membership-1");
    expect(result).toEqual({ success: true, token: "token-1", whatsappStatus: "queued" });
    expect(resend).toHaveBeenCalledWith("membership-1");
  });

  it("resends for a member whose invitation expired (no pending one)", async () => {
    selects([], [{ userId: "user-1", role: "broker", branchId: "branch-test", supervisorId: null }]);
    const result = await resendWith("membership-1");
    expect(result.success).toBe(true);
    expect(resend).toHaveBeenCalledWith("membership-1");
  });

  it("keeps the scope error for a member outside the supervisor's team", async () => {
    Object.assign(state.mockTenantContext, { userId: "supervisor-test", role: "supervisor", branchId: "branch-test" });
    selects([], [{ userId: "user-1", role: "broker", branchId: "branch-test", supervisorId: "other-supervisor" }]);
    const result = await resendWith("membership-1");
    expect(result).toEqual({ success: false, error: "Este convite está fora do seu escopo de gestão." });
    expect(resend).not.toHaveBeenCalled();
  });

  it("says not found instead of out of scope when nothing matches", async () => {
    const result = await resendWith("missing-id");
    expect(result).toEqual({ success: false, error: "Convite ou membro não encontrado." });
    expect(resend).not.toHaveBeenCalled();
  });
});

describe("deleteTeamMemberAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.inserts.length = 0;
    state.updates.length = 0;
    state.deletes.length = 0;
  });

  it("unassigns all leads when the broker has assigned leads", async () => {
    // Configure 3 sequential selects:
    // 1. Member query → returns member
    // 2. Leads query → returns 2 leads (no limit)
    // 3. Profile query → returns profile
    let callCount = 0;
    state.db.select.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return state.queryChain({
          rows: [{ membershipId: "membership-test", userId: "broker-test", role: "broker", branchId: "branch-test" }],
          useLimit: true,
        });
      }
      if (callCount === 2) {
        return state.queryChain({
          rows: [{ id: "lead-1", branchId: "branch-test" }, { id: "lead-2", branchId: "branch-test" }],
          useLimit: false,
        });
      }
      return state.queryChain({ rows: [{ id: "profile-test" }], useLimit: true });
    });

    const result = await deleteTeamMemberAction({}, makeFormData());

    // Should succeed
    expect(result).toEqual({ success: true });

    // 1. Leads should be updated
    const leadUpdates = updated(state.schema.leads);
    expect(leadUpdates).toHaveLength(1);
    expect(leadUpdates[0]).toMatchObject({
      corretorId: null,
      distributionStatus: "returned_to_queue",
      assignedAt: null,
    });

    // 2. Lead interactions (2 leads → 2 interactions)
    expect(inserted(state.schema.leadInteractions)).toHaveLength(2);
    for (const interaction of inserted(state.schema.leadInteractions)) {
      expect(interaction).toMatchObject({
        tipo: "system_alert",
        conteudo: expect.stringContaining("corretor foi excluído"),
      });
    }

    // 3. Distribution events (2 leads → 2 events)
    expect(inserted(state.schema.leadDistributionEvents)).toHaveLength(2);
    for (const event of inserted(state.schema.leadDistributionEvents)) {
      expect(event).toMatchObject({
        action: "returned_to_queue",
        previousOwnerId: "broker-test",
        newOwnerId: null,
        reason: "Corretor excluído",
      });
    }

    // 4. Audit logs: 2 lead + 1 member = 3
    const auditLogs = inserted(state.schema.auditLogs);
    expect(auditLogs).toHaveLength(3);
    expect(auditLogs.filter((l) => l.entidade === "lead")).toHaveLength(2);
    expect(auditLogs.filter((l) => l.entidade === "lead")).toContainEqual(
      expect.objectContaining({ acao: "lead.returned_to_queue" }),
    );
    expect(auditLogs.filter((l) => l.entidade === "tenant_membership")).toContainEqual(
      expect.objectContaining({ acao: "excluiu_membro" }),
    );

    // 5. Member records should be deleted
    expect(deleted(state.schema.tenantMemberships)).toHaveLength(1);
    expect(deleted(state.schema.brokerProfiles)).toHaveLength(1);
    expect(deleted(state.schema.user)).toHaveLength(0);
  });

  it("skips lead handling when broker has no assigned leads", async () => {
    // 1. Member found
    // 2. Leads query → empty array
    // 3. Profile found
    let callCount = 0;
    state.db.select.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return state.queryChain({
          rows: [{ membershipId: "membership-test", userId: "broker-test", role: "broker", branchId: "branch-test" }],
          useLimit: true,
        });
      }
      if (callCount === 2) {
        return state.queryChain({ rows: [], useLimit: false });
      }
      return state.queryChain({ rows: [{ id: "profile-test" }], useLimit: true });
    });

    const result = await deleteTeamMemberAction({}, makeFormData());

    expect(result).toEqual({ success: true });

    // No lead interactions or distribution events
    expect(inserted(state.schema.leadInteractions)).toHaveLength(0);
    expect(inserted(state.schema.leadDistributionEvents)).toHaveLength(0);

    // Only the member audit log
    const auditLogs = inserted(state.schema.auditLogs);
    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0]).toMatchObject({ entidade: "tenant_membership", acao: "excluiu_membro" });

    // Member should be deleted
    expect(deleted(state.schema.user)).toHaveLength(0);
  });

  it("returns error when member is not found", async () => {
    // Both member and profile queries return empty
    let callCount = 0;
    state.db.select.mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return state.queryChain({ rows: [], useLimit: true });
      }
      // Else branch → profile query
      return state.queryChain({ rows: [], useLimit: true });
    });

    const result = await deleteTeamMemberAction({}, makeFormData());

    expect(result).toEqual({ success: false, error: "Membro não encontrado." });
    expect(state.inserts).toHaveLength(0);
    expect(state.deletes).toHaveLength(0);
  });
});

describe("revogação de extensão ao desativar membros", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.updates.length = 0; state.inserts.length = 0; state.deletes.length = 0;
    Object.assign(state.mockTenantContext, { tenantId: "tenant-test", userId: "director-test", role: "director", branchId: "branch-test" });
    state.setSelectResult("member", [{ membershipId: "membership-test", userId: "broker-test", role: "broker", branchId: "branch-test", status: "active" }]);
  });
  it("toggle desativa e revoga extensão somente do membro e tenant", async () => {
    const result = await toggleTeamMemberStatusAction({}, makeFormData());
    expect(result.success).toBe(true);
    expect(updated(state.schema.extensionSessions)).toEqual([{ revokedAt: expect.any(Date) }]);
    expect(state.updates.find((item) => item.table === state.schema.extensionSessions)?.condition).toEqual(expect.arrayContaining([
      expect.objectContaining({ value: "broker-test" }), expect.objectContaining({ value: "tenant-test" }),
    ]));
  });
  it("bulk desativa e revoga extensão junto com a sessão web", async () => {
    const form = new FormData(); form.append("memberIds", "membership-test"); form.set("targetStatus", "disabled");
    const result = await bulkToggleTeamMemberStatusAction({}, form);
    expect(result.success).toBe(true);
    expect(deleted(state.schema.session)).toHaveLength(1);
    expect(updated(state.schema.extensionSessions)).toEqual([{ revokedAt: expect.any(Date) }]);
    expect(state.updates.find((item) => item.table === state.schema.extensionSessions)?.condition).toEqual(expect.arrayContaining([
      expect.objectContaining({ value: "broker-test" }), expect.objectContaining({ value: "tenant-test" }),
    ]));
  });
  it("reativar membro não reativa tokens revogados nem revoga novas sessões", async () => {
    state.setSelectResult("member", [{ membershipId: "membership-test", userId: "broker-test", role: "broker", branchId: "branch-test", status: "disabled" }]);
    expect((await toggleTeamMemberStatusAction({}, makeFormData())).success).toBe(true);
    expect(updated(state.schema.extensionSessions)).toHaveLength(0);
  });
});
