declare const process: { versions?: { node?: string } } | undefined;

/** Read an engine asset without changing the host's fetch or browser globals. */
export async function readAssetBytes(url: string): Promise<ArrayBuffer> {
  if (url.startsWith("file:") && typeof process !== "undefined" && process.versions?.node) {
    // Keep browser bundlers from resolving a Node-only module.
    const builtin = "node:fs/promises";
    const { readFile }: { readFile(path: URL): Promise<Uint8Array> } = await import(
      /* @vite-ignore */ /* webpackIgnore: true */ builtin
    );
    const bytes = await readFile(new URL(url));
    return Uint8Array.from(bytes).buffer;
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to fetch ${url}: ${response.status}`);
  return response.arrayBuffer();
}
