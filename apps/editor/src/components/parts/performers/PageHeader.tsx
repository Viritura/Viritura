import { ArrowLeft } from "lucide-react";
import type { Ref } from "react";
import { Button } from "@viritura/ui";
import styles from "./Performers.module.css";

export interface PageHeaderProps {
  title: string;
  backLabel: string;
  onBack: () => void;
  backRef?: Ref<HTMLButtonElement>;
}

/** Drill-in page header: a back arrow and the page title. */
export function PageHeader({ title, backLabel, onBack, backRef }: PageHeaderProps) {
  return (
    <div className={styles.pageHeader}>
      <Button ref={backRef} size="sm" shape="icon" variant="ghost" onClick={onBack} ariaLabel={backLabel}>
        <ArrowLeft size={14} aria-hidden="true" />
      </Button>
      <h2 className={styles.pageTitle}>{title}</h2>
    </div>
  );
}
