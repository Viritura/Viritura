export type Severity = "error" | "warning" | "info";
export type CoverageStatus = "checked" | "partial" | "notChecked" | "disabled";

export interface SourceLocation {
  selector: string;
  partId?: string;
  measure?: string;
  measureIndex?: number;
  staff?: number;
  voice?: string;
  elementId?: string;
}

export interface Finding {
  ruleId: string;
  severity: Severity;
  message: string;
  location: SourceLocation;
  assumptions?: string[];
  evidence?: string[];
  excerpt?: string;
}

export interface Coverage {
  ruleId: string;
  status: CoverageStatus;
  reasons?: string[];
}

export interface Limitation {
  message: string;
  partId?: string;
}

export interface Report {
  schemaVersion: 1;
  sourceFormat: "mnx";
  findings: Finding[];
  coverage: Coverage[];
  limitations: Limitation[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalText(value: unknown): boolean {
  return value === undefined || typeof value === "string";
}

function optionalIndex(value: unknown): boolean {
  return value === undefined || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
}

function textList(value: unknown): boolean {
  return value === undefined || (Array.isArray(value) && value.every((text) => typeof text === "string"));
}

function isLocation(value: unknown): value is SourceLocation {
  return (
    isRecord(value) &&
    typeof value.selector === "string" &&
    [value.partId, value.measure, value.voice, value.elementId].every(optionalText) &&
    [value.measureIndex, value.staff].every(optionalIndex)
  );
}

function isFinding(value: unknown): value is Finding {
  return (
    isRecord(value) &&
    typeof value.ruleId === "string" &&
    (value.severity === "info" || value.severity === "warning" || value.severity === "error") &&
    typeof value.message === "string" &&
    isLocation(value.location) &&
    optionalText(value.excerpt) &&
    [value.assumptions, value.evidence].every(textList)
  );
}

function isCoverage(value: unknown): value is Coverage {
  return (
    isRecord(value) &&
    typeof value.ruleId === "string" &&
    (value.status === "checked" ||
      value.status === "partial" ||
      value.status === "notChecked" ||
      value.status === "disabled") &&
    textList(value.reasons)
  );
}

function isLimitation(value: unknown): value is Limitation {
  return isRecord(value) && typeof value.message === "string" && optionalText(value.partId);
}

export function parseReport(json: string): Report {
  const value: unknown = JSON.parse(json);
  if (!isRecord(value) || value.schemaVersion !== 1 || value.sourceFormat !== "mnx") {
    throw new Error("Scorelint returned an unsupported MNX report.");
  }
  const { findings, coverage, limitations } = value;
  if (
    !Array.isArray(findings) ||
    !findings.every(isFinding) ||
    !Array.isArray(coverage) ||
    !coverage.every(isCoverage) ||
    !Array.isArray(limitations) ||
    !limitations.every(isLimitation)
  ) {
    throw new Error("Scorelint returned an invalid MNX report.");
  }
  return { schemaVersion: 1, sourceFormat: "mnx", findings, coverage, limitations };
}
