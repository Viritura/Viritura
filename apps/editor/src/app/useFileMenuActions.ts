import { useCallback } from "react";
import { toast } from "sonner";
import { validateMnxJson } from "../commands/fileCommands";
import type { OpenFileResult } from "../commands/fileCommands";
import { importMusicFile, openMnxFile } from "../commands/fileCommands";
import {
  ensureScorePermission,
  forgetScore,
  listRecentScores,
  rememberScore,
  RecentScorePermissionTimeoutError,
  type RecentScore,
} from "../store/recentScores";
import {
  setRecentScores,
  setStartCenterOpen,
  setSuppressStartCenter,
  setSuppressTrackBanner,
  setTrackBannerFile,
} from "../store/onboardingStore";
import { useProjectStore } from "../store/projectStore";
import type { DocumentStore } from "../store/documentStore";
import type { ScoreSample } from "../scoreSamples";
import { isFolderProjectSupported } from "./projectFolder";
import type { InitialScoreSettings } from "../score/ScoreBuilder";
import { formatImportWarning } from "./importDiagnostics";
import type { FolderOpenActions } from "./useFolderOpen";
import { runScoreOpening, useStartCenterPicker, waitForScoreLoadingPaint } from "./scoreOpening";

export interface FileMenuDeps {
  store: DocumentStore;
  loadDefaultScore: () => void;
  loadSampleScore: (sample: ScoreSample) => Promise<boolean>;
  handleOpenProject: FolderOpenActions["handleOpenProject"];
  openFolderHandle: FolderOpenActions["openFolderHandle"];
  setOpenedFile: (f: OpenFileResult | null) => void;
  setFileError: (s: string | null) => void;
  suppressTrackBanner: boolean;
  /** Create a named project folder, initialize its score and history, then open Setup mode. */
  onChooseProjectLocation: () => Promise<FileSystemDirectoryHandle | null>;
  onNewScore: (
    projectName?: string,
    parentHandle?: FileSystemDirectoryHandle,
    initialScore?: InitialScoreSettings,
  ) => Promise<boolean>;
}

export interface FileMenuActions {
  handleOpenFile: () => Promise<void>;
  handleOpenFileResult: (result: OpenFileResult) => Promise<boolean>;
  /** Import a MusicXML/MXL/MUSX file, converting it to MNX and loading it. */
  handleImportFile: () => Promise<void>;
  handleDismissTrackBanner: (permanent: boolean) => void;
  handleSelectRecent: (entry: RecentScore) => Promise<void>;
  handleForgetRecent: (id: string) => Promise<void>;
  handleSuppressStartCenterChange: (value: boolean) => void;
  handleSelectSample: (sample: ScoreSample) => Promise<void>;
  handleStartCenterClose: () => void;
  handleStartCenterChooseProjectLocation: () => Promise<FileSystemDirectoryHandle | null>;
  handleStartCenterNewScore: (
    projectName: string,
    parentHandle: FileSystemDirectoryHandle,
    initialScore: InitialScoreSettings,
  ) => Promise<boolean>;
  handleStartCenterOpenFile: () => Promise<void>;
  handleStartCenterOpenProject: () => Promise<void>;
  handleStartCenterImport: () => Promise<void>;
}

async function handleForgetRecent(id: string): Promise<void> {
  try {
    await forgetScore(id);
    setRecentScores((prev) => prev.filter((e) => e.id !== id));
  } catch (err) {
    console.error("Failed to forget recent:", err);
  }
}

function reportRecentOpenError(
  err: unknown,
  entry: RecentScore,
  openProject: () => Promise<boolean>,
  openFile: () => Promise<boolean>,
): void {
  console.error("Failed to reopen recent:", err);
  if (err instanceof RecentScorePermissionTimeoutError) {
    toast.error(err.message, {
      duration: Infinity,
      action: {
        label: entry.vcs ? "Choose folder again" : "Choose file again",
        onClick: () => void (entry.vcs ? openProject() : openFile()),
      },
    });
    return;
  }
  toast.error("Failed to open recent");
}

export function useFileMenuActions(deps: FileMenuDeps): FileMenuActions {
  const runPicker = useStartCenterPicker();
  const {
    store,
    loadDefaultScore,
    loadSampleScore,
    handleOpenProject,
    openFolderHandle,
    setOpenedFile,
    setFileError,
    suppressTrackBanner,
    onChooseProjectLocation,
    onNewScore,
  } = deps;

  const handleOpenFileResult = useCallback(
    (result: OpenFileResult) =>
      runScoreOpening(`Opening ${result.filename}`, async () => {
        await waitForScoreLoadingPaint();
        const validationError = validateMnxJson(result.mnxJson);
        if (validationError) {
          setFileError(`${result.filename}: ${validationError}`);
          toast.error(`Invalid MNX: ${validationError}`);
          return false;
        }
        await useProjectStore.getState().setAdapter(null);
        setFileError(null);
        setOpenedFile(result);
        setStartCenterOpen(false);
        if (result.fileHandle) {
          rememberScore({ scoreName: result.filename, fileHandle: result.fileHandle })
            .then(listRecentScores)
            .then(setRecentScores)
            .catch((err) => console.warn("Failed to remember recent score:", err));
        }
        const folderPickerAvailable = isFolderProjectSupported();
        setTrackBannerFile(!suppressTrackBanner && folderPickerAvailable && result.fileHandle ? result.filename : null);
        toast.success(`Opened ${result.filename}`);
        return true;
      }),
    [suppressTrackBanner, setFileError, setOpenedFile],
  );

  const handleOpenFile = useCallback(async () => {
    setFileError(null);
    try {
      const result = await openMnxFile();
      return result ? await handleOpenFileResult(result) : false;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to open file";
      setFileError(msg);
      toast.error(msg);
      return false;
    }
  }, [handleOpenFileResult, setFileError]);

  const handleImportFile = useCallback(async () => {
    setFileError(null);
    try {
      const result = await importMusicFile();
      if (!result) return false;
      return await runScoreOpening(`Opening ${result.filename}`, async () => {
        await waitForScoreLoadingPaint();
        setOpenedFile(result);
        void useProjectStore.getState().setAdapter(null);
        const warning = formatImportWarning(result);
        if (warning) {
          toast.warning(warning.message, { description: warning.description });
        } else {
          toast.success(`Imported ${result.filename}`);
        }
        return true;
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to import file";
      setFileError(msg);
      toast.error(`Import failed: ${msg}`);
      return false;
    }
  }, [setFileError, setOpenedFile]);

  const handleDismissTrackBanner = useCallback((permanent: boolean) => {
    setTrackBannerFile(null);
    if (permanent) setSuppressTrackBanner(true);
  }, []);

  const handleSelectRecent = useCallback(
    async (entry: RecentScore) => {
      await runScoreOpening(
        `Opening ${entry.scoreName}`,
        async () => {
          try {
            const granted = await ensureScorePermission(entry, "readwrite");
            if (!granted) {
              toast.error("Permission denied");
              return false;
            }
            await waitForScoreLoadingPaint();
            if (entry.vcs) {
              return await openFolderHandle(entry.vcs.rootHandle, {
                scorePath: entry.vcs.scoreRelPath,
                unversioned: entry.vcs.versioned === false,
              });
            } else {
              const file = await entry.fileHandle.getFile();
              const text = await file.text();
              const validationError = validateMnxJson(text);
              if (validationError) {
                toast.error(`Invalid MNX: ${validationError}`);
                return false;
              }
              setOpenedFile({ mnxJson: text, filename: file.name, fileHandle: entry.fileHandle });
              void useProjectStore.getState().setAdapter(null);
              if (!suppressTrackBanner) {
                setTrackBannerFile(file.name);
              }
              setStartCenterOpen(false);
              toast.success(`Opened ${file.name}`);
              try {
                setRecentScores(await listRecentScores());
              } catch {
                /* ignore */
              }
            }
            return true;
          } catch (err) {
            reportRecentOpenError(err, entry, handleOpenProject, handleOpenFile);
            return false;
          }
        },
        !entry.vcs,
      );
    },
    [suppressTrackBanner, setOpenedFile, handleOpenProject, openFolderHandle, handleOpenFile],
  );

  const handleSuppressStartCenterChange = useCallback((value: boolean) => {
    setSuppressStartCenter(value);
  }, []);

  const handleSelectSample = useCallback(
    async (sample: ScoreSample) => {
      await runScoreOpening(`Opening ${sample.title}`, async () => {
        await waitForScoreLoadingPaint();
        if (!(await loadSampleScore(sample))) return false;
        setOpenedFile(null);
        void useProjectStore.getState().setAdapter(null);
        setStartCenterOpen(false);
        return true;
      });
    },
    [loadSampleScore, setOpenedFile],
  );

  const handleStartCenterClose = useCallback(() => {
    setStartCenterOpen(false);
    if (!store.getState().score) {
      loadDefaultScore();
    }
  }, [loadDefaultScore, store]);

  const handleStartCenterNewScore = useCallback(
    async (projectName: string, parentHandle: FileSystemDirectoryHandle, initialScore: InitialScoreSettings) => {
      const created = await onNewScore(projectName, parentHandle, initialScore);
      if (created) setStartCenterOpen(false);
      return created;
    },
    [onNewScore],
  );

  const handleStartCenterChooseProjectLocation = useCallback(
    () => onChooseProjectLocation(),
    [onChooseProjectLocation],
  );

  const handleStartCenterOpenFile = useCallback(() => runPicker(handleOpenFile), [runPicker, handleOpenFile]);
  const handleStartCenterOpenProject = useCallback(() => runPicker(handleOpenProject), [runPicker, handleOpenProject]);
  const handleStartCenterImport = useCallback(() => runPicker(handleImportFile), [runPicker, handleImportFile]);
  const openFile = useCallback(async () => {
    await handleOpenFile();
  }, [handleOpenFile]);
  const importFile = useCallback(async () => {
    await handleImportFile();
  }, [handleImportFile]);

  return {
    handleOpenFile: openFile,
    handleOpenFileResult,
    handleImportFile: importFile,
    handleDismissTrackBanner,
    handleSelectRecent,
    handleForgetRecent,
    handleSuppressStartCenterChange,
    handleSelectSample,
    handleStartCenterClose,
    handleStartCenterChooseProjectLocation,
    handleStartCenterNewScore,
    handleStartCenterOpenFile,
    handleStartCenterOpenProject,
    handleStartCenterImport,
  };
}
