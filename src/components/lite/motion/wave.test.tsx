// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LiteWave } from "./wave";

afterEach(cleanup);

describe("LiteWave sem WebGL2 (jsdom)", () => {
  it("troca a vista na hora e avisa o fim", () => {
    const onFinish = vi.fn();
    const { rerender } = render(<LiteWave revealed={false} revealedContent={<p>Depois</p>} onFinish={onFinish}><p>Antes</p></LiteWave>);
    expect(screen.getByText("Antes")).toBeTruthy();
    expect(screen.queryByText("Depois")).toBeNull();
    rerender(<LiteWave revealed revealedContent={<p>Depois</p>} onFinish={onFinish}><p>Antes</p></LiteWave>);
    expect(screen.getByText("Depois")).toBeTruthy();
    expect(onFinish).toHaveBeenCalledWith(true);
  });

  it("sem segunda vista, mantém a própria tela e o que fica por cima", () => {
    render(<LiteWave playKey="pronto" overlay={<button type="button">Confirmar</button>}><p>Tela</p></LiteWave>);
    expect(screen.getByText("Tela")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Confirmar" })).toBeTruthy();
  });
});
