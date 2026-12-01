import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { withFileLock } from "./fileLock.ts";

const retryDelay = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));

export interface WorktreeLease {
  Project: string;
  Slug: string;
  Worktree: string;
  ExpiresAt: string;
  StoppedAt: string | null;
  NodeDependencyHash?: string;
  ApiImageTag?: string;
}

export type CleanupAction = "none" | "stop" | "remove";

export function getCleanupAction(lease: WorktreeLease, now: Date, removalGraceMilliseconds: number): CleanupAction {
  if (!lease.Project.startsWith("viritura-") || Date.parse(lease.ExpiresAt) > now.getTime()) return "none";
  if (!lease.StoppedAt) return "stop";
  return Date.parse(lease.StoppedAt) + removalGraceMilliseconds <= now.getTime() ? "remove" : "none";
}

export function readLease(path: string): WorktreeLease {
  return JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, "")) as WorktreeLease;
}

export function writeLease(path: string, lease: WorktreeLease): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporaryPath = `${path}.${randomUUID()}.tmp`;
  writeFileSync(temporaryPath, `${JSON.stringify(lease, null, 2)}\n`, { encoding: "utf8", mode: 0o600, flag: "wx" });
  try {
    for (let attempt = 0; ; attempt += 1) {
      try {
        renameSync(temporaryPath, path);
        break;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (attempt >= 99 || !["EACCES", "EBUSY", "EPERM"].includes(code ?? "")) throw error;
        // Windows can briefly deny replacing a lease while another process reads it.
        Atomics.wait(retryDelay, 0, 0, 10);
      }
    }
  } catch (error) {
    try {
      unlinkSync(temporaryPath);
    } catch (cleanupError) {
      if ((cleanupError as NodeJS.ErrnoException).code !== "ENOENT") {
        console.warn(`Could not remove temporary lease '${temporaryPath}':`, cleanupError);
      }
    }
    throw error;
  }
}

export async function withLeaseLock<T>(lockDirectory: string, project: string, action: () => Promise<T>): Promise<T> {
  return withFileLock(`${lockDirectory}/lease-${project}.lock`, 120_000, action);
}

export function removeLease(path: string): void {
  try {
    unlinkSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
