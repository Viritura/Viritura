import { useCallback, useState } from "react";
import { Button, SettingsRow } from "@viritura/ui";
import { useDefaultReverbStore } from "./defaultReverbStore";
import { selectHostBridge } from "./profileHostBridge";
import { useDiscoveredPlugins } from "./useDiscovered";
import { SourcePickerDialog } from "./SourcePickerDialog";
import { FolderConfigDialog } from "./FolderConfigDialog";

function fileNameOf(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] ?? path;
}

/**
 * Desktop-only picker for the default reverb effect — the plugin used to seed a
 * fresh reverb FX chain (see `fxChainStore.ensureReverbSeeded`). Choosing one
 * here means new scores get a sensible reverb without hand-building the chain;
 * users who want something else edit the reverb chain on the mixer's FX page.
 */
export function DefaultReverbSettings() {
  const pluginName = useDefaultReverbStore((s) => s.pluginName);
  const setDefaultReverb = useDefaultReverbStore((s) => s.setDefaultReverb);
  const discovered = useDiscoveredPlugins();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [foldersOpen, setFoldersOpen] = useState(false);

  const pick = useCallback(
    (path: string) => {
      setDefaultReverb(path, fileNameOf(path));
      setPickerOpen(false);
    },
    [setDefaultReverb],
  );

  const browse = useCallback(async () => {
    setPickerOpen(false);
    const picked = await selectHostBridge().pickPlugin();
    if (picked) setDefaultReverb(picked.path, fileNameOf(picked.path));
  }, [setDefaultReverb]);

  return (
    <>
      <SettingsRow
        label="Default reverb"
        description="The plugin added when the mixer's reverb chain is empty."
        layout="stacked"
      >
        <div style={ROW_STYLE}>
          <span style={pluginName ? VALUE_STYLE : VALUE_UNSET_STYLE}>{pluginName ?? "None selected"}</span>
          <Button label="Choose" aria-label="Choose default reverb" size="sm" onClick={() => setPickerOpen(true)} />
          {pluginName ? (
            <Button
              label="Clear"
              aria-label="Clear default reverb"
              variant="ghost"
              size="sm"
              onClick={() => setDefaultReverb(null, null)}
            />
          ) : null}
        </div>
      </SettingsRow>

      <SourcePickerDialog
        open={pickerOpen}
        title="Choose default reverb"
        entries={discovered.entries}
        loading={discovered.loading}
        currentPath={undefined}
        emptyHint="No plugins found in your search folders. Use Browse to pick a file, or add folders."
        onPick={pick}
        onBrowse={() => void browse()}
        onConfigureFolders={() => {
          setPickerOpen(false);
          setFoldersOpen(true);
        }}
        onClose={() => setPickerOpen(false)}
      />
      <FolderConfigDialog open={foldersOpen} onClose={() => setFoldersOpen(false)} />
    </>
  );
}

const ROW_STYLE = { display: "flex", alignItems: "center", gap: 8, minWidth: 0 } as const;
const VALUE_STYLE = {
  flex: 1,
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
} as const;
const VALUE_UNSET_STYLE = { ...VALUE_STYLE, opacity: 0.6 } as const;
