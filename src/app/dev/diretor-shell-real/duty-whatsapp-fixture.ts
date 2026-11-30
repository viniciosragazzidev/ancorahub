import type { WhatsAppDoPlantao } from "@/features/whatsapp-equipe/plantao-hoje";

/** Exemplo do card "WhatsApp do plantão de hoje" nas prévias (nomes fictícios). */
export function dutyWhatsAppFixture(options: { scheduleOnly?: boolean } = {}): WhatsAppDoPlantao {
  const plantao = (nome: string) => [options.scheduleOnly ? "Adesão Online" : nome];
  return {
    data: "2026-11-30",
    total: options.scheduleOnly ? 6 : 12,
    plantoes: options.scheduleOnly ? 1 : 3,
    conectados: [
      { corretorId: "br-0", nome: "Vitória Augusto", plantoes: plantao("Plantão manhã"), situacao: "conectado", desde: null },
      { corretorId: "br-1", nome: "Raiana Nunes", plantoes: plantao("Plantão tarde"), situacao: "conectado", desde: null },
      ...(options.scheduleOnly ? [] : [
        { corretorId: "br-5", nome: "Ana Souza", plantoes: ["Plantão manhã"], situacao: "conectado" as const, desde: null },
        { corretorId: "br-6", nome: "Renan Lopes", plantoes: ["Plantão tarde"], situacao: "conectado" as const, desde: null },
        { corretorId: "br-7", nome: "Paula Teixeira", plantoes: ["Plantão presencial"], situacao: "conectado" as const, desde: null },
        { corretorId: "br-8", nome: "Igor Fernandes", plantoes: ["Plantão manhã"], situacao: "conectado" as const, desde: null },
        { corretorId: "br-9", nome: "Lara Campos", plantoes: ["Plantão tarde"], situacao: "conectado" as const, desde: null },
        { corretorId: "br-10", nome: "Tiago Ramos", plantoes: ["Plantão presencial"], situacao: "conectado" as const, desde: null },
      ]),
    ],
    semWhatsApp: options.scheduleOnly
      ? [
        { corretorId: "br-2", nome: "Marcelo Antunes Ribeiro", plantoes: ["Adesão Online"], situacao: "caiu", desde: null },
        { corretorId: "br-3", nome: "Carla Dias", plantoes: ["Adesão Online"], situacao: "qr", desde: null },
        { corretorId: "br-4", nome: "Davi Moura", plantoes: ["Adesão Online"], situacao: "nunca", desde: null },
        { corretorId: "br-11", nome: "Bruno Lima", plantoes: ["Adesão Online"], situacao: "caiu", desde: null },
      ]
      : [
        { corretorId: "br-2", nome: "Marcelo Antunes Ribeiro", plantoes: ["Plantão manhã"], situacao: "caiu", desde: null },
        { corretorId: "br-11", nome: "Bruno Lima", plantoes: ["Plantão tarde"], situacao: "caiu", desde: null },
        { corretorId: "br-3", nome: "Carla Dias", plantoes: ["Plantão manhã", "Plantão tarde"], situacao: "qr", desde: null },
        { corretorId: "br-4", nome: "Davi Moura", plantoes: ["Plantão presencial"], situacao: "nunca", desde: null },
      ],
  };
}
