import { useCallback, useMemo, useState, type ReactNode } from "react";
import { CascadingMenu, Collapsible, PanelScrollArea, PanelSearchHeader } from "@viritura/ui";
import { useDocumentStore, useDocumentStoreApi } from "../../../../store/DocumentContext";
import { ConfirmationDialog } from "../../../ConfirmationDialog";
import { categoryReset, type HouseStyleCategory } from "./categoryReset";

import { TextStylesPanel } from "./TextStylesPanel";
import { TimeSignatureAppearance } from "./TimeSignatureAppearance";
import { PageTurnsPanel } from "./PageTurnsPanel";
import { ChordSymbolsPanel } from "./ChordSymbolsPanel";
import { InstrumentChangesPanel } from "./InstrumentChangesPanel";
import { InstrumentLabelsPanel } from "./InstrumentLabelsPanel";
import { BarNumbersPanel } from "./BarNumbersPanel";
import type { ProfileScope } from "../../../../engraveStyle";
import styles from "./HouseStylePanel.module.css";

interface CategoryContext {
  pageScope: ProfileScope;
  pageSection: ReactNode;
}

interface CategoryDefinition {
  id: HouseStyleCategory;
  title: string;
  keywords: string;
  render: (context: CategoryContext) => ReactNode;
}

const CATEGORIES: readonly CategoryDefinition[] = [
  {
    id: "bar-numbers",
    title: "Bar Numbers",
    keywords: "bar measure numbers every system layout font size bold italic box circle above below grand staff",
    render: () => <BarNumbersPanel scope="document" />,
  },
  {
    id: "chord-symbols",
    title: "Chord Symbols",
    keywords:
      "chord harmony jazz root uppercase lowercase major minor diminished half diminished augmented superscript extension",
    render: () => <ChordSymbolsPanel />,
  },
  {
    id: "instrument-changes",
    title: "Instrument Changes",
    keywords: "instrument transposition tuning change label advance reminder show hide visibility",
    render: () => <InstrumentChangesPanel />,
  },
  {
    id: "instrument-labels",
    title: "Instrument Labels",
    keywords: "instrument names labels abbreviations short full hidden first system later systems staff part score",
    render: ({ pageScope }) => <InstrumentLabelsPanel role={pageScope.role} />,
  },
  {
    id: "page",
    title: "Page Layout",
    keywords: "page size paper orientation portrait landscape staff size rastral margins profile score part",
    render: ({ pageSection }) => pageSection,
  },
  {
    id: "page-turns",
    title: "Page Turns",
    keywords:
      "page turn pagination physical rest seconds comfortable volti subito vs density fill partial blank title recto verso tempo weight sparse time marking",
    render: ({ pageScope }) => <PageTurnsPanel scope={pageScope} />,
  },
  {
    id: "text-styles",
    title: "Text Styles",
    keywords:
      "text font typography title subtitle composer lyricist arranger label page tempo pedal copyright size bold italic color align",
    render: () => <TextStylesPanel />,
  },
  {
    id: "time-signatures",
    title: "Time Signatures",
    keywords: "time signature meter numerator denominator film score distribution staff position scale large",
    render: () => <TimeSignatureAppearance />,
  },
];

const DEFAULT_OPEN: Record<HouseStyleCategory, boolean> = {
  page: false,
  "time-signatures": false,
  "chord-symbols": false,
  "page-turns": false,
  "text-styles": false,
  "instrument-changes": false,
  "instrument-labels": false,
  "bar-numbers": false,
};

interface HouseStylePanelProps {
  /** Profile whose page setup and page turns are edited. */
  pageScope: ProfileScope;
  /** Page fields for `pageScope`, rendered in the Page Layout section. */
  pageSection: ReactNode;
}

/** Searchable score-wide engraving controls with the live canvas beside them. */
export function HouseStylePanel({ pageScope, pageSection }: HouseStylePanelProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [openMap, setOpenMap] = useState(DEFAULT_OPEN);
  const [confirming, setConfirming] = useState<CategoryDefinition | null>(null);
  const score = useDocumentStore((state) => state.workingScore ?? state.score);
  const store = useDocumentStoreApi();
  const terms = useMemo(() => searchQuery.toLowerCase().split(/\s+/).filter(Boolean), [searchQuery]);
  const visibleCategories = useMemo(
    () =>
      CATEGORIES.filter((category) => {
        if (terms.length === 0) return true;
        const haystack = `${category.title} ${category.keywords}`.toLowerCase();
        return terms.every((term) => haystack.includes(term));
      }),
    [terms],
  );
  const searching = terms.length > 0;
  const anyOpen = visibleCategories.some((category) => searching || openMap[category.id]);

  const handleToggleAll = useCallback(() => {
    const nextOpen = !anyOpen;
    setOpenMap((current) => ({
      ...current,
      ...Object.fromEntries(visibleCategories.map((category) => [category.id, nextOpen])),
    }));
  }, [anyOpen, visibleCategories]);

  return (
    <aside className={styles.root} data-testid="house-style-panel">
      <PanelSearchHeader
        value={searchQuery}
        onValueChange={setSearchQuery}
        placeholder="Search house style..."
        searchLabel="Search house style"
        anyOpen={anyOpen}
        onToggleAll={handleToggleAll}
        toggleLabel={anyOpen ? "Collapse all House Style sections" : "Expand all House Style sections"}
        toggleDisabled={searching || visibleCategories.length === 0}
      />
      <PanelScrollArea className={styles.body}>
        {visibleCategories.map((category) => (
          <Collapsible
            key={category.id}
            title={category.title}
            open={searching || openMap[category.id]}
            onOpenChange={(open) => setOpenMap((current) => ({ ...current, [category.id]: open }))}
            actions={
              <CascadingMenu
                ariaLabel={`${category.title} actions`}
                label="Actions"
                items={[
                  {
                    id: "reset",
                    label: "Reset to defaults",
                    disabled: !score || !categoryReset(category.id).isCustom(score, pageScope),
                    onSelect: () => setConfirming(category),
                  },
                ]}
                triggerSize="sm"
                triggerVariant="overflow"
              />
            }
          >
            {category.render({ pageScope, pageSection })}
          </Collapsible>
        ))}
        {visibleCategories.length === 0 && (
          <p className={styles.noResults}>No House Style controls match “{searchQuery}”.</p>
        )}
      </PanelScrollArea>
      <ConfirmationDialog
        open={confirming !== null}
        title={`Reset ${confirming?.title.toLowerCase() ?? ""} to defaults?`}
        message={
          confirming && score
            ? `This restores Viritura's default ${confirming.title.toLowerCase()} settings for ${categoryReset(confirming.id).target(score, pageScope)}.`
            : ""
        }
        confirmLabel="Reset"
        onConfirm={() => {
          const category = confirming;
          setConfirming(null);
          const state = store.getState();
          const current = state.workingScore ?? state.score;
          if (category && current) state.updateScore(categoryReset(category.id).reset(current, pageScope));
        }}
        onCancel={() => setConfirming(null)}
      />
    </aside>
  );
}
