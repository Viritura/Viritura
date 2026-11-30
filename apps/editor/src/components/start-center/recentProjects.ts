import type { RecentScore } from "../../store/recentScores";

export interface RecentScoreGroup {
  label: string;
  items: RecentScore[];
}

export function groupRecentScores(recentScores: RecentScore[]): RecentScoreGroup[] {
  const items = [...recentScores].sort((a, b) => b.lastOpened - a.lastOpened);
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const today: RecentScore[] = [];
  const yesterday: RecentScore[] = [];
  const week: RecentScore[] = [];
  const older: RecentScore[] = [];
  for (const item of items) {
    const age = now - item.lastOpened;
    if (age < dayMs && sameCalendarDay(item.lastOpened, now)) today.push(item);
    else if (age < 2 * dayMs && sameCalendarDay(item.lastOpened, now - dayMs)) yesterday.push(item);
    else if (age < 7 * dayMs) week.push(item);
    else older.push(item);
  }
  return [
    { label: "Today", items: today },
    { label: "Yesterday", items: yesterday },
    { label: "Earlier this week", items: week },
    { label: "Older", items: older },
  ].filter((g) => g.items.length > 0);
}

function sameCalendarDay(a: number, b: number): boolean {
  const da = new Date(a);
  const db = new Date(b);
  return da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth() && da.getDate() === db.getDate();
}

export function formatRelative(ts: number): string {
  const diffMs = Date.now() - ts;
  if (diffMs < 0) return "just now";
  const sec = Math.floor(diffMs / 1000);
  if (sec < 60) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} minute${min === 1 ? "" : "s"} ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} hour${hr === 1 ? "" : "s"} ago`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day} day${day === 1 ? "" : "s"} ago`;
  const mo = Math.floor(day / 30);
  if (mo < 12) return `${mo} month${mo === 1 ? "" : "s"} ago`;
  const yr = Math.floor(day / 365);
  return `${yr} year${yr === 1 ? "" : "s"} ago`;
}
