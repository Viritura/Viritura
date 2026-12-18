/**
 * Markdown → HTML rendering for the docs site.
 *
 * Source markdown lives in `docs/` and is authored by us (no user input), so
 * rendering the `marked` output via `dangerouslySetInnerHTML` is safe — there is
 * no untrusted HTML to sanitize. We post-process to inject heading ids so
 * `/docs/<slug>#<heading>` deep links resolve, and to build an on-page
 * table of contents from the `##`/`###` headings.
 */

import { marked } from "marked";
import { DOC_IMAGE_URLS } from "./docImages";

export interface TocEntry {
  id: string;
  text: string;
  level: 2 | 3;
}

export interface RenderedDoc {
  html: string;
  toc: TocEntry[];
  embeds: readonly DocEmbed[];
  scores: readonly DocScore[];
}

interface DocEmbed {
  id: string;
}

/** A rendered notation sample: an MNX file under `mnx/` plus its text alternative. */
interface DocScore {
  /** Path relative to the repository's `mnx/` directory. */
  src: string;
  /** Name of the MNX `scores[]` entry to engrave (for example a part); omitted for the first score. */
  score?: string;
  /** Plain-text description shown as the caption and used as the text alternative. */
  description: string;
}

export interface ModifierKeyLabels {
  primary: "Ctrl" | "Cmd";
  alternate: "Alt" | "Option";
}

const DEFAULT_MODIFIER_KEYS: ModifierKeyLabels = { primary: "Ctrl", alternate: "Alt" };

marked.setOptions({ gfm: true, breaks: false });

const EXCLUDED_BLOCK_RE = /<!--\s*docs-site:exclude-start\s*-->[\s\S]*?<!--\s*docs-site:exclude-end\s*-->/gi;
const INTERACTIVE_BLOCK_RE = /:::interactive\s+id="([a-zA-Z0-9._-]+)"\s*\r?\n:::/g;
const SCORE_BLOCK_RE =
  /:::score\s+src="([a-zA-Z0-9._/-]+\.mnx)"(?:[ \t]+score="([^"\r\n]+)")?[ \t]*\r?\n([\s\S]*?)\r?\n:::/g;
const AVAILABILITY_ALERT_RE =
  /<blockquote>\s*<p>\[!(?:NOTE|IMPORTANT)\]\s*<strong>Availability:\s*([^<]+)<\/strong>\s*<\/p>\s*([\s\S]*?)<\/blockquote>/g;
/** Fenced samples with a language; the client upgrades these to read-only Monaco views. */
const CODE_SAMPLE_RE = /(<pre><code class="language-([\w-]+)">[\s\S]*?<\/code><\/pre>)/g;
/** A standalone guide image (`![alt](images/name.svg)`), which marked wraps in a paragraph. */
const DOC_IMAGE_RE = /<p><img src="(images\/[\w.-]+)" alt="([^"]*)"\s*\/?><\/p>/g;

/** Slugify heading text into a stable anchor id. */
function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/&[a-z]+;/g, " ") // strip HTML entities (e.g. &amp;)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Use the platform's primary and alternate modifier names in rendered docs. */
export function getModifierKeyLabels(): ModifierKeyLabels {
  if (typeof navigator === "undefined") return DEFAULT_MODIFIER_KEYS;
  const apple = /Mac|iPhone|iPad|iPod/i.test(`${navigator.platform} ${navigator.userAgent}`);
  return apple ? { primary: "Cmd", alternate: "Option" } : DEFAULT_MODIFIER_KEYS;
}

/** Convert a doc's markdown to HTML + a heading table of contents. */
export function renderDoc(markdown: string, modifierKeys: ModifierKeyLabels = DEFAULT_MODIFIER_KEYS): RenderedDoc {
  const embeds: DocEmbed[] = [];
  const scores: DocScore[] = [];
  const publicMarkdown = markdown
    .replace(EXCLUDED_BLOCK_RE, "")
    .replace(INTERACTIVE_BLOCK_RE, (_match, id: string) => {
      embeds.push({ id });
      return `\n<div data-doc-embed="${id}" aria-label="Interactive example"></div>\n`;
    })
    .replace(SCORE_BLOCK_RE, (_match, src: string, score: string | undefined, body: string) => {
      const sample: DocScore = { src, ...(score ? { score } : {}), description: body.replace(/\s+/g, " ").trim() };
      scores.push(sample);
      return `\n${scoreFigureHtml(sample)}\n`;
    });
  const rawHtml = (marked.parse(publicMarkdown, { async: false }) as string)
    .replace(/Ctrl\/Cmd/g, modifierKeys.primary)
    .replace(/\bMod\b/g, modifierKeys.primary)
    .replace(/\bAlt\b/g, modifierKeys.alternate)
    .replace(
      AVAILABILITY_ALERT_RE,
      '<aside class="docs-availability"><div class="docs-availability-label"><span>Availability</span>$1</div><div class="docs-availability-body">$2</div></aside>',
    )
    .replace(CODE_SAMPLE_RE, '<div class="docs-code" data-doc-code="$2">$1</div>')
    .replace(DOC_IMAGE_RE, (match: string, src: string, alt: string) => {
      const url = DOC_IMAGE_URLS[src];
      return url
        ? `<figure class="docs-figure" tabindex="0"><img src="${url}" alt="${alt}" loading="lazy"></figure>`
        : match;
    });
  const toc: TocEntry[] = [];
  const usedIds = new Set<string>();

  // Inject ids on h2/h3 (the levels the docs use for sections) and collect TOC.
  const html = rawHtml.replace(/<h([23])>([\s\S]*?)<\/h\1>/g, (_match: string, levelStr: string, inner: string) => {
    const level = Number(levelStr) as 2 | 3;
    const explicitId = inner.match(/\s*\{#([\w-]+)\}\s*$/)?.[1];
    const visibleInner = explicitId ? inner.replace(/\s*\{#[\w-]+\}\s*$/, "") : inner;
    const text = visibleInner.replace(/<[^>]+>/g, "").trim();
    let id = explicitId ?? slugify(text);
    // De-dupe repeated headings so anchors stay unique.
    let n = 2;
    const base = id;
    while (usedIds.has(id)) id = `${base}-${n++}`;
    usedIds.add(id);
    toc.push({ id, text, level });
    return `<h${level} id="${id}">${visibleInner}</h${level}>`;
  });

  return { html, toc, embeds, scores };
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Static figure for a `:::score` block. The client mounts the rendered score
 * into the stage; the caption is the figure's text alternative, so it remains
 * meaningful before the score loads, without JavaScript, or if rendering fails.
 */
function scoreFigureHtml({ src, score, description }: DocScore): string {
  const scoreAttribute = score ? ` data-doc-score-name="${escapeHtml(score)}"` : "";
  return (
    `<figure class="docs-score" data-doc-score="${src}"${scoreAttribute}>` +
    `<div class="docs-score-stage"></div>` +
    `<figcaption>${escapeHtml(description)}</figcaption></figure>`
  );
}
