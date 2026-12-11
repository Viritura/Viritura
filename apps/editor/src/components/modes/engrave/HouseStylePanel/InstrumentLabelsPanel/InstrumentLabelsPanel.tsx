import type { CSSProperties } from "react";
import { houseInstrumentNameDisplay, type InstrumentNameDisplaySettings, type PageSetupRole } from "@viritura/core";
import { FormField, Select, type SelectOption } from "@viritura/ui";
import { toast } from "sonner";
import { useDocumentStore, useDocumentStoreApi } from "../../../../../store/DocumentContext";
import {
  setHouseInstrumentNameDisplay,
  type InstrumentNameDisplayPolicy,
} from "../../../../parts/instrumentNameDisplay";

const OPTIONS: readonly SelectOption[] = [
  { value: "full", label: "Full" },
  { value: "short", label: "Short" },
  { value: "hidden", label: "Hidden" },
];

const ROOT_STYLE: CSSProperties = { display: "flex", flexDirection: "column", gap: "var(--space-2)" };
const DESCRIPTION_STYLE: CSSProperties = {
  margin: 0,
  color: "var(--text-muted)",
  fontSize: "var(--type-eyebrow-size)",
  lineHeight: 1.45,
};

interface InstrumentLabelsPanelProps {
  /** Role of the house-style profile being edited. */
  role: PageSetupRole;
}

/** House-style instrument labels for every score or part layout that does not override them. */
export function InstrumentLabelsPanel({ role }: InstrumentLabelsPanelProps) {
  const score = useDocumentStore((state) => state.workingScore ?? state.score);
  const store = useDocumentStoreApi();
  const values = houseInstrumentNameDisplay(score, role);
  const noun = role === "part" ? "parts" : "scores";

  function update(key: keyof InstrumentNameDisplaySettings, policy: InstrumentNameDisplayPolicy) {
    const document = store.getState();
    const current = document.workingScore ?? document.score;
    if (!current) {
      toast.error("Open a score before changing its house style.");
      return;
    }
    const settings = { ...houseInstrumentNameDisplay(current, role), [key]: policy };
    document.updateScore(setHouseInstrumentNameDisplay(current, role, settings));
  }

  return (
    <div style={ROOT_STYLE}>
      <FormField label="First system" horizontal>
        <Select
          aria-label={`First system instrument labels for ${noun}`}
          value={values.firstSystem}
          options={OPTIONS}
          onValueChange={(next) => update("firstSystem", next as InstrumentNameDisplayPolicy)}
        />
      </FormField>
      <FormField label="Later systems" horizontal>
        <Select
          aria-label={`Later systems instrument labels for ${noun}`}
          value={values.subsequentSystems}
          options={OPTIONS}
          onValueChange={(next) => update("subsequentSystems", next as InstrumentNameDisplayPolicy)}
        />
      </FormField>
      <p style={DESCRIPTION_STYLE}>
        Applies to all {noun} in this project. To override it for one layout, open Instrument Labels in the Layout tab.
      </p>
    </div>
  );
}
