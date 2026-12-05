import type { ActiveInstrumentState, Part } from "@viritura/core";
import { getCatalogInstrument, type CatalogInstrument } from "./InstrumentCatalog";

export interface InstrumentCatalogChange {
  beat: number;
  catalog?: CatalogInstrument;
}

export function catalogForState(part: Part, state: ActiveInstrumentState): CatalogInstrument | undefined {
  const instrumentId =
    state.instrumentKey !== undefined ? state.instrument?.instrumentId : part._x?.viritura?.instrumentId;
  return instrumentId ? getCatalogInstrument(instrumentId) : undefined;
}

export function catalogAtOnset(
  currentCatalog: CatalogInstrument | undefined,
  changes: readonly InstrumentCatalogChange[],
  onsetBeat: number,
): CatalogInstrument | undefined {
  let catalog = currentCatalog;
  for (const change of changes) {
    if (change.beat > onsetBeat + 1e-9) break;
    catalog = change.catalog;
  }
  return catalog;
}
