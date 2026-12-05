/**
 * LivePanelView — pure presentational body for the activity-bar Live popover.
 *
 * Kept free of store and transport imports so Storybook stories and unit tests
 * can render every connection phase without booting WebRTC or document stores.
 */

import { useState, type ReactNode } from "react";
import { Activity, AlertTriangle, Copy, Loader2, Radio } from "lucide-react";
import { Button, Tooltip } from "@viritura/ui";
import type { LiveConnectionDiagnostics } from "@viritura/crdt";
import { describeConnectionPhase, describeFailureReason, formatDiagnosticsRows } from "./liveConnectionCopy";
import styles from "./LivePanel.module.css";

export interface LivePanelViewProps {
  readonly active: boolean;
  readonly roomId: string | null;
  readonly role: "host" | "guest";
  readonly connection: LiveConnectionDiagnostics | null;
  readonly hostEndedSession?: boolean;
  readonly readOnlyReason: string | null;
  readonly shareUrl: string | null;
  readonly participantsSlot?: ReactNode;
  readonly onStart: () => void;
  readonly onCopy: () => void;
  readonly onRetry: () => void;
  readonly onLeave: () => void;
  readonly onDismissHostEnded?: () => void;
  readonly diagnosticsDefaultOpen?: boolean;
}

function IdleLivePanel({
  hostEndedSession,
  readOnlyReason,
  onStart,
  onDismissHostEnded,
}: Pick<LivePanelViewProps, "hostEndedSession" | "readOnlyReason" | "onStart" | "onDismissHostEnded">) {
  return (
    <div className={styles.root}>
      <div>
        <div className={styles.header}>
          <Radio size={14} aria-hidden="true" /> {hostEndedSession ? "Session ended" : "Live collaboration"}
        </div>
        <div className={styles.subline}>
          {hostEndedSession
            ? "The host left · your local copy is still open"
            : "Share a link to edit together in real time"}
        </div>
      </div>
      <div className={styles.footerActions}>
        {hostEndedSession && onDismissHostEnded ? (
          <Button onClick={onDismissHostEnded} variant="default" size="sm" label="Dismiss" />
        ) : null}
        <Button
          onClick={onStart}
          variant="primary"
          size="sm"
          label="Start live session"
          disabled={readOnlyReason !== null}
          tooltip={readOnlyReason ?? undefined}
        />
      </div>
    </div>
  );
}

function LivePanelFooter({
  hasDiagnostics,
  showDiagnostics,
  onToggleDiagnostics,
  exitLabel,
  showRetry,
  onLeave,
  onRetry,
}: {
  hasDiagnostics: boolean;
  showDiagnostics: boolean;
  onToggleDiagnostics: () => void;
  exitLabel: string;
  showRetry: boolean;
  onLeave: () => void;
  onRetry: () => void;
}) {
  return (
    <div className={styles.footerBar}>
      {hasDiagnostics ? (
        <span className={styles.diagnosticsToggle}>
          <Button
            onClick={onToggleDiagnostics}
            variant="ghost"
            shape="icon"
            size="sm"
            active={showDiagnostics}
            ariaLabel="Toggle connection diagnostics"
            tooltip="Connection diagnostics"
            aria-expanded={showDiagnostics}
          >
            <Activity size={14} aria-hidden="true" />
          </Button>
        </span>
      ) : null}
      <div className={styles.footerButtons}>
        <Button onClick={onLeave} variant="default" size="sm" label={exitLabel} />
        {showRetry ? <Button onClick={onRetry} variant="primary" size="sm" label="Retry" /> : null}
      </div>
    </div>
  );
}

function LivePanelStatusHeader({
  phase,
  heading,
  subline,
}: {
  phase: LiveConnectionDiagnostics["phase"];
  heading: string;
  subline: string;
}) {
  const isBusy = phase === "connecting" || phase === "reconnecting";
  return (
    <div>
      <div className={styles.header} role="status" aria-live="polite" aria-busy={isBusy}>
        {isBusy ? (
          <Loader2 size={14} className={styles.spinner} aria-hidden="true" />
        ) : (
          <span className={styles.statusDot} data-phase={phase} aria-hidden="true" />
        )}
        <span>{heading}</span>
      </div>
      {subline ? <div className={styles.subline}>{subline}</div> : null}
    </div>
  );
}

function LivePanelBody({
  phase,
  shareUrl,
  failure,
  participantsSlot,
  diagnosticRows,
  showDiagnostics,
  onCopy,
}: {
  phase: LiveConnectionDiagnostics["phase"];
  shareUrl: string | null;
  failure: { readonly title: string; readonly detail: string } | null;
  participantsSlot?: ReactNode;
  diagnosticRows: ReadonlyArray<{ readonly label: string; readonly value: string }>;
  showDiagnostics: boolean;
  onCopy: () => void;
}) {
  return (
    <>
      {failure ? (
        <div className={styles.alert} role="alert">
          <div className={styles.alertTitle}>
            <AlertTriangle size={14} aria-hidden="true" />
            <span>{failure.title}</span>
          </div>
          <div>{failure.detail}</div>
        </div>
      ) : null}

      {shareUrl && !failure && phase !== "connecting" ? (
        <div className={styles.shareRow}>
          <Tooltip content={shareUrl}>
            <div className={styles.roomId} role="textbox" aria-readonly="true" aria-label="Share link">
              {shareUrl}
            </div>
          </Tooltip>
          <Button onClick={onCopy} variant="ghost" shape="icon" size="sm" ariaLabel="Copy link" tooltip="Copy link">
            <Copy size={14} aria-hidden="true" />
          </Button>
        </div>
      ) : null}

      {participantsSlot ? <div className={styles.presenceWrap}>{participantsSlot}</div> : null}

      {showDiagnostics && diagnosticRows.length > 0 ? (
        <dl className={styles.diagnosticsGrid}>
          {diagnosticRows.map((row) => (
            <div key={row.label} className={styles.diagnosticsRow}>
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </>
  );
}

export function LivePanelView({
  active,
  roomId,
  role,
  connection,
  hostEndedSession = false,
  readOnlyReason,
  shareUrl,
  participantsSlot,
  onStart,
  onCopy,
  onRetry,
  onLeave,
  onDismissHostEnded,
  diagnosticsDefaultOpen = false,
}: LivePanelViewProps) {
  const [showDiagnostics, setShowDiagnostics] = useState(diagnosticsDefaultOpen);

  if (!active || !roomId) {
    return (
      <IdleLivePanel
        hostEndedSession={hostEndedSession}
        readOnlyReason={readOnlyReason}
        onStart={onStart}
        onDismissHostEnded={onDismissHostEnded}
      />
    );
  }

  const phase = connection?.phase ?? "waiting";
  const phaseCopy = describeConnectionPhase(
    phase,
    role,
    connection?.remotePeerCount ?? 0,
    connection?.reconnectAttempts ?? 0,
  );
  const failure =
    phase === "failed" ? describeFailureReason(connection?.failureReason ?? null, connection?.lastError ?? null) : null;
  const diagnosticRows = connection ? formatDiagnosticsRows(connection) : [];
  const exitLabel = phase === "connecting" ? "Cancel" : phase === "failed" ? "Dismiss" : "Leave";

  return (
    <div className={styles.root}>
      <LivePanelStatusHeader phase={phase} heading={phaseCopy.heading} subline={phaseCopy.subline} />
      <LivePanelBody
        phase={phase}
        shareUrl={shareUrl}
        failure={failure}
        participantsSlot={participantsSlot}
        diagnosticRows={diagnosticRows}
        showDiagnostics={showDiagnostics}
        onCopy={onCopy}
      />
      <LivePanelFooter
        hasDiagnostics={diagnosticRows.length > 0}
        showDiagnostics={showDiagnostics}
        onToggleDiagnostics={() => setShowDiagnostics((v) => !v)}
        exitLabel={exitLabel}
        showRetry={Boolean(failure)}
        onLeave={onLeave}
        onRetry={onRetry}
      />
    </div>
  );
}
