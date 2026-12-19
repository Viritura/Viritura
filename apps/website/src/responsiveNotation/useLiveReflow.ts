import { useEffect, useState } from "react";
import type { Engine } from "@viritura/score-engine";
import { SCORE_ENGINE_ASSET_BASE_URL } from "../scoreEngineAssets";
import readerLayouts from "./readerLayouts.json";

const PX_PER_MM = 96 / 25.4;
const HORN_PART_URL = "/responsive-notation/horn-part.mnx";

interface Screen {
  readonly width: number;
  readonly height: number;
}

export interface Reflow {
  readonly src: string;
  readonly systemStarts: readonly number[];
}

let resources: Promise<{ engine: Engine; mnx: string }> | undefined;

function loadResources() {
  resources ??= Promise.all([
    import("@viritura/score-engine").then(({ loadEngine }) =>
      loadEngine({ assetBaseUrl: SCORE_ENGINE_ASSET_BASE_URL }),
    ),
    fetch(HORN_PART_URL).then((response) => {
      if (!response.ok) throw new Error(`Unable to load the horn part (${response.status})`);
      return response.text();
    }),
  ]).then(([engine, mnx]) => ({ engine, mnx }));
  resources.catch(() => (resources = undefined));
  return resources;
}

/** Engrave the horn part for one screen at a reader-chosen staff size, with the same setup as the generator. */
async function engrave({ width, height }: Screen, staffMm: number): Promise<Reflow> {
  const { engine, mnx } = await loadResources();
  const margin = width * readerLayouts.marginRatio;
  const displayList = engine.layout(mnx, {
    pageWidth: width,
    spatium: (staffMm / 4) * PX_PER_MM,
    continuousVertical: true,
    pageSetup: { height, margins: { top: margin, right: margin, bottom: margin, left: margin } },
  });
  const starts = new Map<number, number>();
  for (const { systemIndex, index } of engine.measures(displayList)) {
    starts.set(systemIndex, Math.min(starts.get(systemIndex) ?? index, index));
  }
  const svg = await engine.toSvg(displayList);
  return {
    src: URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })),
    systemStarts: [...starts.values()].sort((a, b) => a - b).map((start) => start + 1),
  };
}

/**
 * Reflow at a custom staff size. The default size uses the pre-engraved SVGs, so
 * the score engine loads only once the reader changes the staff size.
 */
export function useLiveReflow(screen: Screen, staffMm: number, defaultStaffMm: number) {
  const [live, setLive] = useState<(Reflow & { key: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = `${screen.width}x${screen.height}@${staffMm}`;
  const custom = staffMm !== defaultStaffMm;
  const { width, height } = screen;

  useEffect(() => {
    if (!custom) return;
    let active = true;
    let src: string | undefined;
    const timer = setTimeout(() => {
      engrave({ width, height }, staffMm).then(
        (reflow) => {
          src = reflow.src;
          if (active) {
            setLive({ ...reflow, key });
            setError(null);
          } else URL.revokeObjectURL(src);
        },
        (reason: unknown) => {
          if (active) setError(reason instanceof Error ? reason.message : String(reason));
        },
      );
    }, 120);
    return () => {
      active = false;
      clearTimeout(timer);
      if (src) setTimeout(() => URL.revokeObjectURL(src!), 1000);
    };
  }, [custom, key, width, height, staffMm]);

  if (!custom) return { reflow: null, pending: false, error: null };
  return { reflow: live, pending: live?.key !== key, error };
}
