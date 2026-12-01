import { spawnSync } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname } from "node:path";

interface LockOwner {
  readonly pid: number;
  readonly createdAt: string;
  readonly host: string;
  readonly platform: string;
  readonly wslDistribution?: string;
}

type ProcessStatus = "running" | "dead" | "unknown";

function currentLockOwner(): LockOwner {
  return {
    pid: process.pid,
    createdAt: new Date().toISOString(),
    host: hostname(),
    platform: process.platform,
    wslDistribution: process.env.WSL_DISTRO_NAME,
  };
}

function localProcessStatus(processId: number): ProcessStatus {
  try {
    process.kill(processId, 0);
    return "running";
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ESRCH") return "dead";
    if (code === "EPERM") return "running";
    throw error;
  }
}

function ownerStatus(owner: Pick<LockOwner, "pid" | "host" | "platform" | "wslDistribution">): ProcessStatus {
  if (owner.host.toLowerCase() !== hostname().toLowerCase()) return "unknown";
  const distribution = process.env.WSL_DISTRO_NAME;
  if (owner.platform === process.platform && (owner.platform !== "linux" || owner.wslDistribution === distribution)) {
    return localProcessStatus(owner.pid);
  }
  if (owner.platform === "win32" && process.platform === "linux" && distribution) {
    const command =
      `try { [void][System.Diagnostics.Process]::GetProcessById(${owner.pid}); exit 0 } ` +
      "catch [System.ArgumentException] { exit 3 } catch { exit 4 }";
    const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], {
      encoding: "utf8",
      timeout: 5_000,
      windowsHide: true,
    });
    if (result.status === 0) return "running";
    if (result.status === 3) return "dead";
    return "unknown";
  }
  if (owner.platform === "linux" && owner.wslDistribution && (process.platform === "win32" || distribution)) {
    const result = spawnSync(
      "wsl.exe",
      ["--distribution", owner.wslDistribution, "--exec", "/usr/bin/test", "-d", `/proc/${owner.pid}`],
      { encoding: "utf8", timeout: 5_000, windowsHide: true },
    );
    if (result.status === 0) return "running";
    if (result.status === 1 && !result.stderr.trim()) return "dead";
  }
  return "unknown";
}

function lockIsStale(path: string): boolean {
  let contents: string;
  try {
    contents = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
  let owner: unknown;
  try {
    owner = JSON.parse(contents);
  } catch (error) {
    if (error instanceof SyntaxError) return false;
    throw error;
  }
  if (
    typeof owner !== "object" ||
    owner === null ||
    !("pid" in owner) ||
    typeof owner.pid !== "number" ||
    !Number.isSafeInteger(owner.pid) ||
    owner.pid <= 0 ||
    !("host" in owner) ||
    typeof owner.host !== "string" ||
    !owner.host ||
    !("platform" in owner) ||
    typeof owner.platform !== "string" ||
    ("wslDistribution" in owner && typeof owner.wslDistribution !== "string")
  ) {
    return false;
  }
  return (
    ownerStatus({
      pid: owner.pid,
      host: owner.host,
      platform: owner.platform,
      wslDistribution:
        "wslDistribution" in owner && typeof owner.wslDistribution === "string" ? owner.wslDistribution : undefined,
    }) === "dead"
  );
}

function recoverStaleLock(path: string): boolean {
  const recoveryPath = `${path}.recovery`;
  let recoveryDescriptor: number;
  try {
    recoveryDescriptor = openSync(recoveryPath, "wx");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
  try {
    writeFileSync(recoveryDescriptor, JSON.stringify(currentLockOwner()));
    if (!lockIsStale(path)) return false;
    const quarantinePath = `${path}.stale-${process.pid}-${Date.now()}`;
    try {
      renameSync(path, quarantinePath);
    } catch (error) {
      if (["ENOENT", "EACCES", "EPERM"].includes((error as NodeJS.ErrnoException).code ?? "")) return false;
      throw error;
    }
    try {
      unlinkSync(quarantinePath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    return true;
  } finally {
    closeSync(recoveryDescriptor);
    unlinkSync(recoveryPath);
  }
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));
}

function releaseLock(path: string, descriptor: number): void {
  closeSync(descriptor);
  try {
    unlinkSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

export async function withFileLock<T>(path: string, timeoutMilliseconds: number, action: () => Promise<T>): Promise<T> {
  mkdirSync(dirname(path), { recursive: true });
  const deadline = Date.now() + timeoutMilliseconds;
  let descriptor: number | undefined;
  while (descriptor === undefined) {
    try {
      descriptor = openSync(path, "wx");
      try {
        writeFileSync(descriptor, JSON.stringify(currentLockOwner()));
      } catch (error) {
        closeSync(descriptor);
        descriptor = undefined;
        try {
          unlinkSync(path);
        } catch (cleanupError) {
          if ((cleanupError as NodeJS.ErrnoException).code !== "ENOENT") {
            console.warn(`Could not remove incomplete lock '${path}':`, cleanupError);
          }
        }
        throw error;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (lockIsStale(path) && recoverStaleLock(path)) continue;
      if (Date.now() >= deadline) {
        throw new Error(`Timed out waiting for lock '${path}'. Verify its owner before removing it.`, { cause: error });
      }
      await delay(250);
    }
  }

  let result: T;
  try {
    result = await action();
  } catch (error) {
    try {
      releaseLock(path, descriptor);
    } catch (cleanupError) {
      console.warn(`Could not release lock '${path}':`, cleanupError);
    }
    throw error;
  }
  releaseLock(path, descriptor);
  return result;
}
