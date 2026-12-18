import { describe, expect, it } from "vitest";
import { scopeContentSecurityPolicy } from "../../scripts/scope-content-security-policy";

const policy =
  "<meta http-equiv=\"content-security-policy\" content=\"default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'sha256-example='; style-src-elem 'self' 'unsafe-inline'; style-src-attr 'unsafe-inline';\">";

describe("generated website CSP", () => {
  it("removes WASM and runtime style allowances from ordinary pages", () => {
    const result = scopeContentSecurityPolicy(policy, "index.html");
    expect(result).not.toContain("'wasm-unsafe-eval'");
    expect(result).toContain("style-src-elem 'self'");
    expect(result).toContain("style-src-attr 'unsafe-inline'");
    expect(result).toContain("'sha256-example='");
  });

  it("retains WASM and Monaco runtime styles on the converter", () => {
    const result = scopeContentSecurityPolicy(policy, "mnx/mxl-converter/index.html");
    expect(result).toContain("'wasm-unsafe-eval'");
    expect(result).toContain("style-src-elem 'self' 'unsafe-inline'");
  });

  it("allows the percussion workbench runtime without relaxing other musician guides", () => {
    const workbench = scopeContentSecurityPolicy(policy, "docs/percussion-maps/index.html");
    const otherGuide = scopeContentSecurityPolicy(policy, "docs/index.html");
    expect(workbench).toContain("'wasm-unsafe-eval'");
    expect(workbench).toContain("style-src-elem 'self' 'unsafe-inline'");
    expect(otherGuide).not.toContain("'wasm-unsafe-eval'");
    expect(otherGuide).not.toContain("style-src-elem 'self' 'unsafe-inline'");
  });

  it("allows runtime styles for guides with editor controls without enabling WASM", () => {
    for (const route of ["docs/chord-symbols/index.html", "docs/notation-and-editing/index.html"]) {
      const result = scopeContentSecurityPolicy(policy, route);
      expect(result).not.toContain("'wasm-unsafe-eval'");
      expect(result).toContain("style-src-elem 'self' 'unsafe-inline'");
    }
  });

  it("retains only WASM on the MNX hub", () => {
    const result = scopeContentSecurityPolicy(policy, "mnx/index.html");
    expect(result).toContain("'wasm-unsafe-eval'");
    expect(result).toContain("style-src-elem 'self'");
  });

  it("retains WASM and Monaco runtime styles on the playground", () => {
    const result = scopeContentSecurityPolicy(policy, "mnx/playground/index.html");
    expect(result).toContain("'wasm-unsafe-eval'");
    expect(result).toContain("style-src-elem 'self' 'unsafe-inline'");
  });

  it("retains only Monaco runtime styles on developer docs", () => {
    for (const route of ["developers/index.html", "developers/score-engine/index.html"]) {
      const result = scopeContentSecurityPolicy(policy, route);
      expect(result).not.toContain("'wasm-unsafe-eval'");
      expect(result).toContain("style-src-elem 'self' 'unsafe-inline'");
    }
    expect(scopeContentSecurityPolicy(policy, "docs/index.html")).not.toContain(
      "style-src-elem 'self' 'unsafe-inline'",
    );
  });
});
