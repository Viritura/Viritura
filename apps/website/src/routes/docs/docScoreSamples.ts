/**
 * Notation samples for `:::score` guide blocks.
 *
 * Samples are the shared notation fixtures under `mnx/fixtures/notation/`,
 * so the published guide renders the same documents the engine, editor, and
 * corpus checks use. Each file becomes its own lazily loaded chunk, fetched
 * only when its figure scrolls into view.
 */

const SAMPLE_LOADERS = import.meta.glob<string>("../../../../../mnx/fixtures/notation/*.mnx", {
  query: "?raw",
  import: "default",
});

const MNX_ROOT = "../../../../../mnx/";

const LOADERS_BY_SRC: ReadonlyMap<string, () => Promise<string>> = new Map(
  Object.entries(SAMPLE_LOADERS).map(([path, load]) => [path.slice(MNX_ROOT.length), load]),
);

/** `src` values a guide may reference, relative to the repository's `mnx/` directory. */
export function docScoreSampleSources(): readonly string[] {
  return [...LOADERS_BY_SRC.keys()];
}

/** Load a sample's MNX source, or reject when the guide names an unknown file. */
export function loadDocScoreSample(src: string): Promise<string> {
  const load = LOADERS_BY_SRC.get(src);
  return load ? load() : Promise.reject(new Error(`Unknown score sample "${src}".`));
}
