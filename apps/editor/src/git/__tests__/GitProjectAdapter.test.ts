/**
 * Adapter conformance + commit message tests using the in-memory FS.
 */

import git from "isomorphic-git";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseMnx, serializeMnx } from "@viritura/format";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { InMemoryFs } from "../fs/inMemoryFs";
import { initRepo, openRepo, GitProjectAdapter } from "../GitProjectAdapter";
import { _clearIdentityForTesting } from "../identity";
import { synthesizeCommitMessage } from "../commitMessage";

const SCORE_V1 = JSON.stringify({
  mnx: { version: 1 },
  global: { measures: [{}] },
  parts: [{ name: "Flute", measures: [{}] }],
});

const SCORE_V2 = JSON.stringify({
  mnx: { version: 1 },
  global: { measures: [{}] },
  parts: [{ name: "Flute", measures: [{ sequences: [{ content: [] }] }] }],
});

async function preparePull(remoteJson: string | null = SCORE_V2) {
  const fs = new InMemoryFs();
  const adapter = await initRepo({ fs, name: "p", scorePath: "score.mnx", initialJson: SCORE_V1 });
  const author = { name: "Composer", email: "composer@example.test" };
  await fs.writeFile("/notes.txt", "local notes");
  await git.add({ fs, dir: "/", filepath: "notes.txt" });
  const localOid = await git.commit({ fs, dir: "/", message: "Add project notes", author });
  await git.branch({ fs, dir: "/", ref: "github-version", checkout: true });
  if (remoteJson === null) {
    await fs.unlink("/score.mnx");
    await git.remove({ fs, dir: "/", filepath: "score.mnx" });
  } else {
    await fs.writeFile("/score.mnx", remoteJson);
    await git.add({ fs, dir: "/", filepath: "score.mnx" });
  }
  await fs.writeFile("/notes.txt", "GitHub notes");
  await git.add({ fs, dir: "/", filepath: "notes.txt" });
  const remoteOid = await git.commit({ fs, dir: "/", message: "GitHub version", author });
  await git.checkout({ fs, dir: "/", ref: "main" });
  await adapter.setRemoteUrl("origin", "https://github.com/viritura/quartet.git");
  await git.setConfig({ fs, dir: "/", path: "branch.main.remote", value: "origin" });
  await git.setConfig({ fs, dir: "/", path: "branch.main.merge", value: "refs/heads/published" });
  await git.writeRef({ fs, dir: "/", ref: "refs/remotes/origin/published", value: remoteOid });
  const fetch = vi.spyOn(git, "fetch").mockResolvedValue({
    defaultBranch: "published",
    fetchHead: remoteOid,
    fetchHeadDescription: "branch 'published'",
  });
  return { fs, adapter, localOid, remoteOid, fetch };
}

const PULL_OPTIONS = {
  corsProxy: "https://api.example.test/github/git",
  beforeApply: (json: string) => {
    parseMnx(JSON.parse(json));
  },
};

describe("InMemoryFs", () => {
  it("writes and reads a file", async () => {
    const fs = new InMemoryFs();
    await fs.writeFile("/hello.txt", "world");
    const text = await fs.readFile("/hello.txt", { encoding: "utf8" });
    expect(text).toBe("world");
  });

  it("creates intermediate directories with mkdir recursive", async () => {
    const fs = new InMemoryFs();
    await fs.mkdir("/a/b/c", { recursive: true });
    const stat = await fs.stat("/a/b/c");
    expect(stat.isDirectory()).toBe(true);
  });

  it("readdir returns immediate children only", async () => {
    const fs = new InMemoryFs();
    await fs.mkdir("/d", { recursive: true });
    await fs.writeFile("/d/x", "x");
    await fs.writeFile("/d/y", "y");
    await fs.mkdir("/d/sub", { recursive: true });
    await fs.writeFile("/d/sub/z", "z");
    const names = await fs.readdir("/d");
    expect(names).toEqual(["sub", "x", "y"]);
  });

  it("ENOENT for missing file", async () => {
    const fs = new InMemoryFs();
    await expect(fs.readFile("/nope")).rejects.toMatchObject({ code: "ENOENT" });
  });
});

describe("GitProjectAdapter end-to-end", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    _clearIdentityForTesting();
  });

  it("pulls the tracked upstream branch, updates all project files and keeps HEAD attached", async () => {
    const { fs, adapter, remoteOid, fetch } = await preparePull();
    const config = await fs.readFile("/.git/config", { encoding: "utf8" });

    await expect(adapter.pull(PULL_OPTIONS)).resolves.toBe(SCORE_V2);

    expect(await adapter.readScore()).toBe(SCORE_V2);
    expect(await fs.readFile("/notes.txt", { encoding: "utf8" })).toBe("GitHub notes");
    expect(await git.resolveRef({ fs, dir: "/", ref: "HEAD" })).toBe(remoteOid);
    expect(await git.currentBranch({ fs, dir: "/", fullname: false })).toBe("main");
    expect((await adapter.status()).dirty).toBe(false);
    expect(await fs.readFile("/.git/config", { encoding: "utf8" })).toBe(config);
    expect(fetch).toHaveBeenCalledWith(expect.objectContaining({ ref: "published", remoteRef: "published" }));
  });

  it.each(["score", "other tracked file", "staged file", "untracked file"])(
    "refuses a pull with local changes to a %s",
    async (kind) => {
      const { fs, adapter, localOid, fetch } = await preparePull();
      const path = kind === "other tracked file" ? "notes.txt" : kind === "untracked file" ? "extra.mnx" : "score.mnx";
      await fs.writeFile(`/${path}`, "local changes");
      if (kind === "staged file") await git.add({ fs, dir: "/", filepath: path });

      await expect(adapter.pull(PULL_OPTIONS)).rejects.toThrow("local file changes");

      expect(await fs.readFile(`/${path}`, { encoding: "utf8" })).toBe("local changes");
      expect(await git.resolveRef({ fs, dir: "/", ref: "HEAD" })).toBe(localOid);
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it("preserves divergent local and remote versions instead of merging", async () => {
    const { fs, adapter, remoteOid } = await preparePull();
    const localJson = SCORE_V1.replace("Flute", "Oboe");
    await adapter.writeScore(localJson);
    const localOid = await adapter.commit("Local instrument change");

    await expect(adapter.pull(PULL_OPTIONS)).rejects.toThrow("versions have diverged");

    expect(await adapter.readScore()).toBe(localJson);
    expect(await git.resolveRef({ fs, dir: "/", ref: "HEAD" })).toBe(localOid);
    expect(await git.resolveRef({ fs, dir: "/", ref: "refs/remotes/origin/published" })).toBe(remoteOid);
  });

  it("refuses detached HEAD without fetching or changing the score", async () => {
    const { fs, adapter, localOid, fetch } = await preparePull();
    await git.checkout({ fs, dir: "/", ref: localOid });

    await expect(adapter.pull(PULL_OPTIONS)).rejects.toThrow("requires a checked-out branch");

    expect(fetch).not.toHaveBeenCalled();
    expect(await adapter.readScore()).toBe(SCORE_V1);
    expect(await git.resolveRef({ fs, dir: "/", ref: "HEAD" })).toBe(localOid);
  });

  it.each(["equal", "ahead"])("does not reload when local history is %s", async (kind) => {
    const { fs, adapter, localOid } = await preparePull();
    await git.writeRef({ fs, dir: "/", ref: "refs/remotes/origin/published", value: localOid, force: true });
    if (kind === "ahead") {
      await adapter.writeScore(SCORE_V2);
      await adapter.commit("Local version");
    }
    const json = await adapter.readScore();
    const beforeApply = vi.fn();

    await expect(adapter.pull({ ...PULL_OPTIONS, beforeApply })).resolves.toBeNull();

    expect(await adapter.readScore()).toBe(json);
    expect(beforeApply).not.toHaveBeenCalled();
  });

  it.each([null, "{broken json"])("does not check out a missing or invalid upstream score (%s)", async (json) => {
    const { fs, adapter, localOid } = await preparePull(json);

    await expect(adapter.pull(PULL_OPTIONS)).rejects.toThrow();

    expect(await adapter.readScore()).toBe(SCORE_V1);
    expect(await fs.readFile("/notes.txt", { encoding: "utf8" })).toBe("local notes");
    expect(await git.resolveRef({ fs, dir: "/", ref: "HEAD" })).toBe(localOid);
  });

  it("rejects editor validation before changing the checkout", async () => {
    const { fs, adapter, localOid } = await preparePull();

    await expect(
      adapter.pull({
        ...PULL_OPTIONS,
        beforeApply: () => {
          throw new Error("The open score changed");
        },
      }),
    ).rejects.toThrow("open score changed");

    expect(await adapter.readScore()).toBe(SCORE_V1);
    expect(await git.resolveRef({ fs, dir: "/", ref: "HEAD" })).toBe(localOid);
    expect(await fs.readFile("/notes.txt", { encoding: "utf8" })).toBe("local notes");
  });

  it("guards save, commit and repeated Pull while fetching, then releases the guard", async () => {
    const { adapter, fetch, remoteOid } = await preparePull();
    let finishFetch!: (value: Awaited<ReturnType<typeof git.fetch>>) => void;
    fetch.mockReturnValue(
      new Promise((resolve) => {
        finishFetch = resolve;
      }),
    );
    const pulling = adapter.pull(PULL_OPTIONS);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    try {
      await expect(adapter.writeScore(SCORE_V1)).rejects.toThrow("Pull is updating");
      await expect(adapter.commit("Concurrent save")).rejects.toThrow("Pull is updating");
      await expect(adapter.pull(PULL_OPTIONS)).rejects.toThrow("Pull is updating");
    } finally {
      finishFetch({ fetchHead: remoteOid, fetchHeadDescription: "branch 'published'" });
    }
    await pulling;
    await expect(adapter.writeScore(SCORE_V1)).resolves.toBeUndefined();
  });

  it("detects local disk changes made during fetch", async () => {
    const { fs, adapter, fetch, remoteOid } = await preparePull();
    fetch.mockImplementation(async () => {
      await fs.writeFile("/notes.txt", "Changed by another app");
      return { fetchHead: remoteOid, fetchHeadDescription: "branch 'published'" };
    });

    await expect(adapter.pull(PULL_OPTIONS)).rejects.toThrow("local file changes");

    expect(await fs.readFile("/notes.txt", { encoding: "utf8" })).toBe("Changed by another app");
    expect(await adapter.readScore()).toBe(SCORE_V1);
  });

  it("reports partially applied files when the browser blocks the final branch update", async () => {
    const { fs, adapter, localOid } = await preparePull();
    const writeRef = git.writeRef;
    vi.spyOn(git, "writeRef").mockImplementation(async (options) => {
      if (options.ref === "refs/heads/main") throw new Error("Browser blocked .git/refs/heads/main");
      return writeRef(options);
    });

    await expect(adapter.pull(PULL_OPTIONS)).rejects.toThrow("Some files may have changed on disk");

    expect(await adapter.readScore()).toBe(SCORE_V2);
    expect(await git.resolveRef({ fs, dir: "/", ref: "HEAD" })).toBe(localOid);
  });

  it("preserves integrated v46 features through save, commit history and repository reopen", async () => {
    const initial = parseMnx(
      JSON.parse(
        readFileSync(
          resolve(__dirname, "../../../../../packages/format/fixtures/mnx-v46/feature-integration.mnx"),
          "utf8",
        ),
      ),
    );
    const initialJson = JSON.stringify(serializeMnx(initial));
    const fs = new InMemoryFs();
    const adapter = await initRepo({ fs, name: "v46", scorePath: "score.mnx", initialJson });
    const initialCommit = (await adapter.log())[0]!.sha;
    const edited = parseMnx(JSON.parse(initialJson));
    const event = edited.parts[0]!.measures[0]!.sequences[0]!.content[0]!;
    if (event.type !== "event" || !event.lyrics?.lines?.["1"]?.extender) {
      throw new Error("Expected the integrated lyric source");
    }
    event.lyrics.lines["1"].extender.show = false;
    edited.mnx.support = { ...edited.mnx.support, useLyricExtenders: false };
    await adapter.writeScore(JSON.stringify(serializeMnx(edited)));
    const editedCommit = await adapter.commit("Edit v46 lyric visibility and document policy");
    expect(editedCommit).not.toBeNull();
    const reopened = await openRepo({ fs, name: "v46", scorePath: "score.mnx" });
    expect(parseMnx(JSON.parse(await reopened.readScore()))).toEqual(edited);
    expect(parseMnx(JSON.parse(await reopened.readScoreAtCommit(initialCommit)))).toEqual(initial);
    expect(parseMnx(JSON.parse(await reopened.readScoreAtCommit(editedCommit!)))).toEqual(edited);
  });

  it("init creates an initial commit and lists it in the log", async () => {
    const fs = new InMemoryFs();
    const adapter = await initRepo({
      fs,
      name: "my-symphony",
      scorePath: "score.mnx",
      initialJson: SCORE_V1,
    });
    const log = await adapter.log();
    expect(log).toHaveLength(1);
    expect(log[0].subject).toBe("Initial draft");
    expect(log[0].refs).toContain("main");
    expect(log[0].author.name).toBe("local");
  });

  it("does not overwrite an existing score that changed before initialization", async () => {
    const fs = new InMemoryFs();
    await fs.writeFile("/score.mnx", SCORE_V2);

    await expect(
      initRepo({ fs, name: "p", scorePath: "score.mnx", initialJson: SCORE_V1, preserveExistingScore: true }),
    ).rejects.toThrow("score changed on disk");
    expect(await fs.readFile("/score.mnx", { encoding: "utf8" })).toBe(SCORE_V2);
    await expect(fs.stat("/.git")).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("initializes version history without rewriting the existing score", async () => {
    const fs = new InMemoryFs();
    await fs.writeFile("/score.mnx", SCORE_V1);
    const write = vi.spyOn(fs, "writeFile");

    const adapter = await initRepo({
      fs,
      name: "p",
      scorePath: "score.mnx",
      initialJson: SCORE_V1,
      preserveExistingScore: true,
    });
    expect(write.mock.calls.some(([path]) => path === "/score.mnx")).toBe(false);
    expect(await adapter.readScoreAtCommit((await adapter.log())[0]!.sha)).toBe(SCORE_V1);
  });

  it("commit returns null when nothing changed", async () => {
    const fs = new InMemoryFs();
    const adapter = await initRepo({
      fs,
      name: "p",
      scorePath: "score.mnx",
      initialJson: SCORE_V1,
    });
    const sha = await adapter.commit("noop");
    expect(sha).toBeNull();
    const log = await adapter.log();
    expect(log).toHaveLength(1);
  });

  it("commit creates a new entry when score changes", async () => {
    const fs = new InMemoryFs();
    const adapter = await initRepo({
      fs,
      name: "p",
      scorePath: "score.mnx",
      initialJson: SCORE_V1,
    });
    await adapter.writeScore(SCORE_V2);
    const sha = await adapter.commit("Edit: Flute · added sequence");
    expect(typeof sha).toBe("string");
    const log = await adapter.log();
    expect(log).toHaveLength(2);
    expect(log[0].subject).toBe("Edit: Flute · added sequence");
    expect(log[1].subject).toBe("Initial draft");
  });

  it("readScoreAtCommit returns the historical content", async () => {
    const fs = new InMemoryFs();
    const adapter = await initRepo({
      fs,
      name: "p",
      scorePath: "score.mnx",
      initialJson: SCORE_V1,
    });
    await adapter.writeScore(SCORE_V2);
    await adapter.commit("v2");
    const log = await adapter.log();
    const v1 = await adapter.readScoreAtCommit(log[1].sha);
    expect(v1).toBe(SCORE_V1);
    const v2 = await adapter.readScoreAtCommit(log[0].sha);
    expect(v2).toBe(SCORE_V2);
  });

  it("lists only commits that changed its own score when the folder holds several", async () => {
    const fs = new InMemoryFs();
    const first = await initRepo({ fs, name: "p", scorePath: "first.mnx", initialJson: SCORE_V1 });
    await fs.mkdir("/sets", { recursive: true });
    const second = await openRepo({ fs, name: "p", scorePath: "sets/second.mnx" });
    expect(await second.log()).toEqual([]);

    await second.writeScore(SCORE_V1);
    await second.commit("Add second");
    await first.writeScore(SCORE_V2);
    await first.commit("Edit first");

    expect((await first.log()).map((c) => c.subject)).toEqual(["Edit first", "Initial draft"]);
    expect((await second.log()).map((c) => c.subject)).toEqual(["Add second"]);
    expect((await second.status()).commitCount).toBe(3);
  });

  it("does not include or alter other staged files when committing a score", async () => {
    const fs = new InMemoryFs();
    const first = await initRepo({ fs, name: "p", scorePath: "first.mnx", initialJson: SCORE_V1 });
    const head = await git.resolveRef({ fs, dir: "/", ref: "HEAD" });
    await fs.writeFile("/second.mnx", SCORE_V1);
    await git.add({ fs, dir: "/", filepath: "second.mnx" });
    await first.writeScore(SCORE_V2);

    await expect(first.commit("Edit first")).rejects.toThrow("Other files are staged");
    expect(await git.resolveRef({ fs, dir: "/", ref: "HEAD" })).toBe(head);
    expect(await git.status({ fs, dir: "/", filepath: "second.mnx" })).toBe("added");
    expect(await git.status({ fs, dir: "/", filepath: "first.mnx" })).toBe("*modified");
  });

  it("can commit a score while other files are untracked", async () => {
    const fs = new InMemoryFs();
    const first = await initRepo({ fs, name: "p", scorePath: "first.mnx", initialJson: SCORE_V1 });
    await fs.writeFile("/second.mnx", SCORE_V1);
    await first.writeScore(SCORE_V2);

    const sha = await first.commit("Edit first");
    expect(sha).not.toBeNull();
    await expect(git.readBlob({ fs, dir: "/", oid: sha!, filepath: "second.mnx" })).rejects.toThrow();
    expect(await git.status({ fs, dir: "/", filepath: "second.mnx" })).toBe("*added");
  });

  it("leaves staged changes to a tracked score intact", async () => {
    const fs = new InMemoryFs();
    const first = await initRepo({ fs, name: "p", scorePath: "first.mnx", initialJson: SCORE_V1 });
    const second = await openRepo({ fs, name: "p", scorePath: "second.mnx" });
    await second.writeScore(SCORE_V1);
    await second.commit("Add second");
    const head = await git.resolveRef({ fs, dir: "/", ref: "HEAD" });
    await second.writeScore(SCORE_V2);
    await git.add({ fs, dir: "/", filepath: "second.mnx" });
    await first.writeScore(SCORE_V2);

    await expect(first.commit("Edit first")).rejects.toThrow("Other files are staged");
    expect(await git.resolveRef({ fs, dir: "/", ref: "HEAD" })).toBe(head);
    expect(await git.status({ fs, dir: "/", filepath: "second.mnx" })).toBe("modified");
  });

  it("caches repeated reads of the same historical score", async () => {
    const fs = new InMemoryFs();
    const adapter = await initRepo({
      fs,
      name: "p",
      scorePath: "score.mnx",
      initialJson: SCORE_V1,
    });
    const [commit] = await adapter.log();
    const readBlob = vi.spyOn(git, "readBlob");

    await Promise.all([adapter.readScoreAtCommit(commit!.sha), adapter.readScoreAtCommit(commit!.sha)]);
    await adapter.readScoreAtCommit(commit!.sha);

    expect(readBlob).toHaveBeenCalledOnce();
  });

  it("status reflects dirty working tree", async () => {
    const fs = new InMemoryFs();
    const adapter = await initRepo({
      fs,
      name: "p",
      scorePath: "score.mnx",
      initialJson: SCORE_V1,
    });
    let s = await adapter.status();
    expect(s.dirty).toBe(false);
    expect(s.commitCount).toBe(1);
    await adapter.writeScore(SCORE_V2);
    s = await adapter.status();
    expect(s.dirty).toBe(true);
    expect(s.branch).toBe("main");
  });

  it("sets and reports the origin remote", async () => {
    const fs = new InMemoryFs();
    const adapter = await initRepo({
      fs,
      name: "p",
      scorePath: "score.mnx",
      initialJson: SCORE_V1,
    });

    expect((await adapter.status()).remoteUrl).toBeNull();

    await adapter.setRemoteUrl("origin", "https://github.com/viritura/quartet.git");
    await adapter.setRemoteUrl("backup", "https://example.com/viritura/quartet.git");
    await git.setConfig({ fs, dir: "/", path: "branch.main.remote", value: "origin" });
    await git.setConfig({ fs, dir: "/", path: "branch.main.merge", value: "refs/heads/main" });

    let status = await adapter.status();
    expect(status.remoteUrl).toBe("https://github.com/viritura/quartet.git");
    expect(status.aheadCount).toBe(1);

    await adapter.writeScore(SCORE_V2);
    await adapter.commit("v2");

    status = await adapter.status();
    expect(status.aheadCount).toBe(2);

    await adapter.removeRemote("origin");

    status = await adapter.status();
    expect(status.remoteUrl).toBeNull();
    expect(status.aheadCount).toBeNull();
    const config = await fs.readFile("/.git/config", { encoding: "utf8" });
    expect(config).not.toContain('[remote "origin"]');
    expect(config).not.toContain("github.com/viritura/quartet");
    expect(config).not.toContain("remote = origin");
    expect(config).not.toContain("merge = refs/heads/main");
    expect(config).toContain('[remote "backup"]');
    expect(config).toContain("example.com/viritura/quartet");
  });

  it("recognizes an empty remote without configuring origin", async () => {
    const fs = new InMemoryFs();
    const adapter = await initRepo({
      fs,
      name: "p",
      scorePath: "score.mnx",
      initialJson: SCORE_V1,
    });
    vi.spyOn(git, "listServerRefs").mockResolvedValue([]);

    const compatibility = await adapter.inspectRemote({
      url: "https://github.com/viritura/quartet.git",
      defaultBranch: "main",
      corsProxy: "https://api.example.test/github/git",
    });

    expect(compatibility).toEqual({ kind: "empty", branch: "main", localAhead: 1, remoteAhead: 0 });
    expect((await adapter.status()).remoteUrl).toBeNull();
  });

  it("tracks and reuses a remote branch whose name differs from the local branch", async () => {
    const fs = new InMemoryFs();
    const adapter = await initRepo({
      fs,
      name: "p",
      scorePath: "score.mnx",
      initialJson: SCORE_V1,
    });
    await adapter.setRemoteUrl("origin", "https://github.com/viritura/quartet.git");
    const push = vi.spyOn(git, "push").mockResolvedValue({ ok: ["unpack"], errors: [] });

    await adapter.push({
      remote: "origin",
      remoteRef: "master",
      corsProxy: "https://api.example.test/github/git",
    });

    expect(push).toHaveBeenCalledWith(expect.objectContaining({ ref: "main", remoteRef: "master" }));
    expect(await git.getConfig({ fs, dir: "/", path: "branch.main.merge" })).toBe("refs/heads/master");
    expect((await adapter.status()).aheadCount).toBe(0);

    const fetch = vi.spyOn(git, "fetch").mockResolvedValue({
      defaultBranch: "master",
      fetchHead: (await adapter.log())[0]!.sha,
      fetchHeadDescription: "branch 'master'",
    });
    await adapter.fetch({ remote: "origin", corsProxy: "https://api.example.test/github/git" });

    expect(fetch).toHaveBeenCalledWith(expect.objectContaining({ ref: "master", remoteRef: "master" }));
  });

  it("pushes and fetches without rewriting unchanged, browser-protected tracking settings", async () => {
    const fs = new InMemoryFs();
    const adapter = await initRepo({
      fs,
      name: "p",
      scorePath: "score.mnx",
      initialJson: SCORE_V1,
    });
    await adapter.setRemoteUrl("origin", "https://github.com/viritura/quartet.git");
    await git.setConfig({ fs, dir: "/", path: "branch.main.remote", value: "origin" });
    await git.setConfig({ fs, dir: "/", path: "branch.main.merge", value: "refs/heads/main" });
    const writeFile = fs.writeFile.bind(fs);
    vi.spyOn(fs, "writeFile").mockImplementation(async (filepath, data) => {
      if (filepath === "/.git/config") throw new DOMException("Protected Git config", "SecurityError");
      await writeFile(filepath, data);
    });
    vi.spyOn(git, "push").mockResolvedValue({ ok: ["unpack"], errors: [] });
    vi.spyOn(git, "fetch").mockResolvedValue({
      defaultBranch: "main",
      fetchHead: (await adapter.log())[0]!.sha,
      fetchHeadDescription: "branch 'main'",
    });

    await adapter.push({ corsProxy: "https://api.example.test/github/git" });
    await adapter.fetch({ corsProxy: "https://api.example.test/github/git" });

    expect((await adapter.status()).aheadCount).toBe(0);
    expect(fs.writeFile).not.toHaveBeenCalledWith("/.git/config", expect.anything());
  });

  it("recognizes a previously connected remote that is behind local history", async () => {
    const fs = new InMemoryFs();
    const adapter = await initRepo({
      fs,
      name: "p",
      scorePath: "score.mnx",
      initialJson: SCORE_V1,
    });
    await adapter.writeScore(SCORE_V2);
    await adapter.commit("v2");
    const log = await adapter.log();
    const remoteOid = log[1]!.sha;
    await git.setConfig({ fs, dir: "/", path: "branch.main.remote", value: "origin" });
    await git.setConfig({ fs, dir: "/", path: "branch.main.merge", value: "refs/heads/main" });
    vi.spyOn(git, "listServerRefs").mockResolvedValue([{ ref: "refs/heads/main", oid: remoteOid }]);
    const fetch = vi.spyOn(git, "fetch").mockResolvedValue({
      defaultBranch: "main",
      fetchHead: remoteOid,
      fetchHeadDescription: "branch 'main'",
    });

    const compatibility = await adapter.inspectRemote({
      url: "https://github.com/viritura/quartet.git",
      defaultBranch: "main",
      corsProxy: "https://api.example.test/github/git",
    });

    expect(compatibility).toEqual({ kind: "remote-behind", branch: "main", localAhead: 1, remoteAhead: 0 });
    expect((await adapter.status()).remoteUrl).toBeNull();
    expect(fetch).toHaveBeenCalledWith(
      expect.objectContaining({ remote: expect.stringMatching(/^viritura-inspect-/) }),
    );
    const config = await fs.readFile("/.git/config", { encoding: "utf8" });
    expect(config).not.toContain('[remote "viritura-inspect-');
  });

  it("openRepo reopens a previously-initialised filesystem", async () => {
    const fs = new InMemoryFs();
    await initRepo({ fs, name: "p", scorePath: "score.mnx", initialJson: SCORE_V1 });
    const reopened = await openRepo({ fs, name: "p", scorePath: "score.mnx" });
    expect(reopened).toBeInstanceOf(GitProjectAdapter);
    const log = await reopened.log();
    expect(log).toHaveLength(1);
  });

  it("openRepo creates the initial commit for an unborn repository", async () => {
    const fs = new InMemoryFs();
    await git.init({ fs, dir: "/", defaultBranch: "main" });
    await fs.writeFile("/score.mnx", SCORE_V1);

    const opened = await openRepo({ fs, name: "p", scorePath: "score.mnx" });

    const log = await opened.log();
    expect(log).toHaveLength(1);
    expect(log[0].subject).toBe("Initial draft");
    expect(await git.resolveRef({ fs, dir: "/", ref: "HEAD" })).toBe(log[0].sha);
  });

  it("openRepo rejects a folder without a git repository", async () => {
    const fs = new InMemoryFs();
    await fs.writeFile("/score.mnx", SCORE_V1);

    await expect(openRepo({ fs, name: "p", scorePath: "score.mnx" })).rejects.toThrow("No git repository at root of p");
  });

  it("openRepo rejects a repository with a malformed HEAD", async () => {
    const fs = new InMemoryFs();
    await git.init({ fs, dir: "/", defaultBranch: "main" });
    await fs.writeFile("/.git/HEAD", "not a symbolic ref\n");
    await fs.writeFile("/score.mnx", SCORE_V1);

    await expect(openRepo({ fs, name: "p", scorePath: "score.mnx" })).rejects.toThrow("No git repository at root of p");
  });

  it("openRepo does not overwrite an existing malformed branch ref", async () => {
    const fs = new InMemoryFs();
    await git.init({ fs, dir: "/", defaultBranch: "main" });
    await fs.writeFile("/.git/refs/heads/main", "not an object id\n");
    await fs.writeFile("/score.mnx", SCORE_V1);

    await expect(openRepo({ fs, name: "p", scorePath: "score.mnx" })).rejects.toThrow("No git repository at root of p");
    expect(await fs.readFile("/.git/refs/heads/main", { encoding: "utf8" })).toBe("not an object id\n");
  });
});

describe("synthesizeCommitMessage", () => {
  it("returns 'Initial draft' when there's no previous content", () => {
    const m = synthesizeCommitMessage(null, SCORE_V1);
    expect(m.subject).toBe("Initial draft");
    expect(m.empty).toBe(false);
  });

  it("marks empty when nothing changed", () => {
    const m = synthesizeCommitMessage(SCORE_V1, SCORE_V1);
    expect(m.empty).toBe(true);
  });

  it("produces a labelled message for a single change", () => {
    const m = synthesizeCommitMessage(SCORE_V1, SCORE_V2);
    expect(m.empty).toBe(false);
    expect(m.subject).toMatch(/^(Edit|Structure|Layout):/);
    expect(m.changeCount).toBeGreaterThan(0);
  });

  it("appends [auto] suffix when opts.auto is true", () => {
    const m = synthesizeCommitMessage(SCORE_V1, SCORE_V2, { auto: true });
    expect(m.subject).toMatch(/\[auto\]$/);
  });

  it("falls back to 'Save · …' for unparseable JSON", () => {
    const m = synthesizeCommitMessage("not json", SCORE_V1);
    expect(m.subject).toMatch(/^Save · /);
  });
});
