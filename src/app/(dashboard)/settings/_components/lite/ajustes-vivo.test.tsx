// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/components/ui/sonner", () => ({ toast }));
const fire = vi.hoisted(() => vi.fn(() => ({ motion: false, celebrate: false })));
vi.mock("@/lib/feedback/use-feedback", () => ({ useFeedback: () => fire }));
const tagActions = vi.hoisted(() => ({
  createLeadTagAction: vi.fn(),
  deleteLeadTagAction: vi.fn(async () => ({ success: true })),
  mergeLeadTagsAction: vi.fn(),
  updateLeadTagAction: vi.fn(),
}));
vi.mock("@/features/lead-tags/actions", () => tagActions);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/settings", useSearchParams: () => new URLSearchParams() }));

import { ResourcesLite } from "./resources-lite";
import { SettingsLite } from "./settings-lite";
import { TagsLite } from "./tags-lite";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Ajustes vivo (29/11/2026)", () => {
  it("Recursos: a faixa conta ligados, desligados e os que o diretor ajusta, e a situação vira pílula com ponto", () => {
    render(<ResourcesLite groups={[{
      id: "empresa",
      title: "Da empresa",
      items: [
        { id: "a", group: "empresa", title: "Placar", detail: "Ranking", decidedBy: "Diretor", enabled: true, adjustHref: "/settings?tab=placar" },
        { id: "b", group: "empresa", title: "Extensão", detail: "Piloto", decidedBy: "Plataforma", enabled: false },
        { id: "c", group: "empresa", title: "Voz", detail: "Sasá", decidedBy: "Diretor", enabled: true, adjustHref: "/settings?tab=voz-sasa" },
      ],
    }]} />);
    const strip = within(screen.getByLabelText("Resumo dos recursos"));
    expect(strip.getByText("Ligados").closest("[data-tone]")).toHaveTextContent("2");
    expect(strip.getByText("Ligados").closest("[data-tone]")).toHaveTextContent("de 3");
    expect(strip.getByText("Desligados").closest("[data-tone]")).toHaveTextContent("1");
    expect(strip.getByText("Você ajusta").closest("[data-tone]")).toHaveTextContent("2");
  });

  it("Etiquetas: a faixa conta as em uso e as sem uso, e excluir pede segurar o botão", async () => {
    const tag = (id: string, name: string, leadCount: number) => ({ id, name, colorHue: 200, leadCount, createdAt: new Date("2026-11-01T12:00:00Z") });
    render(<TagsLite initialTags={[tag("t1", "Retornar amanhã", 14), tag("t2", "Antiga", 0)] as never} />);
    const strip = within(screen.getByLabelText("Resumo das etiquetas"));
    expect(strip.getByText("Etiquetas").closest("[data-tone]")).toHaveTextContent("2");
    expect(strip.getByText("Em uso").closest("[data-tone]")).toHaveTextContent("1");
    expect(strip.getByText("Sem uso").closest("[data-tone]")).toHaveTextContent("1");

    fireEvent.click(screen.getAllByRole("button", { name: "Ações da etiqueta Antiga" })[0]!);
    fireEvent.click(screen.getByRole("menuitem", { name: "Excluir" }));
    const dialog = screen.getByRole("alertdialog", { name: "Excluir etiqueta?" });
    const confirm = within(dialog).getByRole("button", { name: "Excluir" });
    fireEvent.click(confirm);
    expect(tagActions.deleteLeadTagAction).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.keyDown(confirm, { key: "Enter" });
      await new Promise((resolve) => setTimeout(resolve, 1100));
    });
    expect(tagActions.deleteLeadTagAction).toHaveBeenCalledOnce();
  });

  it("Lista de seções: cada seção ganha tile e uma seção nova cai no tile neutro", () => {
    render(<SettingsLite sections={[
      { id: "conta", title: "Minha conta", description: "Dados", node: <p>conta</p> },
      { id: "seção-nova", title: "Nova", description: "Sem mapa", node: <p>nova</p> },
    ]} />);
    const nav = within(screen.getByRole("navigation", { name: "Seções das configurações" }));
    const tones = nav.getAllByRole("button").map((button) => button.querySelector("[data-tone]")?.getAttribute("data-tone"));
    expect(tones).toEqual(["blue", "neutral"]);
  });
});
