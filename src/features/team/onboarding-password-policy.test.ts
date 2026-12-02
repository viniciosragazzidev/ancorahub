import { describe, expect, it } from "vitest";

import { passwordPolicyError } from "@/shared/auth/password-policy";
import { isOnboardingPasswordLongEnough, ONBOARDING_PASSWORD_MIN_LENGTH } from "./onboarding-password-policy";

describe("onboarding password policy", () => {
  it("only requires a non-empty password", () => {
    expect(ONBOARDING_PASSWORD_MIN_LENGTH).toBe(1);
    expect(isOnboardingPasswordLongEnough("")).toBe(false);
    expect(isOnboardingPasswordLongEnough("abc")).toBe(true);
    expect(isOnboardingPasswordLongEnough("1234567890")).toBe(true);
  });

  it("rejects passwords above the maximum", () => {
    expect(passwordPolicyError("a".repeat(129))).toMatch(/no máximo/);
  });
});
