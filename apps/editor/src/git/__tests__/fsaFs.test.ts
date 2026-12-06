import { describe, expect, it, vi } from "vitest";
import { FsaFs } from "../fs/fsaFs";

function directory(name: string) {
  const getDirectoryHandle = vi.fn<FileSystemDirectoryHandle["getDirectoryHandle"]>();
  const getFileHandle = vi.fn<FileSystemDirectoryHandle["getFileHandle"]>();
  const handle = { kind: "directory", name, getDirectoryHandle, getFileHandle } as FileSystemDirectoryHandle;
  return { handle, getDirectoryHandle, getFileHandle };
}

function writableFile() {
  const write = vi.fn().mockResolvedValue(undefined);
  const close = vi.fn().mockResolvedValue(undefined);
  const writable = { write, close } as FileSystemWritableFileStream;
  const createWritable = vi.fn().mockResolvedValue(writable);
  const handle = { kind: "file", name: "main", createWritable } as FileSystemFileHandle;
  return { handle, write, close };
}

describe("FsaFs", () => {
  it("opens existing Git directories without requesting directory creation", async () => {
    const root = directory("project");
    const metadata = directory(".git");
    const refs = directory("refs");
    const file = writableFile();
    root.getDirectoryHandle.mockImplementation(async (_name, options) => {
      if (options?.create) throw new DOMException("Protected directory", "SecurityError");
      return metadata.handle;
    });
    metadata.getDirectoryHandle.mockResolvedValue(refs.handle);
    refs.getFileHandle.mockResolvedValue(file.handle);

    await new FsaFs(root.handle).writeFile("/.git/refs/main", "commit");

    expect(root.getDirectoryHandle).toHaveBeenCalledExactlyOnceWith(".git");
    expect(metadata.getDirectoryHandle).toHaveBeenCalledExactlyOnceWith("refs");
    expect(refs.getFileHandle).toHaveBeenCalledExactlyOnceWith("main", { create: true });
    expect(file.write).toHaveBeenCalledOnce();
    expect(file.close).toHaveBeenCalledOnce();
  });

  it("creates missing parent directories only after a not-found response", async () => {
    const root = directory("project");
    const child = directory("new");
    const file = writableFile();
    root.getDirectoryHandle
      .mockRejectedValueOnce(new DOMException("Missing directory", "NotFoundError"))
      .mockResolvedValueOnce(child.handle);
    child.getFileHandle.mockResolvedValue(file.handle);

    await new FsaFs(root.handle).writeFile("/new/score.mnx", "{}");

    expect(root.getDirectoryHandle.mock.calls).toEqual([["new"], ["new", { create: true }]]);
    expect(file.close).toHaveBeenCalledOnce();
  });

  it("reports the protected file path and preserves the browser error", async () => {
    const root = directory("project");
    const metadata = directory(".git");
    const blocked = new DOMException("Protected Git config", "SecurityError");
    root.getDirectoryHandle.mockResolvedValue(metadata.handle);
    metadata.getFileHandle.mockRejectedValue(blocked);

    await expect(new FsaFs(root.handle).writeFile("/.git/config", "config")).rejects.toMatchObject({
      message: expect.stringContaining('"/.git/config"'),
      cause: blocked,
    });
    expect(metadata.getFileHandle).toHaveBeenCalledOnce();
  });

  it("does not disguise blocked parent-directory access as a missing file", async () => {
    const root = directory("project");
    const blocked = new DOMException("Protected Git directory", "SecurityError");
    root.getDirectoryHandle.mockRejectedValue(blocked);

    await expect(new FsaFs(root.handle).stat("/.git/config")).rejects.toMatchObject({
      message: expect.stringContaining('"/.git"'),
      cause: blocked,
    });
    expect(root.getDirectoryHandle).toHaveBeenCalledOnce();
  });

  it("does not probe a blocked file as a directory", async () => {
    const root = directory("project");
    const blocked = new DOMException("Protected file", "SecurityError");
    root.getFileHandle.mockRejectedValue(blocked);

    await expect(new FsaFs(root.handle).stat("/score.mnx")).rejects.toMatchObject({
      message: expect.stringContaining('"/score.mnx"'),
      cause: blocked,
    });
    expect(root.getDirectoryHandle).not.toHaveBeenCalled();
  });

  it("still recognizes a directory after a file-type mismatch", async () => {
    const root = directory("project");
    const child = directory("scores");
    root.getFileHandle.mockRejectedValue(new DOMException("Not a file", "TypeMismatchError"));
    root.getDirectoryHandle.mockResolvedValue(child.handle);

    expect((await new FsaFs(root.handle).stat("/scores")).isDirectory()).toBe(true);
  });
});
