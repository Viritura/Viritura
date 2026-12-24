import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useProjectStore } from "../store/projectStore";
import { DEFAULT_CONFIG, readProjectConfig, saveRuleLevel, type ProjectConfig, type RuleLevel } from "./projectConfig";

type ConfigState = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; config: ProjectConfig };

interface LoadedConfig {
  folder: FileSystemDirectoryHandle;
  reload: number;
  state: ConfigState;
}

export type ProjectConfigControls = ReturnType<typeof useProjectConfig>;

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function useProjectConfig() {
  const folder = useProjectStore((state) => state.projectFolder);
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<LoadedConfig>();
  const savingFolder = useRef<FileSystemDirectoryHandle>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!folder) return;
    let active = true;
    function publish(state: ConfigState) {
      if (active && folder) setLoaded({ folder, reload, state });
    }
    void readProjectConfig(folder).then(
      (config) => publish({ kind: "ready", config }),
      (error: unknown) => publish({ kind: "error", message: `Could not read scorelint.json: ${errorText(error)}` }),
    );
    return () => {
      active = false;
    };
  }, [folder, reload]);

  const state: ConfigState = !folder
    ? { kind: "ready", config: DEFAULT_CONFIG }
    : loaded?.folder === folder && loaded.reload === reload
      ? loaded.state
      : { kind: "loading" };

  async function changeLevel(ruleId: string, level: RuleLevel) {
    if (
      !folder ||
      state.kind !== "ready" ||
      savingFolder.current ||
      useProjectStore.getState().projectFolder !== folder
    )
      return;
    savingFolder.current = folder;
    setSaving(true);
    try {
      const config = await saveRuleLevel(folder, state.config, ruleId, level);
      setLoaded((current) => (current === loaded ? { folder, reload, state: { kind: "ready", config } } : current));
    } catch (error) {
      toast.error(`Could not save scorelint.json: ${errorText(error)}`);
    } finally {
      savingFolder.current = null;
      setSaving(false);
    }
  }

  return {
    state,
    hasFolder: folder !== null,
    saving,
    changeLevel,
    reload: () => setReload((count) => count + 1),
  };
}
