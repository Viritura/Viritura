import { useEffect } from "react";
import type { VstInstrumentProfile } from "@viritura/instrument-profiles";
import { loadInstrumentProfiles, useInstrumentProfileStore } from "./instrumentProfileStore";

/**
 * The user's configured VST instrument profiles, loading the persisted set on first use so
 * profile pickers work without opening Settings first.
 */
export function useInstrumentProfiles(): readonly VstInstrumentProfile[] {
  const profiles = useInstrumentProfileStore((state) => state.profiles);
  const loaded = useInstrumentProfileStore((state) => state.loaded);

  useEffect(() => {
    if (!loaded) void loadInstrumentProfiles();
  }, [loaded]);

  return profiles;
}
