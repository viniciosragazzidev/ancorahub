import { notFound } from "next/navigation";

import "@/components/arc/venancor-scope.css";

import type { UnitDutyRow } from "@/features/manager-scope/unit-duty-domain";
import { TeamDutyWeek1a1 } from "@/features/team-duty-week/team-duty-week-1a1";
import { buildTeamDutyWeek, teamDutyWeekDays, type PresenceRow } from "@/features/team-duty-week/week-domain";

/** Só em desenvolvimento: a semana de plantões da equipe com dados de exemplo (conferir com o artifact). */
export default async function TeamDutyWeekDevPage({ searchParams }: { searchParams: Promise<{ semana?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { semana } = await searchParams;
  const week = teamDutyWeekDays(semana, new Date());
  const [mon, tue, wed, thu, fri] = week.days as [string, string, string, string, string];
  const from = new Date("2026-01-01T03:00:00Z");
  const row = (id: string, broker: string, name: string, schedule: string, scheduleName: string, date: string, start: string, end: string, paused = false): UnitDutyRow => ({
    assignmentId: id, scheduleId: schedule, scheduleName, scheduleValidFrom: from, scheduleValidUntil: null, brokerId: broker, brokerName: name,
    dutyDate: date, dayOfWeek: new Date(`${date}T12:00:00Z`).getUTCDay(), startsAt: start, endsAt: end, validFrom: from, validUntil: null, pausedAt: paused ? new Date() : null,
  });
  const rows: UnitDutyRow[] = [
    row("m1", "el", "Edinaldo Luiz", "pme", "PME", mon, "08:30", "13:30"), row("m2", "rn", "Raiana Nunes", "pme", "PME", mon, "08:30", "13:30"), row("m3", "jf", "João Fonseca", "pme", "PME", mon, "08:30", "13:30"),
    row("m4", "lm", "Lilia Martins", "tarde", "Presencial tarde", mon, "13:30", "19:00"), row("m5", "va", "Vinicius Araújo", "tarde", "Presencial tarde", mon, "13:30", "19:00"),
    row("t1", "el", "Edinaldo Luiz", "pme", "PME", tue, "08:30", "13:30"), row("t2", "fe", "Fabiano Elias", "pme", "PME", tue, "08:30", "13:30"), row("t3", "rn", "Raiana Nunes", "pme", "PME", tue, "08:30", "13:30"),
    row("t4", "ce", "Carlos Eduardo", "online", "Online", tue, "08:30", "19:00"), row("t5", "jr", "Jaqueline Rocha", "online", "Online", tue, "08:30", "19:00"),
    row("w1", "el", "Edinaldo Luiz", "pme", "PME", wed, "08:30", "13:30"), row("w2", "rn", "Raiana Nunes", "pme", "PME", wed, "08:30", "13:30"), row("w3", "jf", "João Fonseca", "pme", "PME", wed, "08:30", "13:30"), row("w4", "fe", "Fabiano Elias", "pme", "PME", wed, "08:30", "13:30"),
    row("w5", "lm", "Lilia Martins", "tarde", "Presencial tarde", wed, "13:30", "19:00"), row("w6", "va", "Vinicius Araújo", "tarde", "Presencial tarde", wed, "13:30", "19:00"), row("w7", "jr", "Jaqueline Rocha", "tarde", "Presencial tarde", wed, "13:30", "19:00"),
    row("w8", "ce", "Carlos Eduardo", "online", "Online", wed, "08:30", "19:00"),
    row("h1", "el", "Edinaldo Luiz", "pme", "PME", thu, "08:30", "13:30"), row("h2", "rn", "Raiana Nunes", "pme", "PME", thu, "08:30", "13:30"), row("h3", "jf", "João Fonseca", "pme", "PME", thu, "08:30", "13:30"),
    row("h4", "lm", "Lilia Martins", "tarde", "Presencial tarde", thu, "13:30", "19:00"),
    row("f1", "fe", "Fabiano Elias", "pme", "PME", fri, "08:30", "13:30"), row("f2", "el", "Edinaldo Luiz", "pme", "PME", fri, "08:30", "13:30", true),
    row("f3", "ce", "Carlos Eduardo", "online", "Online", fri, "08:30", "19:00"), row("f4", "jr", "Jaqueline Rocha", "online", "Online", fri, "08:30", "19:00"),
  ];
  const at = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00-03:00`);
  const p = (assignmentId: string, dutyDate: string, status: string, time?: string, photo = false): PresenceRow => ({ assignmentId, dutyDate, status, confirmedAt: time ? at(dutyDate, time) : null, confirmedBy: null, brokerId: "", photo, notificationStatus: "sent" });
  const presence = [
    p("m1", mon, "confirmed", "08:21"), p("m2", mon, "confirmed", "08:27"), p("m3", mon, "absent"), p("m4", mon, "confirmed", "13:22", true), p("m5", mon, "confirmed", "13:40"),
    p("t1", tue, "confirmed", "08:15"), p("t2", tue, "confirmed", "08:30"), p("t3", tue, "confirmed", "08:19"), p("t4", tue, "confirmed", "08:44"), p("t5", tue, "confirmed", "09:02"),
    p("w1", wed, "confirmed", "08:12"), p("w2", wed, "confirmed", "08:25"), p("w3", wed, "pending"), p("w4", wed, "absent"), p("w5", wed, "confirmed", "13:18", true), p("w6", wed, "confirmed", "13:31"), p("w7", wed, "pending"), p("w8", wed, "confirmed", "08:40"),
  ];
  const data = buildTeamDutyWeek({
    week,
    brokerIds: ["el", "rn", "jf", "fe", "lm", "va", "ce", "jr"],
    rows,
    presence,
    swaps: [{ assignmentAId: "w6", assignmentBId: "x", brokerAName: "Carlos Eduardo", brokerBName: "Vinicius Araújo", dutyDateA: wed, dutyDateB: thu }],
    invites: [{ scheduleId: "tarde", name: "Ana Souza", invitedAt: at(tue, "10:00") }],
  });
  return <div style={{ minHeight: "100dvh" }}><TeamDutyWeek1a1 week={data} basePath="/dev/plantoes-equipe" /></div>;
}
