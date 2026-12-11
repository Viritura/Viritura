/** Translation of public layout options into engine calls, shared by main thread and worker. */

import { LayoutError, ParseError } from "./errors";
import type { LayoutOptions } from "./types";

export interface LayoutArgs {
  readonly json: string;
  readonly spatium: number;
  readonly pageWidth: number;
  readonly scoreIndex: number;
  readonly pageSetupJson: string | undefined;
}

export function mnxJson(mnx: string | object): string {
  if (typeof mnx === "string") return mnx;
  try {
    return JSON.stringify(mnx);
  } catch (err) {
    throw new ParseError(`MNX input is not JSON-serializable: ${messageOf(err)}`, "json", err);
  }
}

export function layoutArgs(mnx: string | object, opts: LayoutOptions): LayoutArgs {
  const spatium = opts.spatium ?? 7;
  if (!(spatium > 0)) throw new RangeError(`spatium must be positive, got ${spatium}`);
  const { pageSetup: setup, spacing } = opts;
  for (const [name, value, max] of [
    ["verticalJustifyThreshold", opts.verticalJustifyThreshold, 1],
    ["quarterNote", spacing?.quarterNote, Infinity],
    ["staves", spacing?.staves, Infinity],
    ["systems", spacing?.systems, Infinity],
    ["systemInkClearance", spacing?.systemInkClearance, Infinity],
    ["intraStaffClearance", spacing?.intraStaffClearance, Infinity],
  ] as const) {
    if (value !== undefined && (!Number.isFinite(value) || value < 0 || value > max)) {
      throw new RangeError(`${name} must be a finite number between 0 and ${max}, got ${value}`);
    }
  }
  return {
    json: mnxJson(mnx),
    spatium,
    pageWidth: opts.pageWidth,
    scoreIndex: opts.scoreIndex ?? 0,
    pageSetupJson:
      setup || spacing || opts.verticalJustifyThreshold !== undefined || opts.continuousVertical
        ? JSON.stringify({
            // The engine takes page geometry in staff spaces.
            ...(setup && {
              page_height: setup.height / spatium,
              page_margin_top: setup.margins.top / spatium,
              page_margin_right: setup.margins.right / spatium,
              page_margin_bottom: setup.margins.bottom / spatium,
              page_margin_left: setup.margins.left / spatium,
            }),
            vertical_justify_threshold: opts.verticalJustifyThreshold,
            continuous_vertical: opts.continuousVertical || undefined,
            quarter_note_space: spacing?.quarterNote,
            staff_spacing: spacing?.staves,
            system_spacing: spacing?.systems,
            system_ink_clearance: spacing?.systemInkClearance,
            intra_staff_clearance: spacing?.intraStaffClearance,
          })
        : undefined,
  };
}

export function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Classify a raw engine failure. The Rust engine reports errors as strings. */
export function layoutFailure(err: unknown): ParseError | LayoutError {
  if (err instanceof ParseError || err instanceof LayoutError) return err;
  const msg = messageOf(err);
  if (/parse|json|schema|missing field|expected|invalid type|unknown variant/i.test(msg)) {
    return new ParseError(`Failed to parse MNX: ${msg}`, "schema", err);
  }
  if (/out of memory|memory access|allocation/i.test(msg)) {
    return new LayoutError(`Layout failed: ${msg}`, "oom", err);
  }
  return new LayoutError(`Layout failed: ${msg}`, "wasm", err);
}
