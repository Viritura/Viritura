// @vitest-environment node
import { describe, expect, it } from "vitest";
import { renderRoute } from "../entry-static";

describe("static route rendering", () => {
  it("includes route content and hydration scripts in the completed HTML", async () => {
    const result = await renderRoute("/");

    expect(result.html).toContain("<h1");
    expect(result.html).toContain("<script");
    expect(result.html).toContain("$R");
    expect(result.injectedHtml).toBe("");
  });

  it("renders the page-turn explanation as searchable HTML alongside its diagrams", async () => {
    const { html } = await renderRoute("/");

    expect(html).toMatch(/<h2 id="page-turns-heading">Automatic page turns that <em>actually<\/em> make sense\.<\/h2>/);
    expect(html).toContain("<h3>04 / Balance facing pages</h3>");
    expect(html).toContain("Turn while playing");
    expect(html).toMatch(/Pages 2–3<\/p><p[^>]*>13<!-- --> seconds to turn/);
    expect(html).toMatch(/Pages 4–5<\/p><p[^>]*>5<!-- --> seconds to turn/);
    expect(html).toContain('src="/page-turns/planner.svg"');

    const plannedSpreads = html.match(/<ol class="page-turn-planned-spreads"[\s\S]*?<\/ol>/)?.[0] ?? "";
    for (let page = 1; page <= 6; page++) {
      expect(plannedSpreads).toContain(`src="/page-turns/planned-${page}.svg"`);
    }
    expect(plannedSpreads).toContain("<p>Page 6</p>");
  });
});
