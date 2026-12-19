import type { Report } from "./report";

export interface AnalysisRequest {
  revision: number;
  source: string;
}

export type AnalysisResponse =
  { revision: number; kind: "report"; report: Report } | { revision: number; kind: "error"; message: string };
