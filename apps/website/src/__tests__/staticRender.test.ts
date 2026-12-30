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

  it("leads from the condensing pitch through the live demo to the editor", async () => {
    const { html } = await renderRoute("/");
    const parts = html.match(/<section[^>]*id="parts"[^>]*>[\s\S]*?<\/section>/)?.[0];

    expect(parts).toMatch(
      /Edit any view\. Keep one score\.[\s\S]*id="score-demo"[\s\S]*Edit a full score in the editor/,
    );
  });

  it("renders the page-turn explanation as searchable HTML alongside its diagrams", async () => {
    const { html } = await renderRoute("/");

    expect(html).toMatch(/<h2 id="page-turns-heading">Automatic page turns that <em>actually<\/em> make sense\.<\/h2>/);
    expect(html).toContain("<h3>04 / Balance facing pages</h3>");
    expect(html).toMatch(
      /Pages 2–3<\/figcaption><\/figure><p class="page-turn-break"><span>Turn<\/span> <strong>13 sec<\/strong>/,
    );
    expect(html).toMatch(
      /Pages 4–5<\/figcaption><\/figure><p class="page-turn-break"><span>Turn<\/span> <strong>5 sec<\/strong>/,
    );
    expect(html).toContain('aria-label="Page-turn route graph"');
    expect(html).toContain('aria-label="Rest A. Possible next turns: rest D, rest E."');
    expect(html).toContain('aria-label="Rest C. Possible next turns: rest E, rest F."');
    expect(html).toContain("Illustrative routes.");
    expect(html.replace(/<!-- -->/g, "")).toContain("Selected layout: C → F.");
    expect(html.match(/data-tone="chosen"/g)).toHaveLength(3);

    const plannedSpreads = html.match(/<ol[^>]*aria-label="Planned facing pages"[\s\S]*?<\/ol>/)?.[0] ?? "";
    for (let page = 1; page <= 6; page++) {
      expect(plannedSpreads).toContain(`src="/page-turns/planned-${page}.svg"`);
    }
    expect(plannedSpreads).toContain("<figcaption>Page 6</figcaption></figure></li>");
  });

  it("renders the tablet comparison after the print example, with an initial score", async () => {
    const { html } = await renderRoute("/");
    const id = 'id="responsive-notation"';
    const section = html.slice(html.indexOf(id)).split("</section>")[0];

    expect(html.indexOf(id)).toBeGreaterThan(html.indexOf('id="page-turns"'));
    expect(section).toContain("Same part. Different screen.");
    expect(section?.match(/type="radio"/g)).toHaveLength(3);
    expect(section).toContain('src="/responsive-notation/ipad-pro.svg"');
    expect(section).toContain("Engraved part on IMSLP");
  });

  it("groups the unplanned pages into facing spreads and labels only the actual turns", async () => {
    const { html } = await renderRoute("/");
    const baseline = html.match(/<ol[^>]*aria-label="Unplanned facing pages"[\s\S]*?<\/ol>/)?.[0] ?? "";
    const groups = [...baseline.matchAll(/<li>([\s\S]*?)<\/li>/g)].map(([, group]) => group);

    expect(
      groups.map((group) => [...group.matchAll(/src="\/page-turns\/baseline-(\d)\.svg"/g)].map(([, page]) => page)),
    ).toEqual([["1"], ["2", "3"], ["4", "5"]]);
    expect(groups[0]).toMatch(
      /Page 1<\/figcaption><\/figure><p class="[^"]*--tight"><span>Turn<\/span> <strong>no rest<\/strong>/,
    );
    expect(groups[1]).toMatch(
      /Pages 2–3<\/figcaption><\/figure><p class="page-turn-break"><span>Turn<\/span> <strong>11 sec<\/strong>/,
    );
    expect(groups[2]).toMatch(/Pages 4–5<\/figcaption><\/figure>$/);
  });

  it("links each page-turn thumbnail to its full-size score in the static HTML", async () => {
    const { html } = await renderRoute("/");
    const links = [
      ...html.matchAll(/<a class="page-turn-score-link" href="([^"]+)" aria-label="([^"]+)"><img[^>]+src="([^"]+)"/g),
    ];

    expect(links).toHaveLength(15);
    for (const [, href, label, src] of links) {
      expect(href).toBe(src);
      expect(label).toMatch(/^Open full-size score: .+/);
    }
    expect(new Set(links.map(([, , label]) => label)).size).toBe(links.length);
  });

  it("shows saved versions under Review and the live room in its own section", async () => {
    const { html } = await renderRoute("/");
    const review = html.match(/<section[^>]*id="review"[^>]*>[\s\S]*?<\/section>/)?.[0];
    const liveShare = html.match(/<section[^>]*id="live-share"[^>]*>[\s\S]*?<\/section>/)?.[0];

    expect(review).toContain('src="/version-history-preview.png"');
    expect(review).not.toContain('src="/revision-review-detail.png"');
    expect(review).not.toContain('src="/live-share-preview.png"');
    expect(liveShare).toContain('src="/live-share-preview.png"');
    expect(liveShare).not.toContain("Live-room hosting currently requires a Chromium browser.");
    expect(liveShare).not.toContain("Cloud-backed project sync remains in development.");
  });
});
