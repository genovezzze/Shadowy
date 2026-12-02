// Who may use the "Kases pārskati -> Jumis" tool. It is being piloted with
// one bookkeeper, so access is a list of e-mail addresses in the environment
// (KASES_TOOL_EMAILS, comma or space separated). Empty or missing: nobody.

type Env = Record<string, string | undefined>;

export function kasesToolEmails(env: Env = process.env): string[] {
  return (env.KASES_TOOL_EMAILS ?? "")
    .split(/[\s,;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function canUseKasesTool(email: string | null | undefined, env: Env = process.env): boolean {
  if (!email) return false;
  return kasesToolEmails(env).includes(email.trim().toLowerCase());
}

/**
 * The firm's own settings for the tool (company, registers, accounts, register
 * hints) as a script line for the page, from KASES_TOOL_PRESET (JSON). They are
 * a client's details, so they live in the server settings, not in the code.
 * Invalid or missing JSON gives no preset; "<" is escaped so the value can't
 * close the script tag.
 */
export function kasesToolPresetScript(env: Env = process.env): string {
  let preset: unknown = null;
  try {
    const parsed = JSON.parse(env.KASES_TOOL_PRESET ?? "null");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) preset = parsed;
  } catch {
    preset = null;
  }
  return `<script>window.KASES_PRESET = ${JSON.stringify(preset).replace(/</g, "\u003c")};</script>`;
}
