import { describe, expect, it } from "vitest";
import { canUseKasesTool, kasesToolPresetScript } from "./tool-access";

describe("canUseKasesTool", () => {
  it("is off for everyone when nothing is configured", () => {
    expect(canUseKasesTool("pilot@example.lv", {})).toBe(false);
    expect(canUseKasesTool("pilot@example.lv", { KASES_TOOL_EMAILS: "" })).toBe(false);
  });

  it("lets in only the listed addresses, ignoring case and spaces", () => {
    const env = { KASES_TOOL_EMAILS: " Pilot@Example.lv, other@example.lv " };
    expect(canUseKasesTool("pilot@example.lv", env)).toBe(true);
    expect(canUseKasesTool("PILOT@example.lv ", env)).toBe(true);
    expect(canUseKasesTool("someone@example.lv", env)).toBe(false);
    expect(canUseKasesTool(null, env)).toBe(false);
  });
});

describe("kasesToolPresetScript", () => {
  it("passes a JSON object through and escapes tags", () => {
    const s = kasesToolPresetScript({ KASES_TOOL_PRESET: '{"s":{"partner":"</script><b>x"}}' });
    expect(s).toBe('<script>window.KASES_PRESET = {"s":{"partner":"\u003c/script>\u003cb>x"}};</script>');
  });

  it("gives no preset for missing or broken settings", () => {
    expect(kasesToolPresetScript({})).toBe("<script>window.KASES_PRESET = null;</script>");
    expect(kasesToolPresetScript({ KASES_TOOL_PRESET: "{not json" })).toBe("<script>window.KASES_PRESET = null;</script>");
    expect(kasesToolPresetScript({ KASES_TOOL_PRESET: "[1,2]" })).toBe("<script>window.KASES_PRESET = null;</script>");
  });
});
