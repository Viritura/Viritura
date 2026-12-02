import { describe, expect, it, vi } from "vitest";
import { connectAndPublishRemote } from "../connectAndPublishRemote";
import { inspectGitHubRepository, publishGitHubRepository } from "../githubProjectConnection";
import { InMemoryFs } from "../fs/inMemoryFs";
import { initRepo } from "../GitProjectAdapter";

const SCORE = JSON.stringify({
  mnx: { version: 1 },
  global: { measures: [{}] },
  parts: [{ name: "Flute", measures: [{}] }],
});

describe("GitHub project connection", () => {
  const repository = {
    id: 1,
    name: "quartet",
    fullName: "viritura/quartet",
    htmlUrl: "https://github.com/viritura/quartet",
    cloneUrl: "https://github.com/viritura/quartet.git",
    private: false,
    defaultBranch: "main",
  };
  const compatibility = { kind: "empty" as const, branch: "main", localAhead: 1, remoteAhead: 0 };

  it("inspects and publishes using the same repository and compatibility", async () => {
    const adapter = await initRepo({
      fs: new InMemoryFs(),
      name: "p",
      scorePath: "score.mnx",
      initialJson: SCORE,
    });
    const inspect = vi.spyOn(adapter, "inspectRemote").mockResolvedValue(compatibility);
    const push = vi.spyOn(adapter, "push").mockResolvedValue();

    await expect(inspectGitHubRepository(adapter, repository)).resolves.toEqual(compatibility);
    expect(inspect).toHaveBeenCalledWith(expect.objectContaining({ url: repository.cloneUrl, defaultBranch: "main" }));
    await publishGitHubRepository(adapter, "viritura", { repository, compatibility });
    expect(push).toHaveBeenCalledWith(expect.objectContaining({ remote: "origin", remoteRef: "main" }));
    expect((await adapter.status()).remoteUrl).toBe(repository.cloneUrl);
  });

  it("rejects missing projects and sign-in before publishing", async () => {
    const request = { repository, compatibility };
    await expect(inspectGitHubRepository(null, repository)).rejects.toThrow("Open a local project");
    await expect(publishGitHubRepository(null, undefined, request)).rejects.toThrow("Open a local project");

    const adapter = await initRepo({
      fs: new InMemoryFs(),
      name: "p",
      scorePath: "score.mnx",
      initialJson: SCORE,
    });
    await expect(publishGitHubRepository(adapter, undefined, request)).rejects.toThrow("Sign in with GitHub");
    expect((await adapter.status()).remoteUrl).toBeNull();
    vi.spyOn(adapter, "isVersioned").mockReturnValue(false);
    await expect(inspectGitHubRepository(adapter, repository)).rejects.toThrow("Open a local project");
  });
});

describe("connectAndPublishRemote", () => {
  it("publishes an empty remote after configuring it", async () => {
    const adapter = await initRepo({
      fs: new InMemoryFs(),
      name: "p",
      scorePath: "score.mnx",
      initialJson: SCORE,
    });
    const push = vi.spyOn(adapter, "push").mockResolvedValue();

    await connectAndPublishRemote(adapter, {
      remote: "origin",
      url: "https://github.com/viritura/quartet.git",
      compatibility: { kind: "empty", branch: "main", localAhead: 1, remoteAhead: 0 },
      corsProxy: "https://api.example.test/github/git",
    });

    expect(push).toHaveBeenCalledOnce();
    expect(push).toHaveBeenCalledWith(expect.objectContaining({ remoteRef: "main" }));
    expect((await adapter.status()).remoteUrl).toBe("https://github.com/viritura/quartet.git");
  });

  it("runs the same publication operation when histories already match", async () => {
    const adapter = await initRepo({
      fs: new InMemoryFs(),
      name: "p",
      scorePath: "score.mnx",
      initialJson: SCORE,
    });
    const push = vi.spyOn(adapter, "push").mockResolvedValue();

    await connectAndPublishRemote(adapter, {
      remote: "origin",
      url: "https://github.com/viritura/quartet.git",
      compatibility: { kind: "up-to-date", branch: "main", localAhead: 0, remoteAhead: 0 },
      corsProxy: "https://api.example.test/github/git",
    });

    expect(push).toHaveBeenCalledOnce();
  });

  it("removes the remote when publication fails", async () => {
    const adapter = await initRepo({
      fs: new InMemoryFs(),
      name: "p",
      scorePath: "score.mnx",
      initialJson: SCORE,
    });
    vi.spyOn(adapter, "push").mockRejectedValue(new Error("Push rejected"));

    await expect(
      connectAndPublishRemote(adapter, {
        remote: "origin",
        url: "https://github.com/viritura/quartet.git",
        compatibility: { kind: "empty", branch: "main", localAhead: 1, remoteAhead: 0 },
        corsProxy: "https://api.example.test/github/git",
      }),
    ).rejects.toThrow("Push rejected");
    expect((await adapter.status()).remoteUrl).toBeNull();
  });
});
