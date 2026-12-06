import type { PageSetup } from "@viritura/core";
import type { WriteViewMode as ViewMode } from "@viritura/ui";

/**
 * Reader-chosen view overrides. These belong to the reader's device, never to
 * the score: the publisher's page setup and house style stay untouched, and
 * the overrides are only applied to the on-screen layout.
 */
export interface ReaderViewSettings {
  /**
   * Responsive mode: page and spread views are sized to the visible canvas
   * instead of the publisher's paper, and the overrides below apply. While
   * off, the overrides are remembered but layout uses the publisher's setup.
   */
  readonly responsive: boolean;
  /** Staff height in mm (four staff spaces). Omitted keeps the publisher's staff size. */
  readonly staffSizeMm?: number;
  /** Minimum white space between systems, in staff spaces. Omitted keeps the engine default. */
  readonly systemSpacing?: number;
  /** Horizontal space allotted to a quarter note, in staff spaces. Omitted keeps the engine default. */
  readonly noteSpacing?: number;
}

export const DEFAULT_READER_VIEW_SETTINGS: ReaderViewSettings = { responsive: false };

/** Engine defaults shown by the controls while no override is set. */
export const ENGINE_SYSTEM_SPACING = 7;
export const ENGINE_NOTE_SPACING = 3.5;

export const READER_STAFF_SIZE_RANGE = { min: 3, max: 12, step: 0.25 } as const;
export const READER_SYSTEM_SPACING_RANGE = { min: 2, max: 20, step: 0.5 } as const;
export const READER_NOTE_SPACING_RANGE = { min: 2, max: 7, step: 0.1 } as const;

/** Engine spacing overrides carried alongside page geometry, in staff spaces. */
interface LayoutSpacingOverrides {
  readonly quarterNote?: number;
  readonly systems?: number;
}

/** Page setup handed to layout, optionally carrying reader spacing overrides. */
export interface LayoutPageSetup extends PageSetup {
  readonly spacing?: LayoutSpacingOverrides;
}

/** Reading surface in mm at the current zoom, excluding persistent panels but not transient controls. */
export interface ReaderPageArea {
  readonly widthMm: number;
  readonly heightMm: number;
}

const MIN_PAGE_MM = 40;
const MIN_MARGIN_MM = 3;
const MAX_MARGIN_MM = 12;
const MARGIN_FRACTION = 0.05;

/** Whether any staff or spacing override differs from the score and engine defaults. */
export function hasReaderOverrides(settings: ReaderViewSettings): boolean {
  return (
    settings.staffSizeMm !== undefined || settings.systemSpacing !== undefined || settings.noteSpacing !== undefined
  );
}

function floorTenth(value: number): number {
  return Math.floor(value * 10 + 1e-6) / 10;
}

function fitPageToArea(pageSetup: PageSetup, area: ReaderPageArea, viewMode: ViewMode): PageSetup {
  // Spreads show two pages side by side, so each page takes half the width.
  const pagesAcross = viewMode === "page" ? 1 : 2;
  const width = Math.max(MIN_PAGE_MM, floorTenth(area.widthMm / pagesAcross));
  const height = Math.max(MIN_PAGE_MM, floorTenth(area.heightMm));
  const margin = floorTenth(
    Math.min(MAX_MARGIN_MM, Math.max(MIN_MARGIN_MM, Math.min(width, height) * MARGIN_FRACTION)),
  );
  return {
    ...pageSetup,
    width,
    height,
    orientation: width > height ? "landscape" : "portrait",
    margins: { top: margin, right: margin, bottom: margin, left: margin },
  };
}

/**
 * Apply reader overrides to the publisher's page setup. Returns `undefined`
 * outside Responsive mode so layout keeps using the score's own setup.
 * `area` is ignored in Horizon, which never paginates.
 */
export function applyReaderView(
  base: PageSetup,
  settings: ReaderViewSettings,
  viewMode: ViewMode,
  area: ReaderPageArea | null,
): LayoutPageSetup | undefined {
  if (!settings.responsive) return undefined;
  let pageSetup: PageSetup =
    settings.staffSizeMm === undefined ? base : { ...base, spatiumMm: settings.staffSizeMm / 4 };
  if (area && viewMode !== "horizon") {
    pageSetup = fitPageToArea(pageSetup, area, viewMode);
  }
  const spacing: LayoutSpacingOverrides = {
    ...(settings.noteSpacing === undefined ? {} : { quarterNote: settings.noteSpacing }),
    ...(settings.systemSpacing === undefined ? {} : { systems: settings.systemSpacing }),
  };
  return Object.keys(spacing).length > 0 ? { ...pageSetup, spacing } : pageSetup;
}

function finiteInRange(value: unknown, range: { min: number; max: number }): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= range.min && value <= range.max
    ? value
    : undefined;
}

/** Validate untrusted persisted settings, dropping anything out of range. */
export function parseReaderViewSettings(raw: unknown): ReaderViewSettings {
  if (!raw || typeof raw !== "object") return DEFAULT_READER_VIEW_SETTINGS;
  const value = raw as Record<string, unknown>;
  const staffSizeMm = finiteInRange(value.staffSizeMm, READER_STAFF_SIZE_RANGE);
  const systemSpacing = finiteInRange(value.systemSpacing, READER_SYSTEM_SPACING_RANGE);
  const noteSpacing = finiteInRange(value.noteSpacing, READER_NOTE_SPACING_RANGE);
  return {
    responsive: value.responsive === true,
    ...(staffSizeMm === undefined ? {} : { staffSizeMm }),
    ...(systemSpacing === undefined ? {} : { systemSpacing }),
    ...(noteSpacing === undefined ? {} : { noteSpacing }),
  };
}
