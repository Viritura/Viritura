import type { ComponentProps, ReactNode } from "react";
import { PlaybackProvider } from "@viritura/playback";
import { cachePlaybackInBackground } from "../../pwa";
import { useDocumentStore } from "../../store/DocumentContext";
import { useMixerDocumentSync } from "../../store/mixerPersistence";
import { MixerSyncBridge } from "../MixerSyncBridge";

interface DocumentPlaybackProviderProps extends Omit<ComponentProps<typeof PlaybackProvider>, "score" | "children"> {
  children: ReactNode;
}

export function DocumentPlaybackProvider({ children, ...props }: DocumentPlaybackProviderProps) {
  const score = useDocumentStore((state) => state.workingScore);
  const fileName = useDocumentStore((state) => state.fileName);
  return (
    <PlaybackProvider
      {...props}
      score={score}
      accompanimentSeed={fileName}
      onSoundfontLoaded={props.soundfontLoader ? undefined : cachePlaybackInBackground}
    >
      <DocumentMixerBridge />
      {children}
    </PlaybackProvider>
  );
}

function DocumentMixerBridge() {
  useMixerDocumentSync();
  const score = useDocumentStore((state) => state.workingScore);
  return <MixerSyncBridge score={score} />;
}
