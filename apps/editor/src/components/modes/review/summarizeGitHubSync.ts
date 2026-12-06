import type { useProjectStore } from "../../../store/projectStore";

function pluralize(count: number, singular: string): string {
  return count === 1 ? singular : `${singular}s`;
}

export function summarizeGitHubSync(status: ReturnType<typeof useProjectStore.getState>["status"]): string {
  if (!status?.remoteUrl) return "Not connected";
  const ahead = status.aheadCount ?? 0;
  const behind = status.behindCount;

  if (ahead > 0 && (behind ?? 0) > 0) {
    return "Local and GitHub versions have diverged";
  }
  if (ahead > 0) {
    return `${ahead} ${pluralize(ahead, "version")} ready to push`;
  }
  if ((behind ?? 0) > 0) {
    return `${behind} new ${pluralize(behind!, "version")} on GitHub`;
  }
  if (behind === null) {
    return "GitHub not checked yet";
  }
  return "Up to date with GitHub";
}
