import { useMemo, useState } from "react";
import { AlertCircle, Clock3, Download, FilePlus2, FileUp, FolderOpen, X } from "lucide-react";
import { ActionTile, Button, Checkbox, Dialog, IconButton, VirituraLogo } from "@viritura/ui";
import * as RadixDialog from "@radix-ui/react-dialog";
import type { RecentScore } from "../store/recentScores";
import type { GitHubAccountState } from "../github/useGitHubAccount";
import type { VirituraAccountState } from "../auth";
import type { ScoreSample } from "../scoreSamples";
import type { StartCenterView } from "../store/onboardingStore";
import type { InitialScoreSettings } from "../score/ScoreBuilder";
import { groupRecentScores, NewProjectForm, StartCenterAccountControl, StartCenterHome } from "./start-center";
import styles from "./StartCenter.module.css";

export interface StartCenterProps {
  open: boolean;
  /** View to show when the dialog is opened by an external command. */
  initialView?: StartCenterView;
  /** Recent scores (folder + file, sorted newest first by the parent). */
  recentScores: RecentScore[];
  /** GitHub account state used to enrich the launch screen when available. */
  githubAccount?: GitHubAccountState;
  /** Viritura account state. When present, drives the consolidated sign-in panel. */
  account?: VirituraAccountState;
  /** Whether `showDirectoryPicker` is supported in this browser. */
  projectsSupported: boolean;
  /** Whether the "Don't show on launch" preference is currently checked. */
  suppressOnLaunch: boolean;
  onSuppressOnLaunchChange: (value: boolean) => void;
  onChooseProjectLocation: () => Promise<FileSystemDirectoryHandle | null>;
  onSignIn: () => void;
  onOpenAccountSettings: () => void;
  onNewScore: (
    projectName: string,
    parentHandle: FileSystemDirectoryHandle,
    initialScore: InitialScoreSettings,
  ) => Promise<boolean>;
  onOpenFile: () => void;
  onOpenFolder: () => void;
  /** Import a score from another format and convert it to MNX before loading. */
  onImport?: () => void;
  onSelectRecent: (entry: RecentScore) => void;
  onForgetRecent: (id: string) => void;
  /** Load one of the bundled sample scores. */
  onSelectSample: (sample: ScoreSample) => void;
  /** Called when the dialog is dismissed (Esc / overlay click). */
  onClose: () => void;
}

export function StartCenter(props: StartCenterProps) {
  const {
    open,
    initialView = "home",
    recentScores,
    githubAccount,
    account,
    projectsSupported,
    suppressOnLaunch,
    onSuppressOnLaunchChange,
    onChooseProjectLocation,
    onSignIn,
    onOpenAccountSettings,
    onNewScore,
    onOpenFile,
    onOpenFolder,
    onImport,
    onSelectRecent,
    onForgetRecent,
    onSelectSample,
    onClose,
  } = props;
  const [view, setView] = useState<StartCenterView>(initialView);

  const handleClose = () => {
    setView("home");
    onClose();
  };

  const groups = useMemo(() => groupRecentScores(recentScores), [recentScores]);
  const totalCount = recentScores.length;

  return (
    <Dialog open={open} onClose={handleClose} size="xwide">
      <div className={styles.content ?? ""}>
        {/* Hide title visually but expose it for screen readers. */}
        <RadixDialog.Title style={srOnly}>Welcome to Viritura</RadixDialog.Title>

        <aside className={styles.sidebar}>
          <div className={styles.brand}>
            <VirituraLogo className={styles.logo} markSize={30} wordmarkWidth={126} />
          </div>

          <div className={styles.actions}>
            <ActionTile
              active={view === "home"}
              icon={<Clock3 size={18} />}
              title="Recent Projects"
              hint={totalCount > 0 ? "Continue where you left off" : "Start here"}
              onClick={() => setView("home")}
            />
            <ActionTile
              active={view === "newProject"}
              icon={<FilePlus2 size={18} />}
              title="New Project"
              hint={projectsSupported ? "Create with version history" : "Unavailable in this browser"}
              onClick={() => setView("newProject")}
              disabled={!projectsSupported}
              tooltip={projectsSupported ? undefined : "Use Chrome, Edge, or the forthcoming desktop app"}
            />
            <ActionTile
              icon={<FolderOpen size={18} />}
              title="Open Project Folder"
              hint={projectsSupported ? "Continue an existing project" : "Unavailable in this browser"}
              onClick={onOpenFolder}
              disabled={!projectsSupported}
              tooltip={projectsSupported ? undefined : "Use Chrome, Edge, or the forthcoming desktop app"}
            />
            <ActionTile
              icon={<Download size={18} />}
              title="Import"
              hint={onImport ? "Convert MusicXML, MXL, or Finale MUSX" : "Coming soon"}
              onClick={onImport}
              disabled={!onImport}
            />
          </div>

          {!projectsSupported && (
            <div className={styles.projectCapabilityNotice} role="status">
              <AlertCircle size={16} />
              <span>
                Project folders need the File System Access API. Open this app in Chrome or Edge, or use the Viritura
                desktop app when it becomes available.
              </span>
            </div>
          )}

          <div className={styles.sidebarFooter}>
            <StartCenterAccountControl
              account={account}
              github={githubAccount}
              onSignIn={onSignIn}
              onOpenAccountSettings={onOpenAccountSettings}
            />
            <Button variant="link-row" size="sm" bleedInline onClick={onOpenFile}>
              <FileUp className={styles.utilityIcon} size={14} />
              <span>Open MNX file</span>
            </Button>
            <Checkbox
              className={styles.launchPreference}
              label="Show on launch"
              checked={!suppressOnLaunch}
              onChange={(event) => onSuppressOnLaunchChange(!event.target.checked)}
            />
          </div>
        </aside>

        <main className={`${styles.main} ${view === "home" && totalCount === 0 ? styles.mainEmpty : ""}`}>
          <header className={styles.mainHeader}>
            <div className={styles.mainHeading}>
              {view === "newProject" && <h2 className={styles.mainTitle}>New Project</h2>}
              {view === "home" && totalCount > 0 && <h2 className={styles.mainTitle}>Recent projects</h2>}
            </div>
            <div className={styles.mainHeaderRight}>
              <IconButton className={styles.closeButton} tooltip="Close" onClick={handleClose} size="sm">
                <X size={16} />
              </IconButton>
            </div>
          </header>

          <div className={`${styles.mainContent} ${view === "newProject" ? styles.mainContentForm : ""}`}>
            {view === "newProject" ? (
              <NewProjectForm
                onChooseLocation={onChooseProjectLocation}
                onCreate={onNewScore}
                onCreated={() => setView("home")}
              />
            ) : (
              <StartCenterHome
                groups={groups}
                totalCount={totalCount}
                projectsSupported={projectsSupported}
                onCreate={() => setView("newProject")}
                onSelectRecent={onSelectRecent}
                onForgetRecent={onForgetRecent}
                onSelectSample={onSelectSample}
              />
            )}
          </div>
        </main>
      </div>
    </Dialog>
  );
}

const srOnly = {
  position: "absolute" as const,
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: "hidden",
  clip: "rect(0,0,0,0)",
  whiteSpace: "nowrap" as const,
  border: 0,
};
