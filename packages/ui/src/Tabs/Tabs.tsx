import { useState, type KeyboardEvent, type ReactNode } from "react";
import { useBottomPanelLayout } from "../Panel";
import styles from "./Tabs.module.css";

export interface TabDef {
  /** Unique key for this tab */
  id: string;
  /** Tab label text */
  label: string;
  /** Optional icon element */
  icon?: ReactNode;
  /** Optional trailing badge, such as a count. */
  badge?: ReactNode;
}

export interface TabsProps {
  /** Tab definitions */
  tabs: TabDef[];
  /** Currently active tab id */
  activeTab?: string;
  /** Default active tab id (uncontrolled mode) */
  defaultTab?: string;
  /** Called when a tab is selected */
  onTabChange?: (id: string) => void;
  /** Called when the pointer enters a tab button (useful for preloading) */
  onTabHover?: (id: string) => void;
  /** Content to render for the active tab */
  children?: ReactNode;
  /** Additional className for the tab bar */
  className?: string;
  /** Standard tabs or the padded/divided treatment used at the top of docked panels. */
  variant?: "default" | "panel";
}

export function Tabs({
  tabs,
  activeTab: controlledTab,
  defaultTab,
  onTabChange,
  onTabHover,
  children,
  className,
  variant = "default",
}: TabsProps) {
  const [internalTab, setInternalTab] = useState(defaultTab ?? tabs[0]?.id ?? "");
  const activeTab = controlledTab ?? internalTab;
  const bottomLayout = useBottomPanelLayout();
  const vertical = variant === "panel" && bottomLayout;

  const handleTabClick = (id: string) => {
    if (controlledTab === undefined) setInternalTab(id);
    onTabChange?.(id);
  };

  const handleVerticalKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next: number;
    switch (event.key) {
      case "ArrowUp":
        next = (index - 1 + tabs.length) % tabs.length;
        break;
      case "ArrowDown":
        next = (index + 1) % tabs.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = tabs.length - 1;
        break;
      default:
        return;
    }
    const target = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next];
    if (!target) return;
    event.preventDefault();
    target.focus();
    target.click();
  };

  return (
    <div className={vertical ? styles.vertical : styles.inline}>
      <div
        className={`${styles.tabBar} ${variant === "panel" ? styles.panelTabBar : ""} ${className ?? ""}`}
        role="tablist"
        aria-orientation={vertical ? "vertical" : undefined}
      >
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            type="button"
            className={styles.tabButton}
            onClick={() => handleTabClick(tab.id)}
            onMouseEnter={onTabHover ? () => onTabHover(tab.id) : undefined}
            onFocus={onTabHover ? () => onTabHover(tab.id) : undefined}
            onKeyDown={vertical ? (event) => handleVerticalKey(event, index) : undefined}
            tabIndex={vertical && activeTab !== tab.id ? -1 : undefined}
            aria-selected={activeTab === tab.id}
            role="tab"
          >
            {tab.icon && <span className={styles.tabIcon}>{tab.icon}</span>}
            <span className={styles.tabLabel}>{tab.label}</span>
            {tab.badge}
          </button>
        ))}
      </div>
      <div className={styles.tabContent} role="tabpanel">
        {children}
      </div>
    </div>
  );
}
