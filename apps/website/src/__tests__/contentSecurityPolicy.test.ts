import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { scopeContentSecurityPolicy } from "../../scripts/scope-content-security-policy";
import { DOC_PAGES } from "../routes/docs/docsManifest";
import { renderDoc } from "../routes/docs/renderDoc";

const policy =
  "<meta http-equiv=\"content-security-policy\" content=\"default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'sha256-example='; style-src-elem 'self' 'unsafe-inline'; style-src-attr 'unsafe-inline';\">";

describe("generated website CSP", () => {
  it("removes WASM and runtime style allowances from ordinary pages", () => {
    const result = scopeContentSecurityPolicy(policy, "about/index.html");
    expect(result).not.toContain("'wasm-unsafe-eval'");
    expect(result).toContain("style-src-elem 'self'");
    expect(result).toContain("style-src-attr 'unsafe-inline'");
    expect(result).toContain("'sha256-example='");
  });

  it("allows WASM for the homepage demos without allowing JavaScript eval or inline style elements", () => {
    const result = scopeContentSecurityPolicy(policy, "index.html");
    expect(result).toContain("script-src 'self' 'wasm-unsafe-eval' 'sha256-example='");
    expect(result).not.toContain("'unsafe-eval'");
    expect(result).not.toContain("style-src-elem 'self' 'unsafe-inline'");
  });

  it("retains WASM and Monaco runtime styles on the converter", () => {
    const result = scopeContentSecurityPolicy(policy, "mnx/converter/index.html");
    expect(result).toContain("'wasm-unsafe-eval'");
    expect(result).toContain("style-src-elem 'self' 'unsafe-inline'");
  });

  it("allows the engine and runtime styles on pages that host a score sample or snippet", () => {
    for (const marker of [
      '<figure class="docs-score" data-doc-score="fixtures/notation/tablature.mnx">',
      '<div data-doc-embed="editor.percussion-palette" aria-label="Interactive example"></div>',
    ]) {
      const result = scopeContentSecurityPolicy(`${policy}${marker}`, "docs/any-guide/index.html");
      expect(result).toContain("'wasm-unsafe-eval'");
      expect(result).toContain("style-src-elem 'self' 'unsafe-inline'");
    }
  });

  it("strips both allowances from guides without engine content", () => {
    const result = scopeContentSecurityPolicy(`${policy}<p>data-doc-score is prose here</p>`, "docs/index.html");
    expect(result).not.toContain("'wasm-unsafe-eval'");
    expect(result).not.toContain("style-src-elem 'self' 'unsafe-inline'");
  });

  it("allows the page's own inline styles by hash when 'unsafe-inline' is removed", () => {
    const css = "astro-island,astro-slot,astro-static-slot{display:contents}";
    const hash = createHash("sha256").update(css).digest("base64");
    const result = scopeContentSecurityPolicy(`${policy}<body><style>${css}</style></body>`, "docs/index.html");
    expect(result).toContain(`style-src-elem 'self' 'sha256-${hash}'`);
    expect(result).not.toContain("style-src-elem 'self' 'unsafe-inline'");
  });

  it("keeps the engine allowed on every guide that renders a score sample or snippet", () => {
    const hosts = DOC_PAGES.filter((page) => {
      const { scores, embeds } = renderDoc(page.raw);
      return scores.length > 0 || embeds.length > 0;
    });
    expect(hosts.length).toBeGreaterThan(0);
    for (const page of hosts) {
      const result = scopeContentSecurityPolicy(`${policy}${renderDoc(page.raw).html}`, `docs/${page.slug}/index.html`);
      expect(result, page.slug).toContain("'wasm-unsafe-eval'");
      expect(result, page.slug).toContain("style-src-elem 'self' 'unsafe-inline'");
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
