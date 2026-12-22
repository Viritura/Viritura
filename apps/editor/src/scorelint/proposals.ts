import type { Finding, Severity, SourceLocation } from "./report";

export type PatchOperation = { op: "add" | "replace"; path: string; value: unknown } | { op: "remove"; path: string };

export interface FixProposal {
  id: string;
  ruleId: string;
  severity: Severity;
  message: string;
  description: string;
  location: SourceLocation;
  patch: PatchOperation[];
}

export interface ProposalSet {
  sha256: string;
  proposals: FixProposal[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOperation(value: unknown): value is PatchOperation {
  if (!isRecord(value) || typeof value.path !== "string" || !value.path.startsWith("/")) return false;
  if (value.op === "remove") return true;
  return (value.op === "add" || value.op === "replace") && Object.hasOwn(value, "value");
}

function isProposal(value: unknown): value is FixProposal {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.ruleId === "string" &&
    (value.severity === "info" || value.severity === "warning" || value.severity === "error") &&
    typeof value.message === "string" &&
    typeof value.description === "string" &&
    isRecord(value.location) &&
    typeof value.location.selector === "string" &&
    Array.isArray(value.patch) &&
    value.patch.length > 0 &&
    value.patch.every(isOperation)
  );
}

/** Parse a Scorelint MNX fix proposal set (`docs/fix-proposals.md`, schema version 1). */
export function parseProposalSet(json: string): ProposalSet {
  const value: unknown = JSON.parse(json);
  if (
    !isRecord(value) ||
    value.schemaVersion !== 1 ||
    value.kind !== "scorelint-fix-proposals" ||
    !isRecord(value.source) ||
    value.source.format !== "mnx" ||
    typeof value.source.sha256 !== "string" ||
    !Array.isArray(value.proposals) ||
    !value.proposals.every(isProposal)
  ) {
    throw new Error("Scorelint returned an unsupported fix proposal set.");
  }
  return { sha256: value.source.sha256, proposals: value.proposals };
}

function findingKey({
  ruleId,
  severity,
  location,
  message,
}: Pick<Finding, "ruleId" | "severity" | "location" | "message">): string {
  return JSON.stringify([ruleId, severity, location.selector, message]);
}

/** Measure beams and existing voices' content: the parts of a measure a fix can rewrite as one edit. */
const APPLICABLE_PATH =
  /^\/parts\/(0|[1-9]\d*)\/measures\/(0|[1-9]\d*)\/(beams(\/.*)?|sequences\/(0|[1-9]\d*)\/content(\/.*)?)$/;

/**
 * Whether Viritura can apply a proposal: it may change measure beams and the
 * content of existing voices only. Fixes that add voices or touch other fields
 * are left out, so they never block a batch of fixes that can be applied.
 */
export function isApplicableProposal(proposal: FixProposal): boolean {
  return proposal.patch.every(({ path }) => APPLICABLE_PATH.test(path));
}

/**
 * Proposals in the order Scorelint listed them. Patches address array indices
 * in reverse document order, so any subset must be applied in this order.
 */
export function inProposalOrder(subset: readonly FixProposal[], order: readonly FixProposal[]): FixProposal[] {
  const rank = new Map(order.map((proposal, index) => [proposal, index]));
  return subset.toSorted((left, right) => (rank.get(left) ?? Infinity) - (rank.get(right) ?? Infinity));
}

/** Pair each finding with the applicable proposal Scorelint made for the same rule, severity, target and message. */
export function proposalsByFinding(
  findings: readonly Finding[],
  proposals: readonly FixProposal[],
): Map<Finding, FixProposal> {
  const byKey = new Map(proposals.filter(isApplicableProposal).map((proposal) => [findingKey(proposal), proposal]));
  const result = new Map<Finding, FixProposal>();
  for (const finding of findings) {
    const proposal = byKey.get(findingKey(finding));
    if (proposal) result.set(finding, proposal);
  }
  return result;
}
