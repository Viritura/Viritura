/**
 * Images referenced by guide markdown as `images/<name>` (relative, so the
 * same files render on GitHub). Vite bundles each one and returns its hashed
 * public URL for the docs site.
 */
const modules = import.meta.glob<string>("../../../../../docs/guide/images/*.svg", {
  eager: true,
  query: "?url",
  import: "default",
});

export const DOC_IMAGE_URLS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(modules).map(([path, url]) => [`images/${path.slice(path.lastIndexOf("/") + 1)}`, url]),
);
