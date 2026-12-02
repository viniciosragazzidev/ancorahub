// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AcceptGate } from "./accept-gate";

afterEach(() => cleanup());

describe("AcceptGate", () => {
  it("mostra só o nome do lead e um botão Aceitar", () => {
    const onAccept = vi.fn();
    render(<AcceptGate name="Paulo Lima" accepting={false} onAccept={onAccept} />);
    expect(screen.getByRole("heading", { name: "Paulo Lima" })).toBeTruthy();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Aceitar" }));
    expect(onAccept).toHaveBeenCalledTimes(1);
  });

  it("carregando: o botão fica ocupado e não aceita de novo", () => {
    const onAccept = vi.fn();
    render(<AcceptGate name="Paulo Lima" accepting onAccept={onAccept} />);
    const button = screen.getByRole("button", { name: /Aceitando/ });
    fireEvent.click(button);
    expect(onAccept).not.toHaveBeenCalled();
  });
});
