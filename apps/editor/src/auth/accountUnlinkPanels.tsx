import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { FormField, FormInput } from "@viritura/ui";
import type { GitHubAccountState } from "../github/useGitHubAccount";
import { getRecentAuthStatus, unlinkVirituraExternalLogin, type VirituraUser } from "./api";
import type { VirituraAccountState } from "./useVirituraAccount";
import { reportAuthFieldError } from "./accountFormShared";
import { RecentAuthPanel } from "./RecentAuthPanel";
import styles from "./AccountButton.module.css";

/**
 * Destructive provider-action disclosure for GitHub. Unlink is hidden behind an
 * "Advanced" toggle so it can't be mistaken for sign-out, then requires a
 * second explicit confirmation tap inside the same disclosure. The two-step
 * pattern is intentional — a modal Dialog would have to fight popover z-index
 * stacking (the StartCenter persona popover spawns from inside another
 * Dialog), and inline confirmation keeps the gesture local to the trigger.
 *
 * When the account has a password set, a re-auth gate is shown in the confirm
 * step. OAuth-only accounts skip the gate (cookie + antiforgery + the existing
 * orphan check on the server are the gate).
 */
export function GitHubAdvancedUnlink({
  github,
  viewerLogin,
  user,
}: {
  readonly github: GitHubAccountState;
  readonly viewerLogin: string | null;
  readonly user: VirituraUser;
}) {
  return (
    <AdvancedUnlinkDisclosure
      user={user}
      providerLabel="GitHub"
      subject={viewerLogin ? <strong>@{viewerLogin}</strong> : null}
      promptTail="Local files are unaffected; you’ll stay signed in."
      unlink={(currentPassword) => github.unlink(currentPassword === undefined ? undefined : { currentPassword })}
    />
  );
}

/**
 * Mirrors {@link GitHubAdvancedUnlink} for the Google provider. Routes through the generic
 * `/account/unlink` endpoint (GitHub uses its own `/github/auth/unlink` for installation
 * cleanup; Google has nothing extra to unwind beyond the Identity row).
 */
export function GoogleAdvancedUnlink({
  account,
  providerKey,
  displayName,
  user,
}: {
  readonly account: VirituraAccountState;
  readonly providerKey: string;
  readonly displayName: string | null;
  readonly user: VirituraUser;
}) {
  return (
    <AdvancedUnlinkDisclosure
      user={user}
      providerLabel="Google"
      subject={displayName ? <strong>{displayName}</strong> : null}
      promptTail="You’ll stay signed in; you can re-link anytime."
      unlink={(currentPassword) =>
        unlinkVirituraExternalLogin({
          provider: "Google",
          providerKey,
          ...(currentPassword === undefined ? {} : { currentPassword }),
        })
      }
      onUnlinked={() => void account.refresh()}
    />
  );
}

/**
 * Shared "Advanced" toggle, recent-auth gate, and two-step confirm for provider unlink.
 * `unlink` receives the confirmation password only when the account has one.
 */
function AdvancedUnlinkDisclosure({
  user,
  providerLabel,
  subject,
  promptTail,
  unlink,
  onUnlinked,
}: {
  readonly user: VirituraUser;
  readonly providerLabel: string;
  /** Emphasized account identifier; falls back to the provider name when null. */
  readonly subject: ReactNode;
  readonly promptTail: string;
  readonly unlink: (currentPassword: string | undefined) => Promise<unknown>;
  readonly onUnlinked?: () => void;
}) {
  const hasPassword = user.hasPassword;
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [unlinking, setUnlinking] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [recentVerified, setRecentVerified] = useState(hasPassword);

  const handleUnlink = () => {
    setUnlinking(true);
    setPasswordError(null);
    void unlink(hasPassword ? currentPassword : undefined)
      .then(() => {
        toast.success(`Unlinked ${providerLabel}`);
        setConfirming(false);
        setOpen(false);
        setCurrentPassword("");
        onUnlinked?.();
      })
      .catch((err: unknown) => reportAuthFieldError(err, ["currentPassword"], setPasswordError, "Unlink failed"))
      .finally(() => setUnlinking(false));
  };

  return (
    <>
      {/* eslint-disable-next-line no-restricted-syntax -- muted disclosure toggle (text-link affordance); not a Button candidate. */}
      <button
        type="button"
        className={styles.advancedToggle}
        data-open={open ? "true" : "false"}
        aria-expanded={open}
        onClick={() => {
          setOpen((prev) => !prev);
          setConfirming(false);
        }}
      >
        <span>Advanced</span>
        <ChevronDown size={11} aria-hidden="true" className={styles.advancedChevron} />
      </button>
      {open && (
        <div className={styles.advancedPanel}>
          {confirming ? (
            !recentVerified ? (
              <RecentAuthPanel
                user={user}
                action="UnlinkLogin"
                onCancel={() => setConfirming(false)}
                onVerified={() => setRecentVerified(true)}
              />
            ) : (
              <div className={styles.confirmRow}>
                <span className={styles.confirmPrompt}>
                  Unlink
                  {subject ? <> {subject}</> : ` ${providerLabel}`}? {promptTail}
                </span>
                {hasPassword && (
                  <UnlinkPasswordField
                    value={currentPassword}
                    onChange={setCurrentPassword}
                    error={passwordError}
                    disabled={unlinking}
                  />
                )}
                <div className={styles.confirmActions}>
                  {/* eslint-disable-next-line no-restricted-syntax -- inline cancel for two-step confirm; @viritura/ui Button chrome doesn't fit the inline disclosure. */}
                  <button
                    type="button"
                    className={styles.linkAction}
                    disabled={unlinking}
                    onClick={() => setConfirming(false)}
                  >
                    <span>Cancel</span>
                  </button>
                  {/* eslint-disable-next-line no-restricted-syntax -- destructive inline confirm; @viritura/ui Button chrome doesn't fit the inline disclosure. */}
                  <button type="button" className={styles.linkActionDanger} disabled={unlinking} onClick={handleUnlink}>
                    <span>{unlinking ? "Unlinking" : "Yes, unlink"}</span>
                  </button>
                </div>
              </div>
            )
          ) : (
            /* eslint-disable-next-line no-restricted-syntax -- destructive text-link action inside provider-row disclosure; @viritura/ui Button chrome doesn't fit the inline disclosure. */
            <button
              type="button"
              className={styles.linkActionDanger}
              onClick={() => {
                setConfirming(true);
                if (!hasPassword) void getRecentAuthStatus("UnlinkLogin").then(setRecentVerified);
              }}
            >
              <span>Unlink {providerLabel} from this account</span>
            </button>
          )}
        </div>
      )}
    </>
  );
}

function UnlinkPasswordField({
  value,
  onChange,
  error,
  disabled,
}: {
  readonly value: string;
  readonly onChange: (next: string) => void;
  readonly error: string | null;
  readonly disabled: boolean;
}) {
  return (
    <FormField label="Current password" error={error ?? undefined}>
      <FormInput
        type="password"
        autoComplete="current-password"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        required
      />
    </FormField>
  );
}
