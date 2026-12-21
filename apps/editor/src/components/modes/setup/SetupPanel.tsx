/**
 * SetupPanel — the left panel of Setup mode.
 *
 * Owns persistent project structure after creation: metadata, performers and their instruments,
 * and score/layout definitions. Opening musical conditions belong to the
 * New Project form; later musical changes belong to Write mode.
 */
import { useCallback, useState } from "react";
import { Tabs, type TabDef } from "@viritura/ui";
import { FileText, Users, LayoutGrid } from "lucide-react";
import { PartListPanel, type PartListPanelProps } from "../../PartListPanel";
import { ProjectMode } from "../../parts/ProjectMode";
import { PerformersMode } from "../../parts/performers";
import { useDocumentStore } from "../../../store/DocumentContext";
import styles from "./SetupPanel.module.css";

type SetupTab = "project" | "performers" | "scores";

const TAB_DEFS: TabDef[] = [
  { id: "project", label: "Project", icon: <FileText size={13} /> },
  { id: "performers", label: "Performers", icon: <Users size={13} /> },
  { id: "scores", label: "Scores", icon: <LayoutGrid size={13} /> },
];

export interface SetupPanelProps extends PartListPanelProps {
  /** Add every instrument of an ensemble template in one edit. */
  readonly onAddEnsemble?: (templateId: string) => void;
  /** Show a bar in the score beside the panel. */
  readonly onGoToMeasure?: (measureIndex: number) => void;
  readonly staffNavigationRef?: React.Ref<(partIds: readonly string[]) => void>;
}

export function SetupPanel({ onAddEnsemble, onGoToMeasure, staffNavigationRef, ...props }: SetupPanelProps) {
  const [activeTab, setActiveTab] = useState<SetupTab>("performers");
  const generation = useDocumentStore((s) => s.documentGeneration);
  const handleTabChange = useCallback((id: string) => setActiveTab(id as SetupTab), []);

  return (
    <div className={styles.root}>
      <Tabs tabs={TAB_DEFS} activeTab={activeTab} onTabChange={handleTabChange} variant="panel">
        {activeTab === "project" && <ProjectMode />}
        {activeTab === "performers" && (
          <PerformersMode
            key={generation}
            {...props}
            onAddEnsemble={onAddEnsemble}
            onGoToMeasure={onGoToMeasure}
            staffNavigationRef={staffNavigationRef}
          />
        )}
        {activeTab === "scores" && <PartListPanel {...props} />}
      </Tabs>
    </div>
  );
}
