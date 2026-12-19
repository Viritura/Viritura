import { parseChordSymbolText, resolveChordSymbol } from "@viritura/core";
import { TextPopover, type TextPopoverNavigationCommand } from "@viritura/ui";

export interface ChordSymbolEntryPopoverProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onSubmit: (value: string) => void;
  /** Screen coordinates; the popover centers horizontally on them. */
  readonly position: { x: number; y: number };
  readonly initialValue?: string;
  /** Show that the entry is in concert pitch for a transposing instrument. */
  readonly concertPitch?: boolean;
  /** Commit and move to the next or previous target; return true to keep entering. */
  readonly onNavigate?: (value: string, command: TextPopoverNavigationCommand) => boolean;
}

function unsupportedChordPreview(value: string) {
  if (!value.trim()) return null;
  const resolution = resolveChordSymbol(parseChordSymbolText(value, { fraction: [0, 1] }));
  return resolution.status === "unsupported" ? <p role="status">{resolution.message}</p> : null;
}

/** Chord symbol text entry with live feedback for chords that cannot be read. */
export function ChordSymbolEntryPopover({
  open,
  onClose,
  onSubmit,
  position,
  initialValue,
  concertPitch = false,
  onNavigate,
}: ChordSymbolEntryPopoverProps) {
  return (
    <TextPopover
      open={open}
      onClose={onClose}
      onSubmit={onSubmit}
      position={position}
      title={concertPitch ? "Chord Symbol (Concert pitch)" : "Chord Symbol"}
      placeholder="e.g. C#m7, Bb7, C/E"
      initialValue={initialValue}
      spaceNavigation="measure"
      renderPreview={unsupportedChordPreview}
      onNavigate={onNavigate}
    />
  );
}
