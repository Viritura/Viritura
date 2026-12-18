import { ConverterLoading } from "./ConverterLoading";
import { UnsupportedFeaturesPanel } from "./UnsupportedFeaturesPanel";
import { DropZone, OptionsBar, PageHeader } from "./converterSections";

const noop = () => undefined;

/**
 * Static pre-hydration fallback. It renders the same sections as the hydrated
 * workbench so the page keeps its geometry when the island replaces it.
 */
export function ConverterStartup() {
  return (
    <div className="converter-route converter-startup" aria-busy="true">
      <div className="app-container">
        <PageHeader />
        <div className="converter-workbench">
          <div className="converter-startup-controls" inert>
            <DropZone dragOver={false} onClick={noop} onDrop={noop} onDragOver={noop} onDragLeave={noop} />
            <OptionsBar
              includeVendorExt={false}
              onToggleVendorExt={noop}
              discardStems={false}
              onToggleDiscardStems={noop}
              hideMetronome={false}
              onToggleHideMetronome={noop}
              staleCount={0}
              converting={false}
              onReconvertStale={noop}
            />
          </div>
          <ConverterLoading>Preparing the file picker</ConverterLoading>
        </div>
        <div inert>
          <UnsupportedFeaturesPanel />
        </div>
      </div>
    </div>
  );
}
