import { describe, expect, it } from "vitest";
import {
  isTemplateAlreadyExistsError,
  matchesPostSalePackTemplate,
  POST_SALE_TEMPLATE_PACK,
  postSalePackStatus,
  postSalePackTemplate,
  postSalePackToSubmit,
  toPostSaleTemplatePayload,
  type PostSalePackStatus,
} from "./template-pack";

function syncedRow(name: string, status = "APPROVED") {
  const template = POST_SALE_TEMPLATE_PACK.find((item) => item.name === name)!;
  return {
    status,
    language: "pt_BR",
    category: "UTILITY",
    bodyText: template.body,
    variables: ["1", "2", "3"].slice(0, (template.body.match(/\{\{\d\}\}/g) ?? []).length),
    buttons: template.buttons.map((text) => ({ type: "QUICK_REPLY", text })),
  };
}

describe("lista de modelos do pós-venda", () => {
  it("tem os 9 toques, nomes únicos e regras da Meta", () => {
    expect(POST_SALE_TEMPLATE_PACK).toHaveLength(9);
    expect(new Set(POST_SALE_TEMPLATE_PACK.map((item) => item.name)).size).toBe(9);
    for (const template of POST_SALE_TEMPLATE_PACK) {
      expect(template.name).toMatch(/^[a-z0-9_]+$/);
      expect(template.category).toBe("UTILITY");
      expect(template.body.trim().startsWith("{{")).toBe(false);
      expect(template.body.trim().endsWith("}}")).toBe(false);
      expect(template.body.length).toBeLessThanOrEqual(1024);
      expect(template.body).not.toContain("—");
      expect(template.buttons.length).toBeGreaterThanOrEqual(2);
      expect(template.buttons.length).toBeLessThanOrEqual(3);
      for (const button of template.buttons) expect(button.length).toBeLessThanOrEqual(25);
    }
  });

  it("C1 tem uma variante por etapa", () => {
    expect(postSalePackTemplate("C1_contato").name).toBe("anc_pv_contato_v1");
    expect(postSalePackTemplate("C1_cotacao").name).toBe("anc_pv_cotacao_v1");
    expect(postSalePackTemplate("C1_negociacao").name).toBe("anc_pv_negociacao_v1");
    expect(postSalePackTemplate("C2").name).toBe("anc_pv_fechamento_v1");
  });

  it("monta o pedido posicional com exemplo do tamanho certo", () => {
    const payload = toPostSaleTemplatePayload(postSalePackTemplate("C1_contato"));
    expect(payload.parameter_format).toBe("POSITIONAL");
    expect(payload.components[0].example?.body_text).toEqual([["Maria", "Âncora Saúde", "Rafael"]]);
    expect(payload.components[1].buttons?.map((button) => button.text)).toEqual(["Sim, já falaram", "Ainda não", "Não preciso mais"]);
    const reminder = toPostSaleTemplatePayload(postSalePackTemplate("lembrete"));
    expect(reminder.components[0].example?.body_text).toEqual([["Maria", "Âncora Saúde"]]);
  });
});

describe("situação por número", () => {
  it("aprovado só quando o texto confere", () => {
    const template = postSalePackTemplate("C2");
    expect(postSalePackStatus(template, syncedRow(template.name))).toBe("approved");
    expect(postSalePackStatus(template, syncedRow(template.name, "PENDING"))).toBe("pending");
    expect(postSalePackStatus(template, syncedRow(template.name, "REJECTED"))).toBe("rejected");
    expect(postSalePackStatus(template, { ...syncedRow(template.name), bodyText: "Outro texto" })).toBe("different");
    expect(postSalePackStatus(template, null)).toBe("missing");
    expect(postSalePackStatus(template, syncedRow(template.name, "DELETED"))).toBe("missing");
  });

  it("botão em outra ordem não confere", () => {
    const template = postSalePackTemplate("C2");
    expect(matchesPostSalePackTemplate(template, { ...syncedRow(template.name), buttons: [...template.buttons].reverse().map((text) => ({ type: "QUICK_REPLY", text })) })).toBe(false);
  });

  it("envia só o que falta no número", () => {
    const statuses = new Map<string, PostSalePackStatus>(POST_SALE_TEMPLATE_PACK.map((item) => [item.name, "approved"]));
    statuses.set("anc_pv_cotacao_v1", "missing");
    statuses.set("anc_pv_perda_v1", "rejected");
    statuses.delete("anc_pv_lembrete_v1");
    expect(postSalePackToSubmit(statuses).map((item) => item.name)).toEqual(["anc_pv_cotacao_v1", "anc_pv_lembrete_v1"]);
  });

  it("reconhece o erro de nome repetido da Meta", () => {
    expect(isTemplateAlreadyExistsError("Message template \"anc_pv_venda_v1\" already exists in this language")).toBe(true);
    expect(isTemplateAlreadyExistsError("Invalid parameter")).toBe(false);
  });
});
