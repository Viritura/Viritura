import { LogOut, Settings } from "lucide-react";
import { Button } from "@viritura/ui";
import { toast } from "sonner";
import type { GitHubAccountState } from "../github/useGitHubAccount";
import type { VirituraAccountState } from "./useVirituraAccount";
import type { VirituraUser } from "./api";
import { AccountIdentityHeader } from "./AccountIdentityHeader";
import styles from "./AccountButton.module.css";

export function AccountMenu({
  account,
  github,
  user,
  onOpenSettings,
}: {
  account: VirituraAccountState;
  github: GitHubAccountState;
  user: VirituraUser;
  onOpenSettings: () => void;
}) {
  return (
    <>
      <AccountIdentityHeader user={user} github={github} avatarSize={32} />
      <div className={styles.compactActions}>
        <Button variant="utility-row" size="sm" fullWidth onClick={onOpenSettings}>
          <Settings size={15} />
          Account settings
        </Button>
        <Button
          variant="utility-row"
          size="sm"
          fullWidth
          onClick={() => {
            void account
              .signOut()
              .then(() => toast.success("Signed out"))
              .catch((error: unknown) => toast.error(error instanceof Error ? error.message : "Sign-out failed"));
          }}
        >
          <LogOut size={15} />
          Sign out
        </Button>
      </div>
    </>
  );
}
