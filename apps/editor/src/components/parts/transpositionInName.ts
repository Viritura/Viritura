import type { Part } from "@viritura/core";

export const TRANSPOSITION_IN_NAME_OPTIONS = [
  { value: "auto", label: "Automatic" },
  { value: "show", label: "Show" },
  { value: "hide", label: "Hide" },
] as const satisfies readonly { value: NonNullable<Part["transpositionInName"]>; label: string }[];
