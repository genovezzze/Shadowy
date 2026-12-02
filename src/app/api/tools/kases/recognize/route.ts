import { NextResponse } from "next/server";
import { getValidatedSession } from "@/lib/auth";
import { getClientIp, isActionRateLimited, recordActionHit } from "@/lib/rate-limit";
import { canUseKasesTool } from "@/lib/tool-access";
import {
  RECEIPT_JSON_SCHEMA,
  receiptRequestSchema,
  receiptResponseSchema,
  receiptSystemPrompt,
  receiptTarget,
} from "@/lib/receipt-recognition";

export const runtime = "nodejs";
// Reading a photo of several tapes can take a while.
export const maxDuration = 60;

type ResponsesApiResult = {
  output?: Array<{ content?: Array<{ type?: string; text?: string }> }>;
  error?: { message?: string };
};

function outputText(r: ResponsesApiResult): string | null {
  for (const item of r.output ?? []) for (const c of item.content ?? []) if (c.type === "output_text" && c.text) return c.text;
  return null;
}

/**
 * Reads cash register Z/X reports from one photo. The photo is sent to Azure
 * OpenAI in the EU with store: false and is not saved anywhere in Shadowy;
 * only the numbers go back to the tool.
 */
export async function POST(request: Request) {
  const session = await getValidatedSession();
  if (!session) return NextResponse.json({ error: "Nav atļauts." }, { status: 401 });
  if (!canUseKasesTool(session.email)) return NextResponse.json({ error: "Nav atļauts." }, { status: 403 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Neizdevās nolasīt foto." }, { status: 400 });
  }
  const parsed = receiptRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Foto ir pārāk liels vai nav attēls." }, { status: 400 });
  }

  const ip = getClientIp();
  const key = `kases-ocr:${session.userId}`;
  // Each tape is read twice, so a month of reports is ~60 requests.
  if (await isActionRateLimited(key, ip, 150, 15)) {
    return NextResponse.json({ error: "Pārāk daudz pieprasījumu. Pamēģini pēc dažām minūtēm." }, { status: 429 });
  }
  await recordActionHit(key, ip, 15);

  const target = receiptTarget();
  if (!target) {
    return NextResponse.json(
      { error: "Nolasīšana ar AI vēl nav ieslēgta (vajag Azure OpenAI ES). Izmanto bezsaistes nolasīšanu vai ievadi ar roku." },
      { status: 503 },
    );
  }

  try {
    const res = await fetch(target.url, {
      method: "POST",
      headers: { ...target.headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: target.model,
        store: false,
        max_output_tokens: 3000,
        input: [
          { role: "system", content: receiptSystemPrompt(parsed.data.registers) },
          {
            role: "user",
            content: [
              { type: "input_text", text: "Nolasi visus kases pārskatus šajā foto." },
              { type: "input_image", image_url: parsed.data.image, detail: "high" },
            ],
          },
        ],
        text: { format: { type: "json_schema", name: "kases_parskati", strict: true, schema: RECEIPT_JSON_SCHEMA } },
      }),
      signal: AbortSignal.timeout(55_000),
    });
    const ai = (await res.json()) as ResponsesApiResult;
    if (!res.ok) {
      // Status only: the request held a client's figures.
      console.error("Receipt AI request failed", { status: res.status });
      return NextResponse.json(
        { error: res.status === 429 ? "AI pakalpojums ir aizņemts. Pamēģini pēc brīža." : "Neizdevās nolasīt foto. Pamēģini vēlreiz." },
        { status: res.status === 429 ? 503 : 502 },
      );
    }
    const text = outputText(ai);
    const out = text ? receiptResponseSchema.safeParse(JSON.parse(text)) : null;
    if (!out?.success) {
      console.error("Receipt AI output failed validation");
      return NextResponse.json({ error: "Neizdevās nolasīt foto. Pamēģini vēlreiz." }, { status: 502 });
    }
    return NextResponse.json(out.data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Receipt reading failed", { name: error instanceof Error ? error.name : "UnknownError" });
    return NextResponse.json({ error: "Neizdevās nolasīt foto. Pamēģini vēlreiz." }, { status: 502 });
  }
}
