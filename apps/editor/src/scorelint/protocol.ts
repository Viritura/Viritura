import type { ProposalSet } from "./proposals";
import type { Report } from "./report";
import type { RuleInfo } from "./ruleCatalog";

export interface AnalysisRequest {
  revision: number;
  kind: "analyze" | "propose";
  source: string;
  configJson: string;
}

export type AnalysisResponse =
  /** `rules` is absent when the Scorelint package predates `describeRules`. */
  | { revision: number; kind: "report"; report: Report; rules?: RuleInfo[] }
  | { revision: number; kind: "proposals"; proposals: ProposalSet | null }
  | { revision: number; kind: "error"; message: string };
