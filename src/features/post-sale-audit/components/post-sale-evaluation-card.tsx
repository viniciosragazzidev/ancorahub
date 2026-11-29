import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { PostSaleBrokerReportRow } from "../reporting";

import lite from "./post-sale-evaluation-lite.module.css";

function percent(value: number | null) {
  return value === null ? "Sem respostas" : `${value}%`;
}

export function PostSaleEvaluationCard({ report, periodDays = 30, variant }: { report: PostSaleBrokerReportRow; periodDays?: number; /** "lite": cartão do perfil Lite (Inter, valor em palavra no corpo de texto). */ variant?: "lite" }) {
  const facts = [
    { label: "Pesquisas enviadas", value: report.sent, detail: `${report.responded} respondidas` },
    { label: "Atendimento", value: percent(report.attendancePercent), detail: `${report.attended} de ${report.attendanceAnswered} respostas` },
    { label: "Nota média", value: report.averageRating === null ? "Sem notas" : `${report.averageRating}/5`, detail: "Notas recebidas" },
    { label: "Fechou", value: percent(report.closePercent), detail: `${report.closed} de ${report.closeAnswered} respostas` },
    { label: "Sem contato", value: report.noContact, detail: "Clientes que não falaram com o corretor" },
    { label: "Alertas abertos", value: report.openAlerts, detail: "Pesquisas que pedem acompanhamento" },
  ];

  if (variant === "lite") {
    return (
      <section className={lite.card} aria-labelledby="avaliacao-clientes">
        <div className={lite.head}>
          <h2 id="avaliacao-clientes">Avaliação dos clientes</h2>
          <p>Últimos {periodDays} dias. Percentuais consideram respostas válidas para cada pergunta.</p>
        </div>
        <dl className={lite.grid}>
          {facts.map((fact) => (
            <div className={lite.fact} key={fact.label}>
              <dt className={lite.label}>{fact.label}</dt>
              <dd className={lite.value} data-text={typeof fact.value === "string" && !/\d/.test(fact.value) ? "true" : undefined}>{typeof fact.value === "number" ? fact.value.toLocaleString("pt-BR") : fact.value}</dd>
              <dd className={lite.detail}>{fact.detail}</dd>
            </div>
          ))}
        </dl>
      </section>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Avaliação dos clientes</CardTitle>
        <CardDescription>Últimos {periodDays} dias. Percentuais consideram respostas válidas para cada pergunta.</CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        {facts.map((fact) => (
          <div className="min-w-0 border-b border-border/60 pb-3" key={fact.label}>
            <p className="text-xs text-muted-foreground">{fact.label}</p>
            <p className={typeof fact.value === "number" || /^[\d.,/%]+$/.test(String(fact.value)) ? "mt-1 text-xl font-medium tabular-nums" : "mt-1 text-base font-medium"}>{fact.value}</p>
            <p className="mt-1 text-xs text-muted-foreground">{fact.detail}</p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
