import { useState } from "react";
import { ArrowDown, ArrowUp, RefreshCw } from "lucide-react";
import { Button, CascadingMenu, Tooltip } from "@viritura/ui";
import type { ProjectStatus } from "../../../git";
import { GitHubMark } from "../../../brand/GitHubMark";
import { summarizeGitHubSync } from "./summarizeGitHubSync";
import {
  repoCardOuterStyle,
  repoCardStyle,
  repoTextStyle,
  repoNameStyle,
  repoStatusStyle,
  repoActionsStyle,
  repoDisconnectConfirmationStyle,
  repoDisconnectMessageStyle,
} from "./styles";

interface GitHubSyncCardProps {
  githubRepository: { fullName: string; htmlUrl: string };
  status: ProjectStatus | null;
  busy: boolean;
  onFetch: () => void;
  onPull: () => void;
  onPush: () => void;
  onDisconnect: () => void;
}

export function GitHubSyncCard({
  githubRepository,
  status,
  busy,
  onFetch,
  onPull,
  onPush,
  onDisconnect,
}: GitHubSyncCardProps) {
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  const ahead = status?.aheadCount ?? 0;
  const behind = status?.behindCount ?? 0;
  const diverged = ahead > 0 && behind > 0;
  const action = behind > 0 ? "Pull" : ahead > 0 ? "Push" : "Fetch";
  const count = action === "Pull" ? behind : ahead;
  const label = `${action}${count > 0 ? ` ${count}` : ""}`;
  const Icon = action === "Pull" ? ArrowDown : action === "Push" ? ArrowUp : RefreshCw;
  const onSync = action === "Pull" ? onPull : action === "Push" ? onPush : onFetch;
  const tooltip = diverged
    ? "Resolve the diverged versions with native Git before syncing."
    : action === "Pull"
      ? "Download GitHub versions and update this score. Save local edits first."
      : action === "Push"
        ? "Upload saved versions to GitHub."
        : "Check GitHub for new versions without changing your score.";
  return (
    <div style={repoCardOuterStyle}>
      <div style={repoCardStyle}>
        <GitHubMark size={16} aria-hidden="true" />
        <div style={repoTextStyle}>
          <a href={githubRepository.htmlUrl} target="_blank" rel="noreferrer" style={repoNameStyle}>
            {githubRepository.fullName}
          </a>
          <Tooltip content={summarizeGitHubSync(status)}>
            <span style={repoStatusStyle} role="status">
              {summarizeGitHubSync(status)}
            </span>
          </Tooltip>
        </div>
        <div style={repoActionsStyle}>
          <Button
            size="sm"
            onClick={onSync}
            disabled={busy || diverged}
            aria-busy={busy}
            ariaLabel={label}
            tooltip={tooltip}
          >
            <Icon size={14} aria-hidden="true" />
            {label}
          </Button>
          <CascadingMenu
            ariaLabel="GitHub connection actions"
            label="Actions"
            triggerVariant="overflow"
            triggerSize="sm"
            items={[
              {
                id: "disconnect",
                label: "Disconnect GitHub",
                disabled: busy,
                onSelect: () => setConfirmingDisconnect(true),
              },
            ]}
          />
        </div>
      </div>
      {confirmingDisconnect && (
        <div style={repoDisconnectConfirmationStyle}>
          <span style={repoDisconnectMessageStyle}>
            Disconnect this project only. The GitHub repository stays intact.
          </span>
          <Button size="sm" variant="ghost" onClick={() => setConfirmingDisconnect(false)}>
            Keep
          </Button>
          <Button size="sm" variant="danger" disabled={busy} onClick={onDisconnect}>
            Disconnect
          </Button>
        </div>
      )}
    </div>
  );
}
