import type { ProposalSet } from "./proposals";
import type { Report } from "./report";

export interface AnalysisRequest {
  revision: number;
  kind: "analyze" | "propose";
  source: string;
  configJson: string;
}

export type AnalysisResponse =
  | { revision: number; kind: "report"; report: Report }
  | { revision: number; kind: "proposals"; proposals: ProposalSet | null }
  | { revision: number; kind: "error"; message: string };
