import { NextResponse } from "next/server";
import { getValidatedSession } from "@/lib/auth";
import { canUseKasesTool, kasesToolPresetScript } from "@/lib/tool-access";
import { KASES_TOOL_HTML } from "./tool-html.generated";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The "Kases pārskati -> Jumis" tool, served to its pilot users (KASES_TOOL_EMAILS). It is a
 * self-contained page (built from tools/kases-jumis); photos are read through
 * /api/tools/kases/recognize on the same origin, so the Azure key stays on the
 * server. Entered reports are kept in this browser only.
 */
export async function GET(request: Request) {
  const session = await getValidatedSession();
  if (!session) {
    const url = new URL("/login", request.url);
    url.searchParams.set("next", "/riki/kases");
    return NextResponse.redirect(url);
  }
  if (!canUseKasesTool(session.email)) {
    return new NextResponse("Lapa nav atrasta.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  // The firm's settings go in before the tool's own scripts run.
  const html = KASES_TOOL_HTML.replace("</head>", kasesToolPresetScript() + "</head>");
  return new NextResponse(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
    },
  });
}
