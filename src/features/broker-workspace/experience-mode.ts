"use server";

import { cache } from "react";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { and, eq } from "drizzle-orm";

import { getRequiredTenantContext } from "@/shared/auth/tenant-context";
import { getDatabase, schema } from "@/shared/db";
import type { TenantContext } from "@/shared/auth/types";

export type ExperienceMode = "LIGHT" | "NORMAL";

const COOKIE_NAME = "ancora_experience_mode";
/** Escolha do supervisor entre a versão completa ("full", o padrão) e a simples ("simple"), feita no botão de troca. */
const SUPERVISOR_VERSION_COOKIE = "ancora_supervisor_version";

/**
 * The stored preference, read once per request: the layout, the page and the
 * rail all ask for the mode, and without a cookie each call was a round trip
 * through the small database pool.
 */
const readPreferredExperienceMode = cache(async (tenantId: string, userId: string) => {
  const [membership] = await getDatabase()
    .select({ preferredExperienceMode: schema.tenantMemberships.preferredExperienceMode })
    .from(schema.tenantMemberships)
    .where(and(
      eq(schema.tenantMemberships.tenantId, tenantId),
      eq(schema.tenantMemberships.userId, userId)
    ))
    .limit(1);
  return membership?.preferredExperienceMode ?? null;
});

/**
 * Resolves the active experience mode for the current request.
 * Priorities:
 * 1. Brokers always use LIGHT, regardless of old cookies or preferences.
 * 2. Other roles retain their governed mode and cookie/DB preferences.
 * 3. Without a trusted identity, never select the normal shell from a cookie.
 */
export async function getExperienceMode(customContext?: TenantContext): Promise<ExperienceMode> {
  let context = customContext;
  if (!context) {
    try {
      context = await getRequiredTenantContext();
    } catch {
      return "LIGHT";
    }
  }
  if (context.role === "broker") return "LIGHT";

  let cookieVal: string | undefined;
  let supervisorChoice: string | undefined;
  try {
    const cookieStore = await cookies();
    cookieVal = cookieStore.get(COOKIE_NAME)?.value;
    supervisorChoice = cookieStore.get(SUPERVISOR_VERSION_COOKIE)?.value;
  } catch {
    // If reading cookies fails outside request context, proceed to context check
  }

  // Gestor na versão antiga (10/11): sempre o modo normal, sem o Lite do gestor, com cookie ou preferência antigos.
  if (context.role === "manager") return "NORMAL";

  // Supervisor (02/12/2026): a versão completa é o padrão. O cookie e a preferência antigos não valem (a coluna nasce
  // LIGHT para todos); só a escolha feita no botão "Voltar para a versão simples" leva ao Lite do supervisor.
  if (context.role === "supervisor") {
    if (supervisorChoice !== "simple") return "NORMAL";
    const { isSupervisorLiteAvailable } = await import("./lite-audience");
    return (await isSupervisorLiteAvailable(context)) ? "LIGHT" : "NORMAL";
  }

  if (cookieVal === "LIGHT" || cookieVal === "NORMAL") return cookieVal;

  if (!context) return "LIGHT";

  try {
    const preferred = await readPreferredExperienceMode(context.tenantId, context.userId);
    if (preferred === "LIGHT" || preferred === "NORMAL") {
      return preferred as ExperienceMode;
    }
  } catch {
    // Fallback if db column read fails
  }

  // Brokers returned above; retain the historical title default for other roles.
  const isBroker = context.jobTitle === "broker";
  if (isBroker) return "LIGHT";
  // Supervisor Lite (team scope + flag): the supervisor starts in the Lite too.
  const { isSupervisorLiteAvailable } = await import("./lite-audience");
  if (await isSupervisorLiteAvailable(context)) return "LIGHT";
  return "NORMAL";
}

/**
 * Server Action to switch experience mode (LIGHT <-> NORMAL)
 * Updates database and sets HTTP cookie.
 */
export async function setExperienceModeAction(newMode: ExperienceMode): Promise<{ success: boolean; mode: ExperienceMode; error?: string }> {
  try {
    const context = await getRequiredTenantContext();
    const mode: ExperienceMode = newMode === "NORMAL" ? "NORMAL" : "LIGHT";

    if (context.role === "broker" && mode === "NORMAL") {
      try {
        await getDatabase().insert(schema.auditLogs).values({
          id: randomUUID(), userId: context.userId, entidade: "tenant_membership",
          entidadeId: `${context.tenantId}:${context.userId}`,
          acao: "experience_mode.normal_blocked_broker", createdAt: new Date(),
        });
      } catch {
        console.warn("[broker-workspace] normal_mode_blocked_audit_unavailable", { tenantId: context.tenantId });
      }
      return { success: false, mode: "LIGHT", error: "O modo Lite é obrigatório para corretores. O modo normal foi desativado." };
    }

    if (context.role === "manager" && mode === "LIGHT") {
      return { success: false, mode: "NORMAL", error: "O gestor usa a versão completa do sistema." };
    }

    // Supervisor (1/12/2026): a versão simples é o Lite do supervisor; sem ele ligado, fica na versão completa.
    if (context.role === "supervisor" && mode === "LIGHT") {
      const { isSupervisorLiteAvailable } = await import("./lite-audience");
      if (!(await isSupervisorLiteAvailable(context))) {
        return { success: false, mode: "NORMAL", error: "A versão simples do supervisor não está ligada na sua empresa." };
      }
    }

    try {
      const db = getDatabase();
      await db
        .update(schema.tenantMemberships)
        .set({ preferredExperienceMode: mode })
        .where(and(
          eq(schema.tenantMemberships.tenantId, context.tenantId),
          eq(schema.tenantMemberships.userId, context.userId)
        ));
    } catch {
      // Non-fatal if schema mismatch
    }

    const cookieStore = await cookies();
    cookieStore.set(COOKIE_NAME, mode, {
      path: "/",
      maxAge: 365 * 24 * 60 * 60,
      sameSite: "lax",
    });
    if (context.role === "supervisor") {
      cookieStore.set(SUPERVISOR_VERSION_COOKIE, mode === "LIGHT" ? "simple" : "full", { path: "/", maxAge: 365 * 24 * 60 * 60, sameSite: "lax" });
    }


    return { success: true, mode };
  } catch (error) {
    console.error("[broker-workspace] experience mode update failed", error);
    return {
      success: false,
      mode: newMode,
      error: "O modo de uso não foi alterado. Toque de novo.",
    };
  }
}
