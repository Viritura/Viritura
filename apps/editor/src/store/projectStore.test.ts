import { beforeEach, describe, expect, it, vi } from "vitest";
import { GitProjectAdapter, openRepo } from "../git";
import { InMemoryFs } from "../git/fs/inMemoryFs";
import { bootProjectFromHandle, useProjectStore } from "./projectStore";
import { listRecentScores, rememberScore, type RecentScore } from "./recentScores";
import { useOnboardingStore } from "./onboardingStore";
import { createDocumentStore } from "./documentStore";
import { parseMnx } from "@viritura/format";
import { pullProjectScore } from "../components/modes/review/pullProjectScore";

vi.mock("../git", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../git")>()),
  openRepo: vi.fn(),
}));
vi.mock("./recentScores", () => ({ rememberScore: vi.fn(), listRecentScores: vi.fn(async () => []) }));

const JSON_SCORE = '{"mnx":{"version":1},"global":{"measures":[]},"parts":[]}';
const fileHandle = { name: "score.mnx" } as FileSystemFileHandle;
const rootHandle = {
  name: "Project",
  getFileHandle: vi.fn(async () => fileHandle),
} as FileSystemDirectoryHandle;

beforeEach(() => {
  vi.restoreAllMocks();
  vi.mocked(rememberScore).mockReset();
  vi.mocked(listRecentScores).mockReset().mockResolvedValue([]);
  useProjectStore.setState({ adapter: null, projectFolder: null, projectDiskBaseline: null, committing: false });
  useOnboardingStore.setState({ recentScores: [] });
});

function prepareAdapter() {
  const adapter = new GitProjectAdapter({ fs: new InMemoryFs(), name: "Project", scorePath: "score.mnx" });
  vi.spyOn(adapter, "readScore").mockResolvedValue(JSON_SCORE);
  vi.spyOn(adapter, "status").mockResolvedValue({
    mode: "project",
    name: "Project",
    dirty: false,
    branch: "main",
    remoteUrl: null,
    aheadCount: null,
    behindCount: null,
    commitCount: 0,
  });
  vi.spyOn(adapter, "log").mockResolvedValue([]);
  vi.mocked(openRepo).mockResolvedValue(adapter);
  return adapter;
}

const PULLED_SCORE = '{"mnx":{"version":1},"global":{"measures":[]},"parts":[{"name":"Flute","measures":[]}]}';
const PROXY_URL = "https://api.example.test/github/git";

function preparePullDocument() {
  const adapter = prepareAdapter();
  useProjectStore.setState({ adapter });
  const store = createDocumentStore();
  store.getState().loadScore(parseMnx(JSON.parse(JSON_SCORE)), "score.mnx", JSON_SCORE);
  return { adapter, store, resetHistory: vi.fn() };
}

describe("GitHub pull score reload", () => {
  it("validates and loads the pulled score, records its raw disk baseline and resets undo history", async () => {
    const { adapter, store, resetHistory } = preparePullDocument();
    // A saved document may retain its edit marker; saved contents determine whether edits are pending.
    store.setState({ dirty: true });
    vi.spyOn(adapter, "pull").mockImplementation(async (options) => {
      expect(store.getState().readOnlyReason).toContain("Pulling GitHub");
      options.beforeApply(PULLED_SCORE);
      return PULLED_SCORE;
    });

    await expect(pullProjectScore(store, resetHistory, PROXY_URL)).resolves.toBe(true);

    expect(store.getState().score?.parts[0]?.name).toBe("Flute");
    expect(store.getState().savedMnxJson).toBe(store.getState().mnxJson);
    expect(store.getState().readOnlyReason).toBeNull();
    expect(useProjectStore.getState().projectDiskBaseline).toBe(PULLED_SCORE);
    expect(resetHistory).toHaveBeenCalledWith(store.getState().mnxJson);
    expect(useProjectStore.getState().selection.to).toBe("__working_tree__");
  });

  it.each(["unsaved", "read-only", "committing"])("refuses Pull while %s before contacting GitHub", async (kind) => {
    const { adapter, store, resetHistory } = preparePullDocument();
    const pull = vi.spyOn(adapter, "pull");
    if (kind === "unsaved") store.setState({ mnxJson: PULLED_SCORE, dirty: true });
    if (kind === "read-only") store.getState().setReadOnly("Shared score is read-only");
    if (kind === "committing") useProjectStore.setState({ committing: true });

    await expect(pullProjectScore(store, resetHistory, PROXY_URL)).rejects.toThrow();

    expect(pull).not.toHaveBeenCalled();
    expect(resetHistory).not.toHaveBeenCalled();
    expect(store.getState().readOnlyReason).toBe(kind === "read-only" ? "Shared score is read-only" : null);
  });

  it.each(["document", "project"])("rejects a %s switch before checking out the remote score", async (kind) => {
    const { adapter, store, resetHistory } = preparePullDocument();
    let applied = false;
    vi.spyOn(adapter, "pull").mockImplementation(async (options) => {
      if (kind === "document") {
        store.getState().loadScore(parseMnx(JSON.parse(JSON_SCORE)), "another.mnx", JSON_SCORE);
        store.getState().setReadOnly("Another document's restriction");
      } else {
        useProjectStore.setState({ adapter: prepareAdapter() });
      }
      options.beforeApply(PULLED_SCORE);
      applied = true;
      return PULLED_SCORE;
    });

    await expect(pullProjectScore(store, resetHistory, PROXY_URL)).rejects.toThrow(/changed while pulling/);

    expect(applied).toBe(false);
    expect(resetHistory).not.toHaveBeenCalled();
    expect(useProjectStore.getState().projectDiskBaseline).toBeNull();
    expect(store.getState().score?.parts).toEqual([]);
    expect(store.getState().readOnlyReason).toBe(kind === "document" ? "Another document's restriction" : null);
  });

  it("retains a newer document opened while checkout was completing", async () => {
    const { adapter, store, resetHistory } = preparePullDocument();
    useProjectStore.setState({ projectDiskBaseline: JSON_SCORE });
    vi.spyOn(adapter, "pull").mockImplementation(async (options) => {
      options.beforeApply(PULLED_SCORE);
      store.getState().loadScore(parseMnx(JSON.parse(JSON_SCORE)), "another.mnx", JSON_SCORE);
      return PULLED_SCORE;
    });

    await expect(pullProjectScore(store, resetHistory, PROXY_URL)).rejects.toThrow("newer score in the editor");

    expect(store.getState().fileName).toBe("another.mnx");
    expect(store.getState().score?.parts).toEqual([]);
    expect(store.getState().readOnlyReason).toBeNull();
    expect(resetHistory).not.toHaveBeenCalled();
    expect(useProjectStore.getState().projectDiskBaseline).toBe(JSON_SCORE);
  });

  it("does not overwrite a newer document opened while project history refreshes", async () => {
    const { adapter, store, resetHistory } = preparePullDocument();
    vi.spyOn(adapter, "pull").mockImplementation(async (options) => {
      options.beforeApply(PULLED_SCORE);
      return PULLED_SCORE;
    });
    const status = await adapter.status();
    let finishRefresh!: (value: typeof status) => void;
    vi.mocked(adapter.status).mockReturnValue(
      new Promise((resolve) => {
        finishRefresh = resolve;
      }),
    );

    const pulling = pullProjectScore(store, resetHistory, PROXY_URL);
    await vi.waitFor(() => expect(store.getState().score?.parts[0]?.name).toBe("Flute"));
    await vi.waitFor(() => expect(adapter.status).toHaveBeenCalledTimes(2));
    store.getState().loadScore(parseMnx(JSON.parse(JSON_SCORE)), "another.mnx", JSON_SCORE);
    finishRefresh(status);
    await expect(pulling).resolves.toBe(true);

    expect(store.getState().fileName).toBe("another.mnx");
    expect(store.getState().score?.parts).toEqual([]);
    expect(resetHistory).toHaveBeenCalledOnce();
  });

  it("reports history refresh failures after the pulled score and its baseline are updated", async () => {
    const { adapter, store, resetHistory } = preparePullDocument();
    vi.spyOn(adapter, "pull").mockImplementation(async (options) => {
      options.beforeApply(PULLED_SCORE);
      return PULLED_SCORE;
    });
    vi.mocked(adapter.status).mockRejectedValue(new Error("Cannot read project history"));

    await expect(pullProjectScore(store, resetHistory, PROXY_URL)).rejects.toThrow(
      "score was updated, but project history could not be refreshed",
    );

    expect(store.getState().score?.parts[0]?.name).toBe("Flute");
    expect(useProjectStore.getState().projectDiskBaseline).toBe(PULLED_SCORE);
    expect(resetHistory).toHaveBeenCalledOnce();
  });

  it("rejects malformed upstream MNX before applying files and clears the temporary edit lock", async () => {
    const { adapter, store, resetHistory } = preparePullDocument();
    let applied = false;
    vi.spyOn(adapter, "pull").mockImplementation(async (options) => {
      options.beforeApply("{broken json");
      applied = true;
      return "{broken json";
    });

    await expect(pullProjectScore(store, resetHistory, PROXY_URL)).rejects.toThrow();

    expect(applied).toBe(false);
    expect(store.getState().readOnlyReason).toBeNull();
    expect(resetHistory).not.toHaveBeenCalled();
    expect(useProjectStore.getState().projectDiskBaseline).toBeNull();
  });

  it("keeps the document and undo history when there is nothing to pull", async () => {
    const { adapter, store, resetHistory } = preparePullDocument();
    const revision = store.getState().scoreRevision;
    vi.spyOn(adapter, "pull").mockResolvedValue(null);

    await expect(pullProjectScore(store, resetHistory, PROXY_URL)).resolves.toBe(false);

    expect(store.getState().scoreRevision).toBe(revision);
    expect(store.getState().readOnlyReason).toBeNull();
    expect(resetHistory).not.toHaveBeenCalled();
  });
});

describe("project opening bookkeeping", () => {
  it("opens without waiting for a stalled recent-handle comparison and updates recents when it finishes", async () => {
    const adapter = prepareAdapter();
    let finishRemembering!: (entry: RecentScore) => void;
    vi.mocked(rememberScore).mockReturnValue(
      new Promise((resolve) => {
        finishRemembering = resolve;
      }),
    );

    await expect(bootProjectFromHandle({ rootHandle, scorePath: "score.mnx" })).resolves.toBe(adapter);
    expect(useProjectStore.getState()).toMatchObject({
      adapter,
      projectFolder: rootHandle,
      projectDiskBaseline: JSON_SCORE,
    });
    await vi.waitFor(() => expect(rememberScore).toHaveBeenCalledOnce());
    expect(useOnboardingStore.getState().recentScores).toEqual([]);
    const entry: RecentScore = {
      id: "project",
      scoreName: "score.mnx",
      lastOpened: 1,
      fileHandle,
      vcs: { rootHandle, rootName: "Project", scoreRelPath: "score.mnx" },
    };
    const otherEntry = { ...entry, id: "other" };
    useOnboardingStore.setState({
      recentScores: [{ ...entry, lastOpened: 0 }, { ...entry, id: "previous-score" }, otherEntry],
    });
    vi.mocked(listRecentScores).mockResolvedValue([entry, otherEntry]);
    finishRemembering(entry);
    await vi.waitFor(() => expect(useOnboardingStore.getState().recentScores).toEqual([entry, otherEntry]));
  }, 1500);

  it("reports failed recent persistence without failing project opening", async () => {
    const adapter = prepareAdapter();
    const error = new Error("Recent storage failed");
    vi.mocked(rememberScore).mockRejectedValue(error);
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(bootProjectFromHandle({ rootHandle, scorePath: "score.mnx" })).resolves.toBe(adapter);
    await vi.waitFor(() => expect(warning).toHaveBeenCalledWith("Failed to record recent project score:", error));
    expect(useProjectStore.getState().adapter).toBe(adapter);
  });

  it("validates the target file before replacing the active project", async () => {
    const previous = prepareAdapter();
    useProjectStore.setState({ adapter: previous, projectFolder: rootHandle });
    const target = prepareAdapter();
    const failure = new Error("Invalid score");

    await expect(
      bootProjectFromHandle({
        rootHandle,
        scorePath: "score.mnx",
        validateScore: () => {
          throw failure;
        },
      }),
    ).rejects.toBe(failure);
    expect(useProjectStore.getState().adapter).toBe(previous);
    expect(useProjectStore.getState().adapter).not.toBe(target);
    expect(rememberScore).not.toHaveBeenCalled();
  });

  it("loads the validated score before waiting for project status", async () => {
    const adapter = prepareAdapter();
    const status = await adapter.status();
    let finishStatus!: (status: typeof status) => void;
    vi.mocked(adapter.status).mockReturnValue(
      new Promise((resolve) => {
        finishStatus = resolve;
      }),
    );
    const onActivated = vi.fn();
    const opening = bootProjectFromHandle({ rootHandle, scorePath: "score.mnx", onActivated });

    await vi.waitFor(() => expect(onActivated).toHaveBeenCalledOnce());
    expect(useProjectStore.getState()).toMatchObject({
      adapter,
      projectFolder: rootHandle,
      projectDiskBaseline: JSON_SCORE,
      activeScorePath: "score.mnx",
    });
    finishStatus(status);
    await expect(opening).resolves.toBe(adapter);
  });

  it("does not publish stale status from a previously active adapter", async () => {
    const first = prepareAdapter();
    const firstStatus = await first.status();
    let finishFirstStatus!: (status: typeof firstStatus) => void;
    vi.mocked(first.status).mockReturnValue(
      new Promise((resolve) => {
        finishFirstStatus = resolve;
      }),
    );
    const refresh = useProjectStore.getState().setAdapter(first, rootHandle);
    const second = prepareAdapter();
    vi.mocked(second.status).mockResolvedValue({ ...firstStatus, name: "Second" });
    await useProjectStore.getState().setAdapter(second, rootHandle);

    finishFirstStatus(firstStatus);
    await refresh;
    expect(useProjectStore.getState().adapter).toBe(second);
    expect(useProjectStore.getState().status?.name).toBe("Second");
  });

  it("does not overwrite a newer refresh of the same project", async () => {
    const adapter = prepareAdapter();
    const oldStatus = await adapter.status();
    let finishOldStatus!: (status: typeof oldStatus) => void;
    vi.mocked(adapter.status)
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishOldStatus = resolve;
        }),
      )
      .mockResolvedValue({ ...oldStatus, name: "Updated" });

    const oldRefresh = useProjectStore.getState().setAdapter(adapter, rootHandle);
    await useProjectStore.getState().refresh();
    finishOldStatus(oldStatus);
    await oldRefresh;
    expect(useProjectStore.getState().status?.name).toBe("Updated");
  });
});
