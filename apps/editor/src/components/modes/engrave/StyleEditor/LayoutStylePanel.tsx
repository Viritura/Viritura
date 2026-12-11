import { useState, type ReactNode } from "react";
import type { Score } from "@viritura/core";
import { Button, Collapsible, FormField, Select } from "@viritura/ui";
import {
  assignLayoutProfile,
  clearLayoutOverrides,
  layoutOverrides,
  layoutProfileScope,
  profilesForRole,
  sameScope,
  scopeName,
  setLayoutRole,
  type PageScope,
  type ProfileScope,
} from "../../../../engraveStyle";
import { BarNumbersPanel } from "../HouseStylePanel/BarNumbersPanel";
import { PageTurnsPanel } from "../HouseStylePanel/PageTurnsPanel";
import { PageFieldRows } from "./PageFieldRows";
import { CopyPageSettingsDialog, OverridesReviewDialog } from "./StyleDialogs";
import { useStyleNavigation } from "./styleNavigation";
import styles from "./StyleEditor.module.css";

type Section = "page" | "bar-numbers" | "instrument-labels" | "page-turns" | "systems";

interface LayoutStylePanelProps {
  score: Score;
  scoreIndex: number;
  instrumentLabels?: ReactNode;
  /** Break and staff-hiding controls for this layout. */
  systems: ReactNode;
}

function profileValue(scope: ProfileScope): string {
  return scope.id === undefined ? `default:${scope.role}` : `named:${scope.role}:${scope.id}`;
}

/** Everything that shapes one score or part layout, with values inherited from its profile and the house style. */
export function LayoutStylePanel({ score, scoreIndex, instrumentLabels, systems }: LayoutStylePanelProps) {
  const nav = useStyleNavigation();
  const [open, setOpen] = useState<Record<Section, boolean>>({
    page: false,
    "bar-numbers": false,
    "instrument-labels": false,
    "page-turns": false,
    systems: false,
  });
  const [dialog, setDialog] = useState<"copy" | "review" | null>(null);
  const layout: PageScope = { kind: "layout", index: scoreIndex };
  const profile = layoutProfileScope(score, scoreIndex);
  const profiles = [...profilesForRole(score, "score"), ...profilesForRole(score, "part")];
  const overrides = layoutOverrides(score, scoreIndex);
  const name = scopeName(score, layout);
  const section = (id: Section, title: string, content: ReactNode) => (
    <Collapsible
      title={title}
      open={open[id]}
      onOpenChange={(next) => setOpen((current) => ({ ...current, [id]: next }))}
    >
      {content}
    </Collapsible>
  );

  return (
    <div className={styles.body} data-testid="layout-style-panel">
      <div className={styles.layoutHeader}>
        <div className={styles.row}>
          <FormField label="Layout profile">
            <Select
              aria-label="Layout profile"
              value={profileValue(profile)}
              options={profiles.map((entry) => ({
                value: profileValue(entry),
                label: `${scopeName(score, entry)}${entry.id ? ` (${entry.role === "part" ? "parts" : "scores"})` : ""}`,
              }))}
              onValueChange={(value) => {
                const next = profiles.find((entry) => profileValue(entry) === value);
                if (next && !sameScope(next, profile)) {
                  nav.transform(
                    (current) =>
                      assignLayoutProfile(
                        layoutProfileScope(current, scoreIndex).role === next.role
                          ? current
                          : setLayoutRole(current, scoreIndex, next.role),
                        scoreIndex,
                        next,
                      ),
                    `${name} now uses the ${scopeName(score, next)} profile.`,
                  );
                }
              }}
            />
          </FormField>
        </div>

        <div className={styles.summary}>
          <span>
            {overrides.total
              ? `${overrides.total} custom ${overrides.total === 1 ? "setting" : "settings"} on ${name}`
              : `${name} follows its profile and the house style`}
          </span>
          <span className={styles.summaryActions}>
            <Button size="sm" variant="ghost" onClick={() => setDialog("review")}>
              Review
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={!overrides.total}
              tooltip="Remove this layout's custom page, bar number, and instrument label settings. Breaks stay."
              onClick={() =>
                nav.transform(
                  (current) => clearLayoutOverrides(current, scoreIndex),
                  `${name} now follows its profile and the house style.`,
                )
              }
            >
              Reset
            </Button>
          </span>
        </div>
      </div>

      {section("bar-numbers", "Bar numbers", <BarNumbersPanel scope="layout" />)}
      {instrumentLabels && section("instrument-labels", "Instrument Labels", instrumentLabels)}
      {section(
        "page",
        "Page layout",
        <>
          <PageFieldRows score={score} scope={layout} />
          <div className={styles.sectionActions}>
            <Button
              size="sm"
              variant="ghost"
              disabled={(score.scores?.length ?? 0) < 2}
              onClick={() => setDialog("copy")}
            >
              Copy page settings to layouts
            </Button>
          </div>
        </>,
      )}
      {section("page-turns", "Page turns", <PageTurnsPanel scope={layout} />)}
      {section("systems", "Systems and breaks", systems)}

      {dialog === "copy" && (
        <CopyPageSettingsDialog score={score} nav={nav} sourceIndex={scoreIndex} onClose={() => setDialog(null)} />
      )}
      {dialog === "review" && <OverridesReviewDialog score={score} nav={nav} onClose={() => setDialog(null)} />}
    </div>
  );
}
