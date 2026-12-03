// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
  complete: vi.fn(),
  signIn: vi.fn(),
  addPasskey: vi.fn(),
  fire: vi.fn(),
  fireOnce: vi.fn<(...args: unknown[]) => { celebrate: boolean }>(() => ({ celebrate: false })),
  celebrate: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }) }));
vi.mock("@/components/ui/sonner", () => ({ toast: { error: mocks.toastError, success: mocks.toastSuccess } }));
vi.mock("@/shared/auth/client", () => ({
  authClient: { signIn: { email: mocks.signIn }, passkey: { addPasskey: mocks.addPasskey } },
}));
vi.mock("@/lib/feedback/use-feedback", () => ({ useFeedback: () => mocks.fire, fireFeedbackOnce: mocks.fireOnce }));
vi.mock("@/components/motion/success-overlay", () => ({ useSuccessOverlay: () => ({ celebrate: mocks.celebrate, node: null }) }));
vi.mock("@/app/(dashboard)/settings/security-actions", () => ({ recordSecurityAuditAction: vi.fn() }));
vi.mock("./onboarding-actions", () => ({ completeOnboardingAction: mocks.complete }));
// Arc components drive Motion springs that the global jsdom mock of motion/react does not implement.
vi.mock("@/components/arc/button/button", () => ({
  Button: ({ children, loading: _loading, variant: _variant, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean; variant?: string }) => (
    <button type="button" {...props}>{children}</button>
  ),
}));
vi.mock("@/components/arc/input/input", () => ({
  Input: ({ label, description: _description, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label: string; description?: string }) => (
    <label>{label}<input {...props} /></label>
  ),
}));
vi.mock("@/components/arc/password-field/password-field", () => ({
  PasswordField: ({ label, messages: _messages, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label: string; messages?: unknown }) => (
    <label>{label}<input type="password" {...props} /></label>
  ),
}));
vi.mock("@/components/arc/stepper/stepper", () => ({
  Stepper: ({ steps, current }: { steps: Array<{ label: string }>; current: number }) => <p>Etapa {current + 1} de {steps.length}</p>,
}));

import { OnboardingWizard } from "./onboarding-wizard";

const invitation = { id: "inv-1", email: "ana@example.test", tenantName: "Corretora", branchName: "Centro" };
const profile = { professionalName: "Ana Souza", phone: "21999990000", cpf: "111.222.333-44", internalCode: "AB12" };

function next(name: string | RegExp) {
  fireEvent.click(screen.getByRole("button", { name }));
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("OnboardingWizard", () => {
  it("starts on the profile step with the invitation data and the stepper", () => {
    render(<OnboardingWizard invitation={invitation} profile={profile} />);

    expect(screen.getByRole("heading", { level: 1, name: "Confirme seu perfil profissional" })).toBeTruthy();
    expect(screen.getByText("Etapa 1 de 5")).toBeTruthy();
    expect(screen.getByText(/Vínculo com Corretora · Unidade Centro/)).toBeTruthy();
  });

  it("blocks a CPF that does not match the profile and a missing birth date", () => {
    render(<OnboardingWizard invitation={invitation} profile={profile} />);
    next("Confirmar dados");

    fireEvent.change(screen.getByLabelText("CPF (opcional)"), { target: { value: "999.999.999-99" } });
    next("Validar dados");
    expect(mocks.toastError).toHaveBeenCalledWith("O CPF digitado não coincide com o CPF cadastrado para o perfil.");

    fireEvent.change(screen.getByLabelText("CPF (opcional)"), { target: { value: "" } });
    next("Validar dados");
    expect(mocks.toastError).toHaveBeenCalledWith("Por favor, informe sua data de nascimento.");
  });

  it("checks the password is filled and the confirmation before the terms", () => {
    render(<OnboardingWizard invitation={invitation} profile={profile} />);
    next("Confirmar dados");
    fireEvent.change(screen.getByLabelText("Data de nascimento"), { target: { value: "1990-05-10" } });
    next("Validar dados");

    fireEvent.change(screen.getByLabelText("Senha de acesso"), { target: { value: "" } });
    next("Confirmar senha");
    expect(mocks.toastError).toHaveBeenCalledWith("Digite uma senha.");

    fireEvent.change(screen.getByLabelText("Senha de acesso"), { target: { value: "SenhaForte#12345" } });
    fireEvent.change(screen.getByLabelText("Confirme sua senha"), { target: { value: "outra" } });
    next("Confirmar senha");
    expect(mocks.toastError).toHaveBeenCalledWith("As senhas não coincidem.");
  });

  it.each([false, true])("activates and signs in with the appropriate invitation credential (team link: %s)", async (teamLink) => {
    mocks.complete.mockResolvedValue({ success: true, email: "ana@example.test" });
    mocks.signIn.mockResolvedValue({ error: null });
    const teamToken = teamLink ? "a".repeat(43) : undefined;
    render(<OnboardingWizard teamToken={teamToken} invitation={{ ...invitation, email: teamLink ? null : invitation.email }}
      profile={teamLink ? { professionalName: "", phone: "", cpf: null, internalCode: "" } : profile} />);
    if (teamLink) {
      fireEvent.change(screen.getByLabelText("Nome profissional"), { target: { value: profile.professionalName } });
      fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: invitation.email } });
      fireEvent.change(screen.getByLabelText("Telefone"), { target: { value: profile.phone } });
    }

    next("Confirmar dados");
    fireEvent.change(screen.getByLabelText("Data de nascimento"), { target: { value: "1990-05-10" } });
    next("Validar dados");
    fireEvent.change(screen.getByLabelText("Senha de acesso"), { target: { value: "SenhaForte#12345" } });
    fireEvent.change(screen.getByLabelText("Confirme sua senha"), { target: { value: "SenhaForte#12345" } });
    next("Confirmar senha");

    // The terms checkbox is required: the browser itself blocks the submit until it is checked.
    fireEvent.click(screen.getByRole("button", { name: "Concluir e ativar" }));
    expect(mocks.complete).not.toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText(/Li e aceito os termos/));
    fireEvent.click(screen.getByRole("button", { name: "Concluir e ativar" }));

    await waitFor(() => expect(mocks.complete).toHaveBeenCalledTimes(1));
    const formData = mocks.complete.mock.calls[0][1] as FormData;
    expect(formData.get("invitationId")).toBe(teamLink ? null : invitation.id);
    expect(formData.get("teamToken")).toBe(teamToken ?? null);
    expect(formData.has("branchId")).toBe(false);
    expect(formData.has("supervisorId")).toBe(false);
    expect(formData.get("birthDate")).toBe("1990-05-10");
    expect(formData.get("termsAccepted")).toBe("on");
    await waitFor(() => expect(screen.getByRole("heading", { name: "Acesso com biometria" })).toBeTruthy());
    expect(mocks.signIn).toHaveBeenCalledWith({ email: "ana@example.test", password: "SenhaForte#12345" });
  });

  async function activate() {
    mocks.complete.mockResolvedValue({ success: true, email: "ana@example.test" });
    mocks.signIn.mockResolvedValue({ error: null });
    render(<OnboardingWizard invitation={invitation} profile={profile} />);
    next("Confirmar dados");
    fireEvent.change(screen.getByLabelText("Data de nascimento"), { target: { value: "1990-05-10" } });
    next("Validar dados");
    fireEvent.change(screen.getByLabelText("Senha de acesso"), { target: { value: "SenhaForte#12345" } });
    fireEvent.change(screen.getByLabelText("Confirme sua senha"), { target: { value: "SenhaForte#12345" } });
    next("Confirmar senha");
    fireEvent.click(screen.getByLabelText(/Li e aceito os termos/));
    fireEvent.click(screen.getByRole("button", { name: "Concluir e ativar" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Acesso com biometria" })).toBeTruthy());
  }

  it("concluir o onboarding celebra uma vez (nível 3), com a chave do convite", async () => {
    mocks.fireOnce.mockReturnValue({ celebrate: true });
    await activate();
    expect(mocks.fireOnce).toHaveBeenCalledWith("onboarding:inv-1", "celebrate", { budgetKey: "boas-vindas" }, expect.any(Boolean));
    expect(mocks.celebrate).toHaveBeenCalledTimes(1);
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
  });

  it("sem celebração (preferência ou limite), confirma com texto", async () => {
    mocks.fireOnce.mockReturnValue({ celebrate: false });
    await activate();
    expect(mocks.celebrate).not.toHaveBeenCalled();
    expect(mocks.toastSuccess).toHaveBeenCalledWith("Conta ativada. Boas-vindas ao time.");
  });

  it("biometria que falha mostra a causa em português e o que continua valendo", async () => {
    mocks.fireOnce.mockReturnValue({ celebrate: false });
    const original = (window as { PublicKeyCredential?: unknown }).PublicKeyCredential;
    Object.defineProperty(window, "PublicKeyCredential", { configurable: true, value: { isUserVerifyingPlatformAuthenticatorAvailable: async () => true } });
    mocks.addPasskey.mockResolvedValue({ error: { message: "The operation either timed out or was not allowed." } });
    try {
      await activate();
      fireEvent.click(await screen.findByRole("button", { name: "Ativar digital agora" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("A biometria não foi cadastrada. Sua conta já está ativa e você entra com a senha.");
      expect(mocks.fire).toHaveBeenCalledWith("error");
      expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeTruthy();
      expect(mocks.push).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, "PublicKeyCredential", { configurable: true, value: original });
    }
  });
});
