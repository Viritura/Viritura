import type {
  DiagnosticCollector,
  EffectiveStaffMeter,
  GlobalMeasure,
  KeySignature,
  LayoutDefinition,
  LayoutSource,
  MnxDiagnostic,
  Part,
  Performer,
  ScoreDefinition,
  TimeSignature,
} from "@viritura/core";
import type { Rational, TimedSequence } from "./rhythm";

export interface MusicXmlExportOptions {
  /** Export one declared score/part view. Omission exports all instruments. */
  scoreIndex?: number;
  diagnostics?: DiagnosticCollector;
}

export interface MusicXmlExportResult {
  xml: string;
  diagnostics: readonly MnxDiagnostic[];
}

export interface MxlExportResult {
  bytes: Uint8Array;
  diagnostics: readonly MnxDiagnostic[];
}

export interface ExportPart {
  /** The exported content: the source part, or a switching performer's parts combined bar by bar. */
  part: Part;
  /** The source parts this MusicXML part plays: one, or a switching performer's selected parts. */
  members: Part[];
  /** The switching performer whose parts share this MusicXML part. */
  performer?: Performer;
  sourceIndex: number;
  xmlId: string;
  sources: LayoutSource[];
  nameVisible: boolean;
  abbreviationVisible: boolean;
  /** Original staff number to MusicXML staff number. */
  staves: Map<number, number>;
}

export interface ExportSelection {
  parts: ExportPart[];
  definition?: ScoreDefinition;
  layout?: LayoutDefinition;
  useWritten: boolean;
}

export interface ExportSequence extends TimedSequence {
  voice: string;
  sourceStaff: number;
  staff: number;
}

interface MeasurePlan {
  global: GlobalMeasure;
  time: TimeSignature;
  key: KeySignature;
  duration: Rational;
  sequences: ExportSequence[];
  staffMeters: Map<number, EffectiveStaffMeter>;
}

/** A switching performer picking up another of its exported parts. */
export interface PlanInstrumentChange {
  measureIndex: number;
  position: [number, number];
  previous: Part;
  part: Part;
}

/** One `<score-instrument>`: a pitched part or one percussion kit component. */
export interface XmlInstrument {
  id: string;
  name: string;
  part: Part;
  kitComponent?: string;
  sound?: string;
  program?: number;
  unpitched?: number;
}

export interface PartPlan {
  selection: ExportPart;
  /** The selected part before measure repeats are expanded. */
  sourcePart: Part;
  measures: MeasurePlan[];
  initialPart: Part;
  instrumentChanges: PlanInstrumentChange[];
  instruments: XmlInstrument[];
}
