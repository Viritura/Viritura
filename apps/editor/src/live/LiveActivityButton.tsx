/**
 * LiveActivityButton — activity-bar entry point for live collaboration.
 *
 * Models VS Code's Live Share extension: a single icon in the activity
 * bar with a status dot when a session is active, opening a side-popover
 * with the full session controls (start / copy link / leave) and the
 * participant roster.
 *
 * The popover is *controlled* and auto-opens the first time a session
 * becomes active, so peers immediately see the shareable link and the
 * collaborator chips without an extra click. Subsequent close/open
 * follows normal user intent — once dismissed, joining a new session
 * later won't pop back open until the user clicks the button.
 */

import { useEffect, useRef, useState } from "react";
import { Radio } from "lucide-react";
import { ActivityRailPopover } from "../components/ActivityRailPopover";
import { useLocalIdentity } from "./LiveSessionProvider";
import { LivePanel } from "./LivePanel";
import { useLiveSessionStore } from "./liveSessionStore";
import styles from "./LiveActivityButton.module.css";

export interface LiveActivityButtonProps {
  readonly scoreId?: string;
}

export function LiveActivityButton({ scoreId }: LiveActivityButtonProps) {
  const identity = useLocalIdentity();
  const status = useLiveSessionStore((s) => s.status);
  const phase = useLiveSessionStore((s) => s.connection?.phase ?? null);
  const isActive = status === "active" || phase === "failed";

  const [open, setOpen] = useState(false);
  // Track whether we've already auto-opened for this session-active cycle
  // so a user-dismissed popover doesn't keep popping back on every render.
  const autoOpenedRef = useRef(false);
  useEffect(() => {
    if (isActive && !autoOpenedRef.current) {
      autoOpenedRef.current = true;
      setOpen(true);
    } else if (!isActive) {
      autoOpenedRef.current = false;
    }
  }, [isActive]);

  // One string for both the tooltip and the accessible name, so the visible
  // and announced labels can't drift apart.
  let label = "Start live session";
  if (phase === "connecting") label = "Live session: connecting";
  else if (phase === "reconnecting") label = "Live session: reconnecting";
  else if (phase === "failed") label = "Live session: connection failed";
  else if (isActive) label = "Live session: open panel";

  return (
    <ActivityRailPopover
      open={open}
      onOpenChange={setOpen}
      label={label}
      active={isActive}
      icon={
        <>
          <Radio size={20} aria-hidden="true" />
          {isActive ? <span className={styles.statusDot} data-phase={phase ?? "waiting"} aria-hidden="true" /> : null}
        </>
      }
      popoverClassName={styles.popover}
      panelLabel="Live session panel"
    >
      <LivePanel identity={identity} scoreId={scoreId} />
    </ActivityRailPopover>
  );
}
