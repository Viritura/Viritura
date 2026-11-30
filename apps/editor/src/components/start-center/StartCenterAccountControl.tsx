import { ChevronDown, Loader2, LogIn, UserRound } from "lucide-react";
import { Button } from "@viritura/ui";
import * as Popover from "@radix-ui/react-popover";
import { useGitHubAccount, type GitHubAccountState } from "../../github/useGitHubAccount";
import { AccountMenu, type VirituraAccountState } from "../../auth";
import accountPopoverStyles from "../../auth/AccountButton.module.css";
import styles from "../StartCenter.module.css";

export function StartCenterAccountControl({
  account,
  github,
  onSignIn,
  onOpenAccountSettings,
}: {
  readonly account?: VirituraAccountState;
  readonly github?: GitHubAccountState;
  readonly onSignIn: () => void;
  readonly onOpenAccountSettings: () => void;
}) {
  if (!account) return null;
  if (github) {
    return (
      <ConnectedStartCenterAccountControl
        account={account}
        github={github}
        onSignIn={onSignIn}
        onOpenAccountSettings={onOpenAccountSettings}
      />
    );
  }
  return (
    <StartCenterAccountWithGitHubHook
      account={account}
      onSignIn={onSignIn}
      onOpenAccountSettings={onOpenAccountSettings}
    />
  );
}

function StartCenterAccountWithGitHubHook({
  account,
  onSignIn,
  onOpenAccountSettings,
}: {
  readonly account: VirituraAccountState;
  readonly onSignIn: () => void;
  readonly onOpenAccountSettings: () => void;
}) {
  const github = useGitHubAccount();
  return (
    <ConnectedStartCenterAccountControl
      account={account}
      github={github}
      onSignIn={onSignIn}
      onOpenAccountSettings={onOpenAccountSettings}
    />
  );
}

function ConnectedStartCenterAccountControl({
  account,
  github,
  onSignIn,
  onOpenAccountSettings,
}: {
  readonly account: VirituraAccountState;
  readonly github: GitHubAccountState;
  readonly onSignIn: () => void;
  readonly onOpenAccountSettings: () => void;
}) {
  const user = account.user;
  const loading = account.status === "loading";

  if (!user) {
    return (
      <Button variant="utility-row" size="sm" bleedInline onClick={onSignIn} disabled={loading}>
        {loading ? (
          <Loader2 className={`${styles.utilityIcon} ${styles.accountSpin}`} size={14} />
        ) : (
          <LogIn className={styles.utilityIcon} size={14} />
        )}
        <span>Sign in</span>
      </Button>
    );
  }

  const displayName = user.displayName?.trim() || user.email;
  const avatarUrl = user.avatarUrl ?? github.session?.viewer?.avatarUrl ?? null;

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button variant="utility-row" size="sm" bleedInline ariaLabel={`Manage ${displayName} account`}>
          <span className={styles.utilityAvatar}>
            {avatarUrl ? (
              <img src={avatarUrl} alt="" draggable={false} crossOrigin="anonymous" referrerPolicy="no-referrer" />
            ) : (
              <UserRound size={14} aria-hidden="true" />
            )}
          </span>
          <span className={styles.utilityLabel}>{displayName}</span>
          <ChevronDown size={14} aria-hidden="true" className={styles.utilityChevron} />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className={accountPopoverStyles.popover} side="bottom" align="end" sideOffset={8}>
          <AccountMenu account={account} github={github} user={user} onOpenSettings={onOpenAccountSettings} />
          <Popover.Arrow className={accountPopoverStyles.arrow} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
