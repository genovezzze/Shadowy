import { describe, expect, it } from "vitest";
import {
  RECEIPT_JSON_SCHEMA,
  receiptRequestSchema,
  receiptResponseSchema,
  receiptSystemPrompt,
  receiptTarget,
} from "./receipt-recognition";

const azure = {
  AI_PROVIDER: "azure",
  AZURE_OPENAI_ENDPOINT: "https://shadowy-eu.openai.azure.com/",
  AZURE_OPENAI_API_KEY: "k",
  AZURE_OPENAI_PARSE_DEPLOYMENT: "parse",
};

describe("receiptTarget", () => {
  it("uses the Azure EU resource", () => {
    const t = receiptTarget(azure);
    expect(t?.url).toBe("https://shadowy-eu.openai.azure.com/openai/v1/responses");
    expect(t?.model).toBe("parse");
  });

  it("never falls back to the OpenAI API, even with an OpenAI key", () => {
    expect(receiptTarget({ OPENAI_API_KEY: "sk-x" })).toBeNull();
    expect(receiptTarget({ AI_PROVIDER: "openai", OPENAI_API_KEY: "sk-x" })).toBeNull();
  });

  it("uses a separate image deployment when one is set", () => {
    expect(receiptTarget({ ...azure, AZURE_OPENAI_VISION_DEPLOYMENT: "vision" })?.model).toBe("vision");
  });

  it("is off when Azure is only half configured", () => {
    expect(receiptTarget({ ...azure, AZURE_OPENAI_API_KEY: "" })).toBeNull();
  });
});

describe("receiptRequestSchema", () => {
  it("accepts a base64 image and register names", () => {
    const r = receiptRequestSchema.parse({ image: "data:image/jpeg;base64,QUJD", registers: ["Kase A"] });
    expect(r.registers).toEqual(["Kase A"]);
  });

  it("rejects anything that is not an image data URL", () => {
    expect(receiptRequestSchema.safeParse({ image: "https://example.com/a.jpg" }).success).toBe(false);
    expect(receiptRequestSchema.safeParse({ image: "data:text/html;base64,QUJD" }).success).toBe(false);
  });
});

describe("receiptResponseSchema", () => {
  const report = {
    register: "Kase B", date: "2026-09-23", opened: "2026-09-22", number: "100",
    gross: 121, net: 100, vat: 21, deposit: 0.5, refunds: null,
    cash: 21.5, card: 100, drawer: 121.5, cash_in: 100, cash_out: null, voided: 0, gt: 50000, unclear: [],
  };

  it("accepts the model's answer", () => {
    expect(receiptResponseSchema.parse({ reports: [report] }).reports[0].card).toBe(100);
  });

  it("keeps unreadable fields as null", () => {
    const r = receiptResponseSchema.parse({ reports: [{ ...report, gt: null, unclear: ["gt"] }] });
    expect(r.reports[0].gt).toBeNull();
  });

  it("matches the JSON schema's required fields", () => {
    const required = RECEIPT_JSON_SCHEMA.properties.reports.items.required;
    expect([...required].sort()).toEqual(Object.keys(report).sort());
  });
});

describe("receiptSystemPrompt", () => {
  it("lists the firm's registers and forbids guessing", () => {
    const p = receiptSystemPrompt(["Kase A", "Kase B"]);
    expect(p).toContain("- Kase A");
    expect(p).toContain("- Kase B");
    expect(p).toContain("Neizdomā skaitļus");
  });

  it("takes cash from the payments section, not the cash drawer", () => {
    const p = receiptSystemPrompt([]);
    expect(p).toContain("MAKSĀJUMU VEIDI");
    expect(p).toContain("NAUDA KASĒ");
    expect(p).toContain("ANULĒTS");
  });
});
