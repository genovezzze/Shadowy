import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";

const html = readFileSync("tools/kases-jumis/kases.src.html", "utf8");
const ocr = readFileSync("tools/kases-jumis/ocr.js", "utf8");

type Row = Record<string, unknown>;

/** Runs the tool in AI mode with two fake readings of one tape. */
async function readTwice(replies: Record<string, unknown>[]) {
  const elements = new Map();
  const element = (id: string) => {
    if (!elements.has(id)) elements.set(id, {
      style: {},
      addEventListener() {},
      querySelectorAll: () => [],
      getContext: () => ({ setTransform() {}, drawImage() {} }),
      toDataURL: () => "data:image/jpeg;base64,QUJD",
    });
    return elements.get(id);
  };
  const window = { KASES_MODE: "ai", innerHeight: 800, __kases: undefined } as {
    KASES_MODE: string;
    innerHeight: number;
    __kases?: { st: () => { rows: Row[] }; set: (rows: Row[]) => void };
  };
  const queue = replies.slice();
  const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ reports: [queue.shift()] }) }));
  const context = {
    window, fetch,
    document: { getElementById: element, querySelectorAll: () => [], createElement: () => element("canvas") },
    localStorage: { getItem: () => null, setItem() {} },
    URL: { createObjectURL: () => "blob:test" },
    Image: class {
      naturalWidth = 100;
      naturalHeight = 300;
      onload?: () => void;
      set src(_url: string) { this.onload?.(); }
    },
  };
  runInNewContext(html.split("<script>")[1].split("</script>")[0], context);
  runInNewContext(ocr, context);
  element("ocrFile").files = [{ name: "receipt.jpg" }];
  element("ocrFile").onchange();
  await element("ocrRead").onclick();
  return { tool: window.__kases!, element, fetch };
}

// A made-up report: ar PVN 121.00 = 100.00 + 21.00, deposit 0.50, 21.50 + 100.00 = 121.50.
const base = { register: "Kase A", date: "2026-10-03", opened: "2026-10-02", number: "100", gross: 121.00,
  net: 100.00, vat: 21.00, cash: 21.50, card: 100.00, deposit: 0.50, refunds: null, gt: 50121.50, unclear: [] };

it("keeps the reading that the receipt's own sums confirm when two readings differ", async () => {
  // The first reading has a VAT that is not 21% of ar PVN; the second one fits.
  const { tool, element, fetch } = await readTwice([{ ...base, net: 99.10, vat: 21.90 }, base]);
  expect(fetch).toHaveBeenCalledTimes(2);
  const [row] = tool.st().rows;
  expect(row).toMatchObject({ gross: "121.00", net: "100.00", vat: "21.00", cash: "21.50", card: "100.00" });
  expect(String(row.ocr)).toContain("divi nolasījumi atšķīrās");
  // A row read from a photo still needs «Pareizi» before the Jumis file.
  expect(element("download").disabled).toBe(true);
});

it("leaves disputed amounts blank when neither reading adds up", async () => {
  const { tool } = await readTwice([
    { ...base, net: 99.10, vat: 21.90, card: 80.00 },
    { ...base, net: 95.00, vat: 26.00, card: 90.00 },
  ]);
  const [row] = tool.st().rows;
  expect(row).toMatchObject({ net: "", vat: "", card: "" });
  expect(String(row.ocr)).toContain("ievadi pēc foto");
});

it("repairs the usual misreads: total as ar PVN, voided as refund, swapped payments", async () => {
  const misread = { ...base, gross: 121.50, net: 100.50, vat: 21.00, refunds: 3.00, voided: 3.00,
    cash: 100.00, card: 21.50, drawer: 121.50, cash_in: 100, cash_out: null };
  const { tool } = await readTwice([misread, misread]);
  const [row] = tool.st().rows;
  expect(row).toMatchObject({ gross: "121.00", net: "100.00", vat: "21.00", neg: "", cash: "21.50", card: "100.00" });
});

it("shows GT gaps without creating reports", async () => {
  const { tool, element } = await readTwice([base, base]);
  const [row] = tool.st().rows;
  tool.set([{ ...row, date: "2026-10-01", gt: "49000.00" }, row]);
  expect(element("checks").innerHTML).toContain("GT starpība");
  expect(element("checks").innerHTML).not.toContain("<button");
  expect(tool.st().rows).toHaveLength(2);
});

it("writes cash orders the way Jumis exports them", async () => {
  const { tool } = await readTwice([base, base]);
  const st = tool.st() as unknown as { s: Record<string, string>; regs: Record<string, string>[]; rows: Row[] };
  Object.assign(st.regs[0], { acc: "2611", post: "Kase: Kase A", rep: "X1" });
  st.rows[0].no = "00100";
  const xml = (tool as unknown as { buildXml: () => string }).buildXml();
  expect(xml).toContain("<DocTypeAbbreviation>Ie&#326;&#275;m.ord.</DocTypeAbbreviation>");
  expect(xml).toContain("<AccountingObjectName>Kase A</AccountingObjectName>");
  expect(xml).toContain("<AccountingObjectAccountCode>2611</AccountingObjectAccountCode>");
  expect(xml).toContain("X1:00100");
  expect(xml).not.toContain("DocDisbursementTerm");
  // Cash and card lines stay out of the document sum; revenue and VAT count.
  const lines = xml.split("<FinancialDocLine>").slice(1).map((l) => ({
    flag: /NoticeID>(\d)</.exec(l)![1], amount: /LineAmount>([^<]+)</.exec(l)![1], debet: /DebetAccountCode>([^<]*)</.exec(l)![1],
  }));
  expect(lines).toEqual([
    { flag: "1", amount: "100.00", debet: "2611" },
    { flag: "1", amount: "21.00", debet: "2611" },
    { flag: "0", amount: "21.50", debet: "2610" },
    { flag: "0", amount: "100.00", debet: "2313" },
    { flag: "1", amount: "0.50", debet: "2611" },
    { flag: "1", amount: "0.00", debet: "2611" },
    { flag: "1", amount: "0.00", debet: "2611" },
  ]);
});
