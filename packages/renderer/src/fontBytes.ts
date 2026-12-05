export async function loadFontBytes(source: string | ArrayBuffer): Promise<Uint8Array> {
  if (source instanceof ArrayBuffer) return new Uint8Array(source);
  const response = await fetch(source);
  if (!response.ok) throw new Error(`Failed to fetch font: ${response.status} ${source}`);
  return new Uint8Array(await response.arrayBuffer());
}
