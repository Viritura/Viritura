import { existsSync, mkdirSync, statfsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanupManagedResources } from "./cleanup.ts";
import type { CommandRunner } from "./commandRunner.ts";
import {
  deriveSlug,
  getCoordinationRoot,
  getHostUserEnvironment,
  getProfiles,
  getStateRoot,
  needsWasm,
  useWslNativeWatch,
  type WorktreeCommand,
} from "./config.ts";
import { getApiRestoreInputs, getContentTag, getNodeDependencyInputs } from "./contentHash.ts";
import { DockerClient } from "./docker.ts";
import { withFileLock } from "./fileLock.ts";
import { readLease, removeLease, withLeaseLock, writeLease, type WorktreeLease } from "./leases.ts";
import { retireWorktree } from "./retirement.ts";

const leaseDurationMilliseconds = 8 * 60 * 60 * 1_000;
const wasmImage = "viritura-wasm-dev:rust-1.93.1-wasm-pack-0.14.0";
export const dependencyVolumeSuffixes = [
  "root",
  "package-audio",
  "package-core",
  "package-crdt",
  "app-editor",
  "package-format",
  "package-instrument-profiles",
  "package-midi",
  "package-monaco-react",
  "package-musescore-clipboard",
  "package-musicxml",
  "package-musx-import",
  "package-notation-controls",
  "package-percussion-workbench",
  "package-piano-roll",
  "package-playback",
  "package-renderer",
  "package-score-engine",
  "package-score-viewer",
  "package-score-viewer-react",
  "package-sound-profiles",
  "package-stb-vorbis-shim",
  "package-ui",
  "package-video-sync",
  "example-score-viewer",
  "app-desktop",
  "app-server-ui",
  "app-vscode-viewer",
  "app-website",
] as const;

export const wasmDownloadCacheNames = ["cargo-registry", "cargo-git", "wasm-pack-cache"] as const;

interface StackContext {
  readonly repositoryRoot: string;
  readonly primaryRepositoryRoot: string;
  readonly proxyCompose: string;
  readonly worktreeCompose: string;
  readonly stateRoot: string;
  readonly lockDirectory: string;
  readonly leaseFile: string;
  readonly apiEnvFile: string;
  readonly slug: string;
  readonly project: string;
  readonly dependencyHash: string;
  readonly apiImageTag: string;
  readonly nodeImage: string;
  readonly dependencyVolumes: readonly string[];
  readonly wasmTargetVolume: string;
  readonly cacheIdentity: string;
  readonly env: NodeJS.ProcessEnv;
}

async function gitOutput(runner: CommandRunner, args: readonly string[], cwd: string): Promise<string> {
  return (await runner.run("git", args, { capture: true, cwd })).stdout.trim();
}

async function createContext(runner: CommandRunner, productionEditor: boolean): Promise<StackContext> {
  const cwd = process.cwd();
  const repositoryRoot = await gitOutput(runner, ["rev-parse", "--show-toplevel"], cwd);
  const gitCommonDirectory = await gitOutput(
    runner,
    ["rev-parse", "--path-format=absolute", "--git-common-dir"],
    repositoryRoot,
  );
  const primaryRepositoryRoot = dirname(gitCommonDirectory);
  const branch = await gitOutput(runner, ["rev-parse", "--abbrev-ref", "HEAD"], repositoryRoot);
  const slug = deriveSlug(repositoryRoot, branch);
  const project = `viritura-${slug}`;
  const apiStateRoot = getStateRoot(process.platform, process.env, homedir());
  const stateRoot = getCoordinationRoot(process.platform, process.env, apiStateRoot);
  const dependencyHash = getContentTag(repositoryRoot, getNodeDependencyInputs(repositoryRoot));
  const apiRestoreHash = getContentTag(repositoryRoot, getApiRestoreInputs(repositoryRoot));
  const apiEnvFile = join(apiStateRoot, "api.env");
  const filesystemType =
    process.platform === "linux" && process.env.WSL_DISTRO_NAME ? statfsSync(repositoryRoot).type : undefined;
  const hostUser = getHostUserEnvironment(process.platform, process.getuid?.(), process.getgid?.());
  mkdirSync(apiStateRoot, { recursive: true, mode: 0o700 });
  mkdirSync(stateRoot, { recursive: true, mode: 0o700 });
  const env = {
    ...process.env,
    VIRITURA_SLUG: slug,
    VIRITURA_API_ENV_FILE: apiEnvFile,
    VIRITURA_DEPENDENCY_HASH: dependencyHash,
    VIRITURA_NODE_IMAGE_TAG: dependencyHash,
    VIRITURA_API_IMAGE_TAG: apiRestoreHash,
    VIRITURA_EDITOR_SCRIPT: productionEditor ? "preview:prod" : "dev",
    VIRITURA_CONTAINER_NATIVE_WATCH: String(useWslNativeWatch(process.platform, process.env, filesystemType)),
    ...hostUser,
  };
  const scriptDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  return {
    repositoryRoot,
    primaryRepositoryRoot,
    proxyCompose: join(scriptDirectory, "proxy", "docker-compose.yml"),
    worktreeCompose: join(scriptDirectory, "worktree", "docker-compose.yml"),
    stateRoot,
    lockDirectory: join(stateRoot, "locks"),
    leaseFile: join(stateRoot, "leases", `${project}.json`),
    apiEnvFile,
    slug,
    project,
    dependencyHash,
    apiImageTag: apiRestoreHash,
    nodeImage: `viritura-dev-worktree:${dependencyHash}`,
    dependencyVolumes: dependencyVolumeSuffixes.map((suffix) => `viritura-dev-node-${dependencyHash}-${suffix}`),
    wasmTargetVolume: `${project}-wasm-target-${hostUser.VIRITURA_CACHE_IDENTITY}`,
    cacheIdentity: hostUser.VIRITURA_CACHE_IDENTITY,
    env,
  };
}

async function ensureExternalVolume(
  docker: DockerClient,
  name: string,
  label: string,
  options: { project?: string; cache?: string; contentHash?: string } = {},
): Promise<void> {
  if (await docker.succeeds(["volume", "inspect", name])) return;
  console.log(`Creating isolated volume '${name}'...`);
  const labels = ["--label", `com.viritura.dev=${label}`];
  if (options.project)
    labels.push("--label", `com.viritura.dev.project=${options.project}`, "--label", "com.viritura.dev.managed=true");
  if (options.cache) labels.push("--label", `com.viritura.dev.cache=${options.cache}`);
  if (options.contentHash) labels.push("--label", `com.viritura.dev.hash=${options.contentHash}`);
  await docker.run(["volume", "create", ...labels, name], { capture: true });
}

async function removeExternalVolume(docker: DockerClient, name: string): Promise<void> {
  if (await docker.succeeds(["volume", "inspect", name])) await docker.run(["volume", "rm", name], { capture: true });
}

async function ensureProxy(docker: DockerClient, context: StackContext): Promise<void> {
  await docker.compose(["-f", context.proxyCompose, "up", "-d"]);
}

async function ensureSharedBuildCaches(docker: DockerClient, context: StackContext): Promise<void> {
  for (const name of wasmDownloadCacheNames) {
    await ensureExternalVolume(docker, `viritura-dev-${name}-${context.cacheIdentity}`, "shared-build-cache");
  }
  await ensureExternalVolume(docker, "viritura-dev-nuget-packages", "shared-build-cache");
}

async function initializeNodeDependencies(docker: DockerClient, context: StackContext): Promise<void> {
  await withFileLock(join(context.lockDirectory, `dependencies-${context.dependencyHash}.lock`), 600_000, async () => {
    if (!(await docker.succeeds(["image", "inspect", context.nodeImage]))) {
      console.log(`Building worktree Node image '${context.nodeImage}'...`);
      await docker.compose(["-f", context.worktreeCompose, "--profile", "images", "build", "node-image"]);
    }
    for (const volume of context.dependencyVolumes) {
      await ensureExternalVolume(docker, volume, `node-dependencies-${context.dependencyHash}`, {
        cache: "node-dependencies",
        contentHash: context.dependencyHash,
      });
    }
    await docker.compose(["-f", context.worktreeCompose, "--profile", "images", "run", "--rm", "dependency-seed"]);
  });
}

async function invokeWasmBuild(docker: DockerClient, context: StackContext): Promise<void> {
  if (!(await docker.succeeds(["image", "inspect", wasmImage]))) {
    console.log(`Building shared WASM tool image '${wasmImage}'...`);
    await docker.compose(["-f", context.worktreeCompose, "--profile", "build", "build", "wasm-build"]);
  }
  await docker.compose(["-f", context.worktreeCompose, "--profile", "build", "run", "--rm", "wasm-build"]);
}

function activeLease(context: StackContext): WorktreeLease {
  return {
    Project: context.project,
    Slug: context.slug,
    Worktree: context.repositoryRoot,
    ExpiresAt: new Date(Date.now() + leaseDurationMilliseconds).toISOString(),
    StoppedAt: null,
    NodeDependencyHash: context.dependencyHash,
    ApiImageTag: context.apiImageTag,
  };
}

async function renewLease(context: StackContext): Promise<void> {
  await withLeaseLock(context.lockDirectory, context.project, async () => {
    const lease = activeLease(context);
    writeLease(context.leaseFile, lease);
    console.log(`Lease renewed through ${new Date(lease.ExpiresAt).toLocaleString()}.`);
  });
}

async function keepLeaseAlive(context: StackContext, runner: CommandRunner): Promise<void> {
  if (
    process.platform === "linux" &&
    process.env.WSL_DISTRO_NAME &&
    process.env.VIRITURA_DEV_COORDINATION_ROOT === undefined
  ) {
    const docker = new DockerClient(runner, context.repositoryRoot, context.env);
    await docker.requireEngine();
    await docker.requireWslCoordination(process.platform, process.env);
  }
  await renewLease(context);
}

async function markLeaseStopped(context: StackContext): Promise<void> {
  await withLeaseLock(context.lockDirectory, context.project, async () => {
    const now = new Date().toISOString();
    const lease = existsSync(context.leaseFile)
      ? readLease(context.leaseFile)
      : { ...activeLease(context), ExpiresAt: now };
    writeLease(context.leaseFile, { ...lease, ExpiresAt: now, StoppedAt: now });
  });
}

async function composeWithLease(
  docker: DockerClient,
  context: StackContext,
  args: readonly string[],
  prepare?: () => Promise<void>,
): Promise<void> {
  await withLeaseLock(context.lockDirectory, context.project, async () => {
    const lease = activeLease(context);
    writeLease(context.leaseFile, lease);
    console.log(`Lease renewed through ${new Date(lease.ExpiresAt).toLocaleString()}.`);
    try {
      await prepare?.();
      await docker.compose(args);
    } catch (error) {
      const now = new Date().toISOString();
      writeLease(context.leaseFile, { ...lease, ExpiresAt: now, StoppedAt: now });
      throw error;
    }
  });
}

function profileArgs(targets: readonly string[]): string[] {
  return getProfiles(targets).flatMap((profile) => ["--profile", profile]);
}

function showUrls(context: StackContext): void {
  console.log(`\nWorktree slug: ${context.slug}`);
  console.log(`  Editor       http://editor.${context.slug}.viritura.localhost`);
  console.log("  API          http://api.viritura.localhost  (shared from primary checkout)");
  console.log(`  Website      http://web.${context.slug}.viritura.localhost`);
  console.log(`  UI stories   http://ui.${context.slug}.viritura.localhost`);
  console.log(`  MNX stories  http://mnx.${context.slug}.viritura.localhost`);
  console.log(`  App stories  http://storybook.${context.slug}.viritura.localhost`);
  console.log("  Traefik      http://traefik.localhost  (dashboard http://127.0.0.1:8080)");
  console.log("\n  Container API URL: http://viritura-dev-api:8080");
  console.log(`  Shared API source: ${context.primaryRepositoryRoot}`);
  console.log(`  API secrets file:  ${context.apiEnvFile}\n`);
}

function targetsIncludeBackend(targets: readonly string[]): boolean {
  return getProfiles(targets).some((profile) => profile === "backend" || profile === "full");
}

function requirePrimaryCheckoutForBackend(context: StackContext, targets: readonly string[]): void {
  if (!targetsIncludeBackend(targets)) return;
  if (resolve(context.repositoryRoot) === resolve(context.primaryRepositoryRoot)) return;
  throw new Error(
    `The shared development API must run from the primary checkout at '${context.primaryRepositoryRoot}'. ` +
      "Run 'pnpm dev:stack up backend' there; normal worktrees should use 'pnpm dev:stack up'.",
  );
}

async function prepareStack(docker: DockerClient, context: StackContext, targets: readonly string[]): Promise<void> {
  await ensureProxy(docker, context);
  await ensureExternalVolume(docker, "viritura-dev-api-data", "shared-api-data");
  await ensureSharedBuildCaches(docker, context);
  await initializeNodeDependencies(docker, context);
  if (needsWasm(targets)) {
    await ensureExternalVolume(docker, context.wasmTargetVolume, "worktree-wasm-target", { project: context.project });
    await invokeWasmBuild(docker, context);
  }
}

function useProductionEditor(command: WorktreeCommand, targets: readonly string[]): boolean {
  const productionEditor = targets.some((target) => target.toLowerCase() === "editor-production");
  if (command === "watch" && productionEditor) {
    throw new Error("Production preview cannot use the development WASM watcher. Use 'up editor-production'.");
  }
  return productionEditor;
}

export async function runStackCommand(
  command: WorktreeCommand,
  targets: readonly string[],
  runner: CommandRunner,
): Promise<void> {
  const context = await createContext(runner, useProductionEditor(command, targets));
  if (["up", "watch", "restart", "rebuild"].includes(command)) {
    requirePrimaryCheckoutForBackend(context, targets);
  }
  if (command === "slug") {
    console.log(context.slug);
    return;
  }
  if (command === "url") {
    showUrls(context);
    return;
  }
  if (command === "keepalive") {
    await keepLeaseAlive(context, runner);
    return;
  }

  const docker = new DockerClient(runner, context.repositoryRoot, context.env);
  await docker.requireEngine();
  if (["up", "watch", "restart", "rebuild", "wasm", "cleanup", "stop", "down", "prune", "retire"].includes(command)) {
    await docker.requireWslCoordination(process.platform, process.env);
  }
  const composeBase = ["-f", context.worktreeCompose];
  if (["up", "watch", "restart", "rebuild", "wasm"].includes(command)) {
    await renewLease(context);
    await cleanupManagedResources(docker, context.stateRoot, new Date(), context.project);
  }

  switch (command) {
    case "cleanup":
      await cleanupManagedResources(docker, context.stateRoot, new Date(), context.project);
      break;
    case "proxy":
      await ensureProxy(docker, context);
      console.log("Traefik proxy is up: http://traefik.localhost (dashboard http://127.0.0.1:8080)");
      break;
    case "proxy-down":
      await docker.compose(["-f", context.proxyCompose, "down"]);
      break;
    case "up":
      console.log(`Starting '${context.project}'...`);
      await composeWithLease(docker, context, [...composeBase, ...profileArgs(targets), "up", "-d"], () =>
        prepareStack(docker, context, targets),
      );
      showUrls(context);
      break;
    case "watch":
      console.log(`Starting '${context.project}' with UI, Rust/WASM, and API hot reload...`);
      await composeWithLease(
        docker,
        context,
        [...composeBase, ...profileArgs(targets), "--profile", "watch", "up", "-d"],
        async () => {
          await prepareStack(docker, context, targets);
          if (!needsWasm(targets)) {
            await ensureExternalVolume(docker, context.wasmTargetVolume, "worktree-wasm-target", {
              project: context.project,
            });
            await invokeWasmBuild(docker, context);
          }
        },
      );
      showUrls(context);
      break;
    case "restart":
      await composeWithLease(docker, context, [...composeBase, ...profileArgs(targets), "restart"]);
      break;
    case "rebuild":
      console.log(`Rebuilding '${context.project}' from scratch (shared package caches are preserved)...`);
      await composeWithLease(
        docker,
        context,
        [...composeBase, ...profileArgs(targets), "up", "-d", "--build"],
        async () => {
          await ensureProxy(docker, context);
          await ensureExternalVolume(docker, "viritura-dev-api-data", "shared-api-data");
          await ensureSharedBuildCaches(docker, context);
          await docker.compose([...composeBase, "--profile", "*", "down", "-v"]);
          await docker.compose([...composeBase, "--profile", "images", "build", "node-image"]);
          await initializeNodeDependencies(docker, context);
          if (needsWasm(targets)) {
            await ensureExternalVolume(docker, context.wasmTargetVolume, "worktree-wasm-target", {
              project: context.project,
            });
            await invokeWasmBuild(docker, context);
          }
        },
      );
      showUrls(context);
      break;
    case "stop":
      await docker.compose([...composeBase, "--profile", "*", "stop"]);
      await markLeaseStopped(context);
      break;
    case "down":
      console.log(`Removing '${context.project}' containers and networks (worktree compiler output is preserved)...`);
      await docker.compose([...composeBase, "--profile", "*", "down", "--remove-orphans"]);
      await markLeaseStopped(context);
      break;
    case "prune":
      console.log(
        `Removing '${context.project}' containers, networks, and compiler output (shared dependencies and API data are preserved)...`,
      );
      await docker.compose([...composeBase, "--profile", "*", "down", "-v"]);
      await removeExternalVolume(docker, context.wasmTargetVolume);
      await withLeaseLock(context.lockDirectory, context.project, async () => removeLease(context.leaseFile));
      break;
    case "status":
      await docker.compose([...composeBase, "--profile", "*", "ps"]);
      showUrls(context);
      break;
    case "logs":
      await docker.compose([...composeBase, "--profile", "*", "logs", "-f", "--tail=200", ...targets.slice(0, 1)]);
      break;
    case "wasm":
      await withLeaseLock(context.lockDirectory, context.project, async () => {
        writeLease(context.leaseFile, activeLease(context));
        await ensureSharedBuildCaches(docker, context);
        await ensureExternalVolume(docker, context.wasmTargetVolume, "worktree-wasm-target", {
          project: context.project,
        });
        await invokeWasmBuild(docker, context);
      });
      break;
    case "retire":
      if (targets.length !== 1 || !targets[0]) throw new Error("Usage: pnpm dev:stack retire <linked-worktree-path>");
      await retireWorktree(runner, docker, context.primaryRepositoryRoot, context.stateRoot, targets[0]);
      break;
  }
  if (["up", "watch", "restart", "rebuild", "wasm", "stop", "down", "prune", "retire"].includes(command)) {
    await cleanupManagedResources(docker, context.stateRoot, new Date(), context.project);
  }
}
