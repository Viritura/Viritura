import { useMemo, type CSSProperties } from "react";
import type { GitHubAccountState } from "../github/useGitHubAccount";
import type { VirituraUser } from "./api";
import { getInitials, isPlaceholderEmail, pickAvatarUrl } from "./accountIdentity";
import styles from "./AccountButton.module.css";

/** Avatar, display name, and (non-placeholder) email for the signed-in user. */
export function AccountIdentityHeader({
  user,
  github,
  avatarSize,
}: {
  readonly user: VirituraUser;
  readonly github: GitHubAccountState;
  readonly avatarSize: number;
}) {
  const displayLabel = user.displayName?.trim() || user.email;
  return (
    <header className={styles.identity}>
      <AvatarBubble avatarUrl={pickAvatarUrl(user, github)} initials={getInitials(user)} size={avatarSize} />
      <div className={styles.identityText}>
        <div className={styles.identityName}>{displayLabel}</div>
        {!isPlaceholderEmail(user.email) && <div className={styles.identityEmail}>{user.email}</div>}
      </div>
    </header>
  );
}

export function AvatarBubble({
  avatarUrl,
  initials,
  size,
}: {
  readonly avatarUrl: string | null;
  readonly initials: string;
  readonly size: number;
}) {
  // Dynamic per-call size — must be inline style (CSS modules can't parameterize length values per render).
  // Bound to a named variable so it isn't an object literal at the JSX site.
  const avatarStyle = useMemo<CSSProperties>(
    () => ({ width: size, height: size, fontSize: Math.round(size * 0.42) }),
    [size],
  );
  return (
    <span className={styles.avatar} style={avatarStyle}>
      {avatarUrl ? (
        // crossOrigin + referrerPolicy let cross-origin avatars (Google's
        // lh3.googleusercontent.com in particular) pass the editor's
        // Cross-Origin-Embedder-Policy: require-corp gate. Google serves
        // Access-Control-Allow-Origin: * but does NOT send a CORP header, so
        // without crossOrigin the browser blocks the response under COEP.
        <img src={avatarUrl} alt="" draggable={false} crossOrigin="anonymous" referrerPolicy="no-referrer" />
      ) : (
        <span>{initials}</span>
      )}
    </span>
  );
}
