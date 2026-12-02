"use client";

import { ProductionWorkspace } from "@/features/erp/components/production-workspace";
import type { ProductionData } from "@/features/erp/production";
import { ErpSkinProvider } from "@/features/erp/ui/skin-context";
import page from "@/components/lite/page/lite-page.module.css";

const NAMES = ["Marco Aurélio de Carvalho", "Edinaldo Luiz da Silva", "Viviani Silva de Oliveira", "Cristiane Marques Rodrigues", "Amanda Ribeiro Brandão", "Janaina Gomes Correa Rufino", "Barbara Martins do Nascimento", "Rafael Souza Lima", "Tatiane Pinto", "Lucas Ferreira", "Paula Antunes", "Diego Moraes", "Fernanda Castro", "Igor Mendes", "Juliana Prado", "Renato Alves", "Sabrina Costa", "Thiago Rocha"];
const VALUES = [3493176, 1419820, 1337333, 1228261, 1087847, 1035020, 1027925, 812000, 640000, 512340, 455000, 390000, 230000, 180000, 120000, 98000, 0, 0];

type Ready = Extract<ProductionData, { ready: true }>;

const data: Ready = {
  ready: true,
  competence: "2026-11",
  competences: ["2026-11"],
  entries: NAMES.slice(0, 16).map((name, index) => ({
    id: `e${index}`, code: String(890 + index * 7), fileName: name.toUpperCase(), supervisorCode: index % 3 === 1 ? "12" : index % 3 === 2 ? "15" : null, supervisorName: index % 3 === 1 ? "Ana Supervisora" : index % 3 === 2 ? "Carlos Supervisor" : null,
    brokerId: index === 6 ? null : `b${index}`, brokerName: index === 6 ? null : name, systemSupervisorId: index % 3 === 0 && index !== 6 ? "s9" : null, systemSupervisorName: index % 3 === 0 && index !== 6 ? "Marta Supervisora" : null,
    monthlyCents: VALUES[index]!, taxesCents: 0, contracts: 1 + (index % 9), lives: 2 + index * 3,
  })),
  lastImport: { fileName: "producao-novembro.csv", createdAt: "2026-12-02T14:00:00.000Z", createdByName: "Vinicios", rowCount: 16 },
  canImport: true,
  people: NAMES.map((name, index) => ({ id: `b${index}`, name, active: true })),
  linkableByCode: 1,
  dutyError: null,
  duty: NAMES.map((name, index) => ({ brokerId: `b${index}`, brokerName: name, worked: index % 5 === 4 ? 0 : 2 + ((index * 3) % 9), scheduled: 3 + ((index * 3) % 9), absent: index % 4 === 0 ? 1 : 0, leadsReceived: 3 + (index % 7) })).filter((_, index) => index !== 0 && index !== 2),
};

export function ProductionPreview() {
  return <ErpSkinProvider skin="lite">
    <div className="arc-venancor" data-skin="diretor" style={{ background: "var(--background)", minHeight: "100vh" }}>
      <main className={page.stack} style={{ maxWidth: 1200, margin: "0 auto", padding: 32 }}>
        <h1 style={{ fontSize: 28, fontWeight: 500, margin: 0 }}>Produção</h1>
        <ProductionWorkspace data={data} />
      </main>
    </div>
  </ErpSkinProvider>;
}
