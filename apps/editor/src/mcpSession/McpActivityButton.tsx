import { useState } from "react";
import { Bot } from "lucide-react";
import { ActivityRailPopover } from "../components/ActivityRailPopover";
import { McpSessionPanel } from "./McpSessionPanel";
import { useMcpSessionStore } from "./sessionStore";
import styles from "./McpActivityButton.module.css";

/** Activity-bar entry point for exposing the active score to an external MCP client. */
export function McpActivityButton() {
  const [open, setOpen] = useState(false);
  const status = useMcpSessionStore((state) => state.status);
  const isActive = status === "waiting" || status === "connected";
  const hasError = status === "error";
  // One string for both the tooltip and the accessible name, so the visible
  // and announced labels can't drift apart.
  const label = isActive ? "MCP client connected — open panel" : "Connect MCP client";

  return (
    <ActivityRailPopover
      open={open}
      onOpenChange={setOpen}
      label={label}
      active={isActive}
      triggerClassName={hasError ? styles.error : undefined}
      icon={
        <>
          <Bot size={20} aria-hidden="true" />
          {isActive || hasError ? <span className={styles.statusDot} aria-hidden="true" /> : null}
        </>
      }
      popoverClassName={styles.popover}
      panelLabel="MCP client panel"
    >
      <McpSessionPanel />
    </ActivityRailPopover>
  );
}
