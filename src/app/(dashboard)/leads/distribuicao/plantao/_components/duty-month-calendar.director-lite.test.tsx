import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/arc/use-director-lite-page", () => ({ useDirectorLitePage: () => true }));

import { DutyMonthCalendar } from "./duty-month-calendar";

describe("calendário de plantões no Lite do diretor", () => {
  it("oferece a lista móvel com data e horário em português", () => {
    // O formulário de novo plantão só aparece em mês que ainda não acabou: o relógio fica em outubro de 2026.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-20T13:00:00Z"));
    const schedule = {
      id: "duty-1",
      name: "Plantão presencial da unidade Centro",
      startsAt: "09:00",
      endsAt: "17:00",
      status: "active",
      validFrom: new Date("2026-10-25T03:00:00.000Z"),
      validUntil: null,
    };
    const html = renderToStaticMarkup(
      <DutyMonthCalendar
        month="2026-10"
        schedules={[schedule]}
        progressById={new Map([["duty-1", { dates: [{ date: "2026-10-25", done: false }] }]])}
        publishedScheduleIds={new Set(["duty-1"])}
        gapScheduleIds={new Set()}
        repeatingScheduleIds={new Set()}
        canCreate
        onOpen={vi.fn()}
        onCreateOnDate={vi.fn()}
      />,
    );

    expect(html).toContain('aria-label="Plantões do mês"');
    expect(html).toContain("Plantão presencial da unidade Centro");
    expect(html).toContain("09:00 às 17:00 · escala publicada");
    expect(html).toContain("Calendário de plantões");
    expect(html).toContain("25 de outubro");
    expect(html).toContain("1 plantão cai no sábado ou domingo");
    expect(html).toContain("Domingo, 25 de outubro");
    vi.useRealTimers();
  });

  it("mostra os plantões do mês que já acabou direto, sem esconder as semanas", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T18:00:00Z"));
    const schedule = { id: "duty-nov", name: "PME", startsAt: "09:00", endsAt: "12:00", status: "active", validFrom: new Date("2026-11-01T03:00:00.000Z"), validUntil: null };
    const html = renderToStaticMarkup(
      <DutyMonthCalendar
        month="2026-11"
        schedules={[schedule]}
        progressById={new Map([["duty-nov", { dates: [{ date: "2026-11-03", done: true }, { date: "2026-11-24", done: true }] }]])}
        publishedScheduleIds={new Set()}
        gapScheduleIds={new Set()}
        repeatingScheduleIds={new Set()}
        canCreate
        onOpen={vi.fn()}
        onCreateOnDate={vi.fn()}
      />,
    );

    expect(html).not.toContain("semanas que já passaram");
    expect(html).toContain('aria-label="03/11: 1 plantões"');
    expect(html).toContain('aria-label="24/11: 1 plantões"');
    expect(html).not.toContain("dias que já passaram");
    expect(html).toContain("Terça, 3 de novembro");
    vi.useRealTimers();
  });
});
