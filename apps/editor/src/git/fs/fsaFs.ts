/**
 * File System Access API adapter for isomorphic-git.
 *
 * Backed by a user-provided FileSystemDirectoryHandle (the project root).
 * Chromium-only. Files are written to a real folder the user picked, so
 * .git/ and the .mnx file are visible in their OS file manager.
 */

import {
  ENOENT,
  EISDIR,
  ENOTDIR,
  type IsoGitFs,
  type IsoGitStat,
  makeStat,
  normalizePath,
  toBytes,
  decode,
} from "./types";

function filesystemAccessError(error: unknown, filepath: string): unknown {
  if (error instanceof DOMException && error.name === "SecurityError") {
    return new Error(
      `Your browser blocked filesystem access to "${filepath}". ` +
        "This folder or Git path is protected by the browser's security policy. Use native Git for protected Git operations.",
      { cause: error },
    );
  }
  return error;
}

export class FsaFs implements IsoGitFs {
  constructor(private readonly root: FileSystemDirectoryHandle) {}

  private parts(filepath: string): string[] {
    return normalizePath(filepath).split("/").filter(Boolean);
  }

  private async openDir(
    parent: FileSystemDirectoryHandle,
    name: string,
    filepath: string,
    create = false,
  ): Promise<FileSystemDirectoryHandle> {
    try {
      return await parent.getDirectoryHandle(name);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "NotFoundError")) {
        throw filesystemAccessError(error, filepath);
      }
      if (!create) throw ENOENT(filepath);
    }
    try {
      return await parent.getDirectoryHandle(name, { create: true });
    } catch (error) {
      if (error instanceof DOMException && error.name === "NotFoundError") throw ENOENT(filepath);
      throw filesystemAccessError(error, filepath);
    }
  }

  private async resolveDir(segs: string[], opts: { create?: boolean } = {}): Promise<FileSystemDirectoryHandle> {
    let dir = this.root;
    for (const [index, seg] of segs.entries()) {
      dir = await this.openDir(dir, seg, "/" + segs.slice(0, index + 1).join("/"), opts.create);
    }
    return dir;
  }

  async readFile(filepath: string, opts?: { encoding?: "utf8" }) {
    const segs = this.parts(filepath);
    if (segs.length === 0) throw EISDIR(filepath);
    const last = segs[segs.length - 1]!;
    const dir = await this.resolveDir(segs.slice(0, -1));
    let handle: FileSystemFileHandle;
    try {
      handle = await dir.getFileHandle(last);
    } catch (err) {
      if (err instanceof DOMException && err.name === "NotFoundError") throw ENOENT(filepath);
      if (err instanceof DOMException && err.name === "TypeMismatchError") throw EISDIR(filepath);
      throw err;
    }
    const file = await handle.getFile();
    const buf = new Uint8Array(await file.arrayBuffer());
    return decode(buf, opts?.encoding);
  }

  async writeFile(filepath: string, data: Uint8Array | string): Promise<void> {
    const segs = this.parts(filepath);
    if (segs.length === 0) throw EISDIR(filepath);
    const last = segs[segs.length - 1]!;
    const dir = await this.resolveDir(segs.slice(0, -1), { create: true });
    try {
      const handle = await dir.getFileHandle(last, { create: true });
      const writable = await handle.createWritable();
      await writable.write(toBytes(data));
      await writable.close();
    } catch (error) {
      throw filesystemAccessError(error, normalizePath(filepath));
    }
  }

  async unlink(filepath: string): Promise<void> {
    const segs = this.parts(filepath);
    if (segs.length === 0) throw EISDIR(filepath);
    const last = segs[segs.length - 1]!;
    const dir = await this.resolveDir(segs.slice(0, -1));
    try {
      await dir.removeEntry(last);
    } catch (err) {
      if (err instanceof DOMException && err.name === "NotFoundError") throw ENOENT(filepath);
      throw err;
    }
  }

  async readdir(filepath: string): Promise<string[]> {
    const segs = this.parts(filepath);
    const dir = await this.resolveDir(segs);
    const out: string[] = [];
    for await (const name of dir.keys()) out.push(name);
    out.sort();
    return out;
  }

  async mkdir(filepath: string, opts?: { recursive?: boolean }): Promise<void> {
    const segs = this.parts(filepath);
    if (segs.length === 0) return;
    if (opts?.recursive) {
      await this.resolveDir(segs, { create: true });
      return;
    }
    const parent = await this.resolveDir(segs.slice(0, -1));
    await this.openDir(parent, segs[segs.length - 1]!, normalizePath(filepath), true);
  }

  async rmdir(filepath: string): Promise<void> {
    const segs = this.parts(filepath);
    if (segs.length === 0) throw new Error("cannot rmdir root");
    const parent = await this.resolveDir(segs.slice(0, -1));
    await parent.removeEntry(segs[segs.length - 1]!, { recursive: false });
  }

  async stat(filepath: string): Promise<IsoGitStat> {
    const segs = this.parts(filepath);
    if (segs.length === 0) return makeStat({ type: "dir" });
    const last = segs[segs.length - 1]!;
    const parent = await this.resolveDir(segs.slice(0, -1));
    try {
      const fh = await parent.getFileHandle(last);
      const f = await fh.getFile();
      return makeStat({ type: "file", size: f.size, mtimeMs: f.lastModified });
    } catch (error) {
      if (error instanceof DOMException && error.name === "NotFoundError") throw ENOENT(filepath);
      if (!(error instanceof DOMException && error.name === "TypeMismatchError")) {
        throw filesystemAccessError(error, normalizePath(filepath));
      }
    }
    try {
      await parent.getDirectoryHandle(last);
      return makeStat({ type: "dir" });
    } catch (err) {
      if (err instanceof DOMException && err.name === "NotFoundError") throw ENOENT(filepath);
      if (err instanceof DOMException && err.name === "TypeMismatchError") throw ENOTDIR(filepath);
      throw filesystemAccessError(err, normalizePath(filepath));
    }
  }

  async lstat(filepath: string): Promise<IsoGitStat> {
    return this.stat(filepath);
  }

  async readlink(filepath: string): Promise<string> {
    throw ENOENT(filepath);
  }

  async symlink(): Promise<void> {
    throw new Error("symlink is not supported");
  }
}
