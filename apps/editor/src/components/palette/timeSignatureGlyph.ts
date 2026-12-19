import type { TimeSignature } from "@viritura/core";
import { SMUFL } from "@viritura/notation-controls";

export function symbolicTimeSignatureGlyph(display: TimeSignature["display"]): string | null {
  if (display === "common") return SMUFL.timeSigCommon;
  if (display === "cut") return SMUFL.timeSigCut;
  if (display === "senzaMisura") return SMUFL.timeSigOpenPenderecki;
  return null;
}
