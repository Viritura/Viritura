/* eslint-disable -- auto-generated; edit viritura-extensions.json + run pnpm gen:raw-viritura */
// AUTO-GENERATED FROM packages/format/schemas/viritura-extensions.json — DO NOT EDIT BY HAND.
// Regenerate with:  pnpm --filter @viritura/format gen:raw-viritura
// These are wire-shape types for `_x.viritura` payloads (1:1 with the
// extensions schema). The Rust counterpart lives at
// engine/viritura-engine/src/raw_viritura.rs.
export type paths = Record<string, never>;
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /** @description Viritura extensions on a full-measure rest. */
        "full-measure-rest-extensions": {
            /** @description A caesura attached to this rest at the end of the measure. */
            caesura?: {
                /** @enum {string} */
                shape?: "normal" | "thick" | "short" | "curved";
                /** @enum {integer} */
                marks?: 1 | 2;
            };
        };
        /** @description A rhythmic position within a measure, expressed as a fraction of the measure duration. */
        "rhythmic-position": {
            /** @description Fraction as [numerator, denominator]. E.g. [1, 4] = beat 2 in 4/4 time. */
            fraction: number[];
        };
        /** @description A rhythmic position that may reference a different measure (for cross-barline spans). */
        "measure-rhythmic-position": {
            /** @description ID of the target measure. */
            measure: string;
            position: components["schemas"]["rhythmic-position"];
        };
        /** @description Viritura semantic extensions on an MNX time signature. */
        "time-extensions": {
            /** @description Ordered beat-group lengths in units of the time signature denominator. Values must sum to time.count. */
            beatStructure?: number[];
            /** @description Explicit per-occurrence grouping-display override for this time signature. Forces the named mode regardless of the document's house style, subject only to the symbolic-display/single-group safety fallback. */
            groupingDisplay?: components["schemas"]["grouping-display"];
            /**
             * @description Engraves the denominator as its note value instead of a numeral.
             * @constant
             */
            display?: "note";
        };
        /**
         * @description How a meter's beat grouping is presented, independent of its semantic beatStructure. `standard` shows an ordinary numeric (or symbolic) meter. `additive` writes the numerator as its beat groups joined by `+` (e.g. `2+3+2` over `8`). `annotation` engraves the ordinary meter plus a generated grouping annotation (e.g. `2+3+2+2`) above it.
         * @enum {string}
         */
        "grouping-display": "standard" | "additive" | "annotation";
        /** @description A per-staff grouping-display occurrence override on a part measure. Targets one staff and forces that staff's meter to the named mode, affecting presentation only — never the semantic beatStructure. */
        "staff-grouping-display-override": {
            /** @description 1-based staff number within this part. */
            staff: number;
            /** @description Forced grouping-display mode for this staff's meter. */
            groupingDisplay: components["schemas"]["grouping-display"];
        };
        /** @description A staff-local meter distinct from the global (`global.measures[].time`) meter. Semantically identical in shape to a time signature, but never engraved on other staves and never establishes the score's barline duration by itself. */
        "staff-meter": {
            /** @description Numerator (beats per measure) of the staff-local meter. */
            count: number;
            /**
             * @description Denominator (beat unit) of the staff-local meter.
             * @enum {integer}
             */
            unit: 1 | 2 | 4 | 8 | 16 | 32 | 64 | 128;
            /** @description Ordered beat-group lengths in units of the staff-local meter's denominator. Values must sum to count. When omitted, Viritura resolves the conventional default structure for this count/unit, same as a global time signature. */
            beatStructure?: number[];
        };
        /**
         * @description How a staff-local meter's measure duration relates to the global measure it shares a barline with. `sharedDuration` requires the staff-local meter's measure duration to equal the global measure's duration exactly, so ordinary written note durations already line up — no scaling. `fitMeasure` maps one complete staff-local measure onto one complete global measure by a derived exact ratio (e.g. a local 6/8 measure of two dotted-quarter pulses onto a global 2/4 measure of two quarter-note pulses), so the staff's written durations are proportionally scaled for spacing and playback while the notated meter keeps its own conventional note values.
         * @enum {string}
         */
        "staff-meter-synchronization": "sharedDuration" | "fitMeasure";
        /** @description Establishes (or re-establishes) a staff-local synchronous meter from this part measure onward, until changed or reset. Barlines always remain synchronized with the global measure grid — this never authors an independent, non-aligning polymetric cycle. */
        "staff-meter-set": {
            /** @description 1-based staff number within this part. */
            staff: number;
            /** @description The staff-local meter to apply from this measure onward. */
            meter: components["schemas"]["staff-meter"];
            /** @description How this staff's measure duration relates to the global measure it shares a barline with. */
            synchronization: components["schemas"]["staff-meter-synchronization"];
        };
        /** @description Resets a staff back to following the global meter from this part measure onward, ending a prior staff-meter-set declaration for this staff. */
        "staff-meter-reset": {
            /** @description 1-based staff number within this part. */
            staff: number;
            /**
             * @description Always true. Marks this entry as a reset rather than a meter declaration.
             * @constant
             */
            useGlobal: true;
        };
        /** @description One per-staff synchronous meter declaration or reset for this part measure, effective from this measure onward until changed or reset again. A union: either sets a staff-local meter and its synchronization mode, or resets the staff back to the global meter. */
        "staff-meter-change": components["schemas"]["staff-meter-set"] | components["schemas"]["staff-meter-reset"];
        /** @description A rehearsal mark displayed above the staff (e.g. 'A', 'B', '1'). Typically rendered in a box or circle. */
        "rehearsal-mark": {
            text: components["schemas"]["text-content"];
            /**
             * @description Display style. Default: 'boxed'.
             * @enum {string}
             */
            style?: "boxed" | "circled" | "plain";
            /** @description Manual [dx, dy] offset in spatia (sp); +x right, +y up. */
            manualOffset?: components["schemas"]["sp-delta"];
            /** @description Whether automatic collision avoidance may re-flow this mark. Default/unset: true. */
            avoidCollisions?: boolean;
        };
        /** @description Viritura engraving placement extensions on a standard MNX dynamic-group object. */
        "dynamic-group-extensions": {
            /** @description Manual [dx, dy] offset in spatia (sp), applied after automatic placement. */
            manualOffset?: components["schemas"]["sp-delta"];
            /** @description Whether automatic collision avoidance may re-flow this dynamic group. Default/unset: true. */
            avoidCollisions?: boolean;
        };
        /** @description Explicit rhythm instruction, independent of the metronome beat unit. Omission means inherit; straight explicitly resets swing. */
        swing: {
            /** @constant */
            mode: "straight";
        } | {
            /** @constant */
            mode: "swing";
            /** @enum {string} */
            subdivision: "eighth" | "16th";
            /** @description Exact positive long:short ratio, not a percentage or a guessed source value. */
            ratio: number[];
        };
        /** @description Unified tempo marking. BPM and value occur together; BPM-free markings carry explicit swing or nonempty cosmetic text. */
        "tempo-instruction": {
            bpm?: number;
            value?: {
                /** @enum {string} */
                base: "duplexMaxima" | "maxima" | "longa" | "breve" | "whole" | "half" | "quarter" | "eighth" | "16th" | "32nd" | "64th" | "128th" | "256th" | "512th" | "1024th" | "2048th" | "4096th";
                dots?: number;
            };
            location?: {
                fraction: [
                    number,
                    number
                ];
            };
            swing?: components["schemas"]["swing"];
            /** @enum {integer} */
            clickSubdivision?: 0 | 1 | 2 | 3 | 4 | 5;
            clickGrouping?: components["schemas"]["click-grouping"];
            text?: components["schemas"]["text-content"];
            showMetronomeMark?: boolean;
            showText?: boolean;
            manualOffset?: components["schemas"]["sp-delta"];
            avoidCollisions?: boolean;
        } & (unknown | unknown | {
            text: unknown;
        });
        /** @description Viritura display and placement extensions on a standard MNX tempo object. */
        "tempo-extensions": {
            swing?: components["schemas"]["swing"];
            /** @enum {integer} */
            clickSubdivision?: 0 | 1 | 2 | 3 | 4 | 5;
            clickGrouping?: components["schemas"]["click-grouping"];
            text?: components["schemas"]["text-content"];
            showMetronomeMark?: boolean;
            showText?: boolean;
            manualOffset?: components["schemas"]["sp-delta"];
            avoidCollisions?: boolean;
        };
        /** @description Whole-bar pulse lengths in time-signature denominator divided by clickSubdivision units. */
        "click-grouping": number[];
        /** @description Viritura extensions on a standard MNX key-signature object. */
        "key-extensions": {
            /** @constant */
            atonal?: true;
        };
        /**
         * @description Piano pedal type.
         * @enum {string}
         */
        "pedal-type": "sustain" | "sostenuto" | "una-corda";
        /**
         * @description Pedal marking display style. 'text' shows Ped/*, 'bracket' shows a horizontal line with hooks.
         * @enum {string}
         */
        "pedal-line-style": "text" | "bracket";
        /** @description A piano pedal marking spanning from a position to an end position. */
        pedal: {
            type: components["schemas"]["pedal-type"];
            /** @description Start position within the measure. */
            position: components["schemas"]["rhythmic-position"];
            /** @description End position (may reference a different measure). */
            end: components["schemas"]["measure-rhythmic-position"];
            /** @description Display style. Default: 'text'. */
            style?: components["schemas"]["pedal-line-style"];
            /** @description Staff number (1-based). */
            staff?: number;
            /** @description Voice name. */
            voice?: string;
        };
        /**
         * @description Harmonic quality of a chord symbol.
         * @enum {string}
         */
        "chord-quality": "major" | "minor" | "dominant" | "diminished" | "augmented" | "half-diminished" | "minor-major" | "power" | "suspended2" | "suspended4" | "other";
        /** @description Root or bass note of a chord symbol. */
        "chord-root": {
            /**
             * @description Note letter name.
             * @enum {string}
             */
            step: "A" | "B" | "C" | "D" | "E" | "F" | "G";
            /** @description Chromatic alteration in semitones (-1 = flat, 1 = sharp). */
            alter?: number;
        };
        "fretboard-note": {
            string: number;
            fret: number;
            fingering?: string;
            /** @enum {string} */
            barre?: "start" | "stop";
        };
        "fretboard-first-fret": {
            fret: number;
            text?: string;
            /** @enum {string} */
            location?: "left" | "right";
        };
        /** @description Instrument-specific MusicXML-shaped chord frame. String 1 is the rightmost string. Omitted strings are unplayed; fret 0 is open. Geometry uses Viritura engraving defaults, not source page coordinates. */
        fretboard: {
            partId: string;
            frameStrings: number;
            frameFrets: number;
            firstFret?: components["schemas"]["fretboard-first-fret"];
            frameNotes: components["schemas"]["fretboard-note"][];
            unplayed?: string;
        };
        /** @description A score-wide harmony event on a global measure. Either a structured root or authored rawText is required; rawText may preserve malformed or unrecognized symbols and no-chord (NC) declarations without inventing a root. */
        "chord-symbol": {
            /** @description Rhythmic position within the measure. */
            position: components["schemas"]["rhythmic-position"];
            /** @description Structured root note, optional for raw authored symbols and no-chord declarations. When present, it must agree semantically with rawText. */
            root?: components["schemas"]["chord-root"];
            /** @description Original authored chord text, preserved verbatim even when structured fields are available. Rootless text preserves malformed or unrecognized symbols and NC. The semantic resolver checks agreement with any structured fields. */
            rawText?: string;
            quality?: components["schemas"]["chord-quality"];
            /** @description Authored quality spelling retained alongside the normalized quality. */
            kindText?: string;
            /** @description Bass note for slash chords (e.g. the 'E' in 'C/E'). */
            bass?: components["schemas"]["chord-root"];
            /**
             * @description Chord extension (6th, 7th, 9th, 11th, 13th).
             * @enum {integer}
             */
            extension?: 6 | 7 | 9 | 11 | 13;
            /** @description Visual override of the computed display text, not a semantic replacement. The semantic resolver rejects parseable contradictions or unsupported non-equivalent overrides. */
            textOverride?: string;
            /** @description At most one authored diagram per source part. Physical fingerings are independent of display transposition and chord playback. */
            fretboards?: components["schemas"]["fretboard"][];
            /** @description Whether the chord symbol is hidden: kept in the score (for example to drive playback) but not engraved. Corresponds to MusicXML print-object="no". Defaults to false. */
            hide?: boolean;
        };
        /** @description Score-wide chord-symbol engraving choices. */
        "chord-symbol-style": {
            /** @enum {string} */
            rootCase?: "uppercase" | "lowercaseMinor";
            /** @enum {string} */
            majorSeventh?: "triangle" | "maj" | "M";
            /** @enum {string} */
            minor?: "m" | "min" | "minus" | "none";
            /** @enum {string} */
            diminished?: "symbol" | "dim";
            /** @enum {string} */
            halfDiminished?: "symbol" | "minorFlatFive";
            /** @enum {string} */
            augmented?: "plus" | "aug";
            /** @enum {string} */
            extensions?: "superscript" | "baseline";
        };
        /**
         * @description Placement of a text expression relative to the staff. Default: 'below'.
         * @enum {string}
         */
        "expression-placement": "below" | "above";
        /** @description Optional playback instruction on system text. No timing or swing change is implied when absent. */
        "system-tempo": {
            bpm?: number;
            value?: components["schemas"]["tempo-instruction"]["value"];
            swing?: components["schemas"]["swing"];
            /** @enum {integer} */
            clickSubdivision?: 0 | 1 | 2 | 3 | 4 | 5;
            clickGrouping?: components["schemas"]["click-grouping"];
            showMetronomeMark?: boolean;
        } & (unknown | unknown | unknown);
        /** @description One globally owned music-relative instruction displayed once above or below the visible system in every score/part view. No staff/voice or page coordinates. */
        "system-text": {
            id: string;
            text: components["schemas"]["text-content"];
            tempo?: components["schemas"]["system-tempo"];
            showText?: boolean;
            frame?: components["schemas"]["staff-text-frame-presentation"];
            position: components["schemas"]["rhythmic-position"] & {
                fraction?: unknown;
            };
            placement?: components["schemas"]["expression-placement"];
            manualOffset?: components["schemas"]["sp-delta"];
            avoidCollisions?: boolean;
        };
        /** @description A wavy trill-extension line from this event to a target event. */
        "trill-extension": {
            /** @description ID of the event where the trill-extension line ends. */
            target: string;
            /**
             * @description Which rhythmic edge of the target event ends the line. Defaults to 'start'.
             * @enum {string}
             */
            targetEdge?: "start" | "end";
        };
        /** @description A trill marking on a note, optionally followed by a wavy extension line. */
        trill: {
            /**
             * @description Accidental on the auxiliary note: -1 = flat, 0 = natural, 1 = sharp.
             * @enum {integer}
             */
            accidental?: -1 | 0 | 1;
            /** @description Whether to display the initial trill symbol. Defaults to true; set false for an extension-only line. */
            showSymbol?: boolean;
            extension?: components["schemas"]["trill-extension"];
        };
        /**
         * @description Ornament type. Each maps to a SMuFL ornament glyph.
         * @enum {string}
         */
        "ornament-type": "turn" | "invertedTurn" | "mordent" | "invertedMordent" | "shortTrill" | "trillMordent" | "delayedTurn" | "schleifer";
        /** @description A fingering annotation on a note (digits 0–5). */
        fingering: {
            /** @description Finger number (0 = thumb/open, 1–5 = index through pinky). */
            finger: number;
        };
        /**
         * @description Glissando/portamento line style.
         * @enum {string}
         */
        "glissando-style": "straight" | "wavy";
        /**
         * @description Semantic kind of a glissando-family line.
         * @enum {string}
         */
        "glissando-kind": "glissando" | "portamento";
        /** @description A glissando or portamento connecting this event to a target event. */
        glissando: {
            /** @description ID of the target event. */
            target: string;
            /** @description Semantic kind. Default: 'glissando'. */
            kind?: components["schemas"]["glissando-kind"];
            /** @description Line style. Default: 'straight'. */
            style?: components["schemas"]["glissando-style"];
            /**
             * @description Playback interpolation. Omission means harp pedals for an active harp glissando, diatonic for other glissandos, and pitch-bend for portamento.
             * @enum {string}
             */
            playbackType?: "chromatic" | "diatonic" | "pitch-bend" | "harp-pedals";
            /** @description Optional text label (e.g. 'gliss.', 'port.'). */
            text?: string;
            /** @description Whether to display the text label. Default: true. */
            showText?: boolean;
        };
        /** @description Inline text formatting. Omitted fields inherit the owning text role's style. */
        "text-run-style": {
            /** @enum {string} */
            font?: "serif" | "sans-serif" | "monospace";
            /** @description Relative size as a multiple of the owning text role's resolved size (the CSS 'em' equivalent), not an absolute point size. Distinct from text-style.size, which counts staff spaces for a whole role. */
            size?: number;
            weight?: ("normal" | "bold") | number;
            /** @enum {string} */
            fontStyle?: "normal" | "italic" | "oblique";
            /** @description Line decorations applied together. A set rather than a single value, because both MusicXML and Finale treat underline, overline and strikethrough as independent. */
            decorations?: ("underline" | "overline" | "strikethrough")[];
            /** @enum {string} */
            enclosure?: "box" | "circle";
            color?: string;
        };
        "text-run": {
            text: string;
            style?: components["schemas"]["text-run-style"];
        };
        "glyph-run": {
            /** @description SMuFL glyph names, not private-use Unicode code points. */
            glyphs: string[];
            style?: components["schemas"]["text-run-style"];
            smuflStyle?: components["schemas"]["text-run-style"];
        };
        /** @description Ordered text and SMuFL glyph runs. Always an array: a bare string is not valid, so consumers never branch on representation. Legacy documents storing a plain string are widened to a single text run on read. */
        "text-content": (components["schemas"]["text-run"] | components["schemas"]["glyph-run"])[];
        /** @description Viritura presentation metadata on native MNX positioned text. */
        "positioned-text-extensions": {
            frame?: components["schemas"]["staff-text-frame-presentation"];
            pagePosition?: components["schemas"]["text-frame-page-position"];
            manualOffset?: components["schemas"]["sp-delta"];
            avoidCollisions?: boolean;
        };
        /** @description Viritura inline formatting on native MNX formatted-text chunks. */
        "text-chunk-extensions": {
            style?: components["schemas"]["text-run-style"];
            smuflStyle?: components["schemas"]["text-run-style"];
        };
        /** @description A [dx, dy] delta in spatia (sp) applied on top of an engine-computed point. */
        "sp-delta": number[];
        /** @description Per-handle bezier overrides for a slur. Each field is a [dx, dy] delta in spatia (sp) applied on top of the engine-computed point, so user edits compose with automatic collision avoidance. Used by engrave-mode handle drags. */
        "slur-shape": {
            /** @description Start endpoint delta. */
            p0?: components["schemas"]["sp-delta"];
            /** @description First control point delta. */
            p1?: components["schemas"]["sp-delta"];
            /** @description Second control point delta. */
            p2?: components["schemas"]["sp-delta"];
            /** @description End endpoint delta. */
            p3?: components["schemas"]["sp-delta"];
        };
        /** @description Viritura vendor extensions on an MNX slur object. */
        "slur-extensions": {
            shape?: components["schemas"]["slur-shape"];
        };
        /** @description Authored display text owned by one navigation marker. The owning marker remains authoritative for playback and navigation. */
        "marker-text": {
            /** @description Ordered authored text and SMuFL glyph runs. */
            content: components["schemas"]["text-content"];
            /**
             * @description Whether authored content precedes, follows, or replaces the marker's generated glyph or label.
             * @enum {string}
             */
            placement: "before" | "after" | "replace";
        };
        /** @description Authored text attached to navigation markers on the same global measure. Each entry requires its owning marker. */
        "marker-texts": {
            segno?: components["schemas"]["marker-text"];
            coda?: components["schemas"]["marker-text"];
            fine?: components["schemas"]["marker-text"];
            jump?: components["schemas"]["marker-text"];
        };
        /** @description A native tempo ramp over musical beats. Exactly one target is required: absolute quarter-note endBpm or endRatio times the starting tempo. An omitted curve means linear. Optional printed text is an independently engraved systemText entry referenced by systemTextId. */
        "gradual-tempo": {
            /** @description Start position within this measure. */
            position: components["schemas"]["rhythmic-position"];
            /** @description End position (may reference a later measure). */
            end: components["schemas"]["measure-rhythmic-position"];
            /** @description Quarter-note BPM reached at the end of the ramp. */
            endBpm?: number;
            /** @description Target multiplier of the tempo at the ramp start; 0.8 means 80%. */
            endRatio?: number;
            /** @enum {string} */
            curve?: "linear" | "early" | "late" | "smooth";
            /** @description Identity of the ramp's optional printed system text in this measure. */
            systemTextId?: string;
            /** @description Optional start BPM (quarter-note). Defaults to the tempo active at `position`. */
            startBpm?: number;
            /**
             * @description Optional classification. Cosmetic only; the BPM direction determines the audible behavior.
             * @enum {string}
             */
            kind?: "rit" | "accel";
        } & (unknown | unknown);
        "global-fermata": {
            id: string;
            position: components["schemas"]["rhythmic-position"];
            /** @default 2 */
            multiplier: number;
            /**
             * @default silent
             * @enum {string}
             */
            clickBehavior: "silent" | "keepClicking";
            /** @description Main-beat clicks at the resume tempo, fitted into the existing sustained span. Zero disables. */
            leadInBeats?: number;
        };
        /** @description Viritura vendor extensions on a global measure object. */
        "measure-global-extensions": {
            /** @description Time-anchored ensemble holds. Equal positions resolve to one shared fermata. */
            fermatas?: components["schemas"]["global-fermata"][];
            /** @description Unified ordered tempo collection when any marking has no BPM. Mutually exclusive with standard measure tempos; prevents fabricated BPM resets. */
            tempos?: components["schemas"]["tempo-instruction"][];
            rehearsalMark?: components["schemas"]["rehearsal-mark"];
            markerText?: components["schemas"]["marker-texts"];
            /** @description Shared music-relative text displayed once per score/part view, independent of hidden or condensed source staves. */
            systemText?: components["schemas"]["system-text"][];
            gradualTempo?: components["schemas"]["gradual-tempo"];
            /** @description Score-wide harmony events at rhythmic positions in this measure. */
            chordSymbols?: components["schemas"]["chord-symbol"][];
            /**
             * @description Marks this measure as open meter without adding a nonstandard value to MNX time.display.
             * @constant
             */
            senzaMisura?: true;
        };
        /**
         * @description Double-action harp pedal position: flat (-1), natural (0), or sharp (1).
         * @enum {integer}
         */
        "harp-pedal-alter": -1 | 0 | 1;
        "harp-pedal-tuning": {
            D: components["schemas"]["harp-pedal-alter"];
            C: components["schemas"]["harp-pedal-alter"];
            B: components["schemas"]["harp-pedal-alter"];
            E: components["schemas"]["harp-pedal-alter"];
            F: components["schemas"]["harp-pedal-alter"];
            G: components["schemas"]["harp-pedal-alter"];
            A: components["schemas"]["harp-pedal-alter"];
        };
        /** @description A full seven-pedal snapshot applying to the entire part from its rhythmic position onward. Staff controls diagram placement only. */
        "harp-pedal-setting": {
            id: string;
            /** @description A non-negative fraction with a strictly positive denominator; grace positions are not supported. */
            position: {
                fraction: number[];
            };
            tuning: components["schemas"]["harp-pedal-tuning"];
            /** @enum {string} */
            source?: "manual" | "calculated";
            staff?: number;
            /**
             * @description Diagram placement relative to the associated staff. Default/auto uses the inter-staff gap when available, otherwise below.
             * @enum {string}
             */
            placement?: "above" | "below" | "between" | "auto";
            manualOffset?: components["schemas"]["sp-delta"];
            avoidCollisions?: boolean;
            /**
             * @description How the setting is printed: a pedal diagram (default), all seven pedal names, or only the pedals that differ from the preceding setting in written order. Changes falls back to all names when there is no preceding setting or nothing differs.
             * @enum {string}
             */
            display?: "diagram" | "names" | "changes";
        };
        /** @description Viritura vendor extensions on a part measure object. */
        "part-measure-extensions": {
            /** @description Piano pedal markings. */
            pedals?: components["schemas"]["pedal"][];
            /** @description Part-wide double-action harp pedal snapshots, independent of piano pedal spans. */
            harpPedals?: components["schemas"]["harp-pedal-setting"][];
            /**
             * @description User-specified condensing mode override for this measure.
             * @enum {string}
             */
            condensingOverride?: "unison" | "solo1" | "solo2" | "amalgamate" | "divisi";
            /** @description Per-staff grouping-display occurrence overrides, presentation-only and taking precedence over the time signature's own occurrence override and the document house style. */
            groupingDisplayOverrides?: components["schemas"]["staff-grouping-display-override"][];
            /** @description Per-staff synchronous local meter changes/resets, effective from this measure onward until changed or reset. Each staff either follows the global meter (the default, no entry needed) or a declared staff-local meter that still shares the global barline grid (`sharedDuration` or `fitMeasure` synchronization). Non-aligning/independent polymeter is out of scope. */
            staffMeters?: components["schemas"]["staff-meter-change"][];
            /** @description Provisional mid-part instrument and/or transposition changes, effective from their position onward until the next change. Positions within one measure must be unique. */
            instrumentChanges?: components["schemas"]["instrument-change"][];
            /** @description Overrides for labels generated on shared staves this part owns in this measure. At most one entry per slot. */
            condensingLabels?: components["schemas"]["condensing-label-override"][];
        };
        /** @description Display override for a generated shared-staff label: an entry label such as 'a 2', '1.' or an instrument name, or a mid-measure unison label. */
        "condensing-label-override": {
            /**
             * @description entry: the label where the staff's condensing state changes; unison: the mid-measure 'a N' label where players join.
             * @enum {string}
             */
            slot: "entry" | "unison";
            /** @description Literal label text replacing the generated text. */
            text?: string;
            /** @description true hides the generated label. */
            hidden?: boolean;
        };
        /** @description Transposition of an instrument or instrument change. Same shape and meaning as MNX `part-transposition`: the interval from written to sounding pitch. */
        "instrument-transposition": {
            interval: {
                halfSteps: number;
                staffDistance: number;
            };
            keyFifthsFlipAt?: number;
            prefersWrittenPitches?: boolean;
        };
        /** @description One instrument a part can play (provisional model for mid-part instrument changes). Instrument = timbre and identity; transposition is how its notes are read and may be overridden by a transposition-only change. */
        "instrument-definition": {
            /** @description MusicXML standard sound ID (e.g. 'piccolo', 'horn'). */
            instrumentId: string;
            /** @description Full display name while this instrument is active (e.g. 'Piccolo'). Falls back to the part name. */
            name?: string;
            /** @description Abbreviated display name while this instrument is active (e.g. 'Picc.'). Falls back to the part short name. */
            shortName?: string;
            /** @description Default transposition while this instrument is active. Absent means concert pitch. For the initial instrument, it must match the MNX part transposition. */
            transposition?: components["schemas"]["instrument-transposition"];
            /** @description General-MIDI program fallback when the standard sound ID cannot be resolved. */
            midiProgram?: number;
            /** @description This instrument is a soloist rather than an ensemble section; independent of mixer solo. */
            solo?: boolean;
        };
        /** @description Display control for the printed change instruction (e.g. 'To Picc.', 'in E♭'). */
        "instrument-change-instruction": {
            /** @description Literal instruction text overriding the automatically derived text. */
            text?: string;
            /** @description Override house-style visibility: true hides, false shows, absent inherits. */
            hidden?: boolean;
        };
        /** @description A change of the active instrument, the active transposition, or both, from `position` onward. An instrument change without `transposition` resets to the new instrument's default transposition; a transposition-only change lasts until the next change. At least one of `instrument` or `transposition` is required. */
        "instrument-change": {
            /** @description Position within this measure. Absent means the start of the measure. */
            position?: components["schemas"]["rhythmic-position"];
            /** @description Key into the part's `_x.viritura.instruments`. */
            instrument?: string;
            /** @description Transposition from this point. Use a zero interval to return to concert pitch. */
            transposition?: components["schemas"]["instrument-transposition"];
            instruction?: components["schemas"]["instrument-change-instruction"];
            /** @description Independent advance reminder immediately after the last preceding sounding notehead. Absent or empty inherits house-style visibility with derived text; hidden true hides, hidden false shows. Omitted when no sounding anchor or no gap before the change. */
            reminder?: components["schemas"]["instrument-change-instruction"];
        };
        /** @description Links measure-local tuplet fragments into one logical tuplet spanning barlines. The same id and ratio must be used by contiguous fragments. */
        "tuplet-span": {
            /** @description Stable identity shared by every fragment of the logical tuplet. */
            id: string;
            /**
             * @description The fragment's position within the logical tuplet.
             * @enum {string}
             */
            type: "start" | "continue" | "stop";
        };
        /** @description Viritura extensions on an MNX tuplet object. */
        "tuplet-extensions": {
            span?: components["schemas"]["tuplet-span"];
        };
        /** @description Viritura editor bookkeeping on an MNX positioned-staff-config object. */
        "positioned-staff-config-extensions": {
            /**
             * @description Marks a restoration event generated after a bounded multi-bar staff-line edit so clearing that edit can remove only its synthetic boundary.
             * @constant
             */
            staffLineRangeRestore?: true;
        };
        /** @description Viritura vendor extensions on an event-markings object. */
        "event-markings-extensions": {
            /** @description Staccatissimo wedge articulation variant (SMuFL articStaccatissimoWedge). */
            staccatissimoWedge?: {
                /**
                 * @description Vertical placement relative to the staff.
                 * @enum {string}
                 */
                placement?: "above" | "below" | "auto";
            };
            trill?: components["schemas"]["trill"];
            /** @description Ornament markings (turn, mordent, etc.). */
            ornaments?: components["schemas"]["ornament-type"][];
            /** @description Fingering annotations. */
            fingerings?: components["schemas"]["fingering"][];
            arpeggio?: components["schemas"]["arpeggio"];
        };
        /** @description A rolled-chord (arpeggio) indication on a chord event: a wavy vertical line to the left of the chord. Created on MusicXML `<arpeggiate>` import and authored natively. */
        arpeggio: {
            /**
             * @description Roll direction. Omitted means the renderer's default (upward) arpeggio.
             * @enum {string}
             */
            direction?: "up" | "down" | "auto";
        };
        /** @description Viritura vendor extensions on an event object. */
        "event-extensions": {
            /** @description Glissando/portamento lines to target events. */
            glissandos?: components["schemas"]["glissando"][];
        };
        "fermata-extensions": {
            globalFermataId?: string;
            /** @description Preserves intentional local notation on import, including a local override of a projected global symbol. */
            localOnly?: boolean;
        };
        /** @description Viritura vendor extensions on an MNX kit-component object. */
        "kit-component-extensions": {
            /** @description GS drum-kit program (bank 128) that this component's `sound.midiNumber` should play on, overriding the percussion part's default kit. Lets a single percussion staff borrow a sound from another kit (e.g. a Tam-tam/Big Gong from the Ethnic kit, pgm 49) that the part's main kit lacks. The audio engine routes such hits to a dedicated drum channel loaded with this program. */
            drumKit?: number;
        };
        /** @description Presentation and realization of a slash notehead. */
        "notehead-extensions": {
            /**
             * @description Free comping hides stems and generates accompaniment within the written duration. Written rhythm retains stems and realizes the chord at the written attack. Omission means written rhythm.
             * @enum {string}
             */
            slashNotation?: "free" | "rhythm";
        };
        /** @description Viritura vendor extensions on an MNX note object (the `_x.viritura` dict on a pitched note). */
        "note-extensions": Record<string, never>;
        /** @description A 2D position on the concert-hall stage, in meters. X runs left (negative) to right (positive); Y runs from the audience (negative) toward backstage (positive). */
        "stage-position": {
            /** @description Horizontal position in meters (left negative, right positive). */
            x: number;
            /** @description Depth position in meters (audience negative, backstage positive). */
            y: number;
        };
        /** @description Viritura vendor extensions on an MNX part object (the `_x.viritura` dict on a part). Carries instrument identity so the editor and audio engine can resolve a part to a stable instrument without fuzzy name matching, plus its spatial-audio stage placement. */
        "part-extensions": {
            /** @description MusicXML standard sound ID identifying the part's instrument (e.g. 'wind.flutes.flute', 'wind.reed.clarinet.bflat'). With `instruments`, this is the initial instrument's ID. */
            instrumentId?: string;
            /** @description Provisional: instruments this part can switch between, keyed by a document-local key referenced by `initialInstrument` and part-measure `instrumentChanges`. */
            instruments?: {
                [key: string]: components["schemas"]["instrument-definition"];
            };
            /** @description Key into `instruments` for the instrument active at the start of the part. Required when `instruments` is present. */
            initialInstrument?: string;
            /** @description General-MIDI program (0..127). Used directly by the audio engine. */
            midiProgram?: number;
            /** @description The part's instrument is a soloist rather than an ensemble section; independent of mixer solo. With instruments, use the active instrument definition instead. */
            solo?: boolean;
            /** @description Instrument family for spatial placement / catalog routing. */
            family?: string;
            /** @description Spatial-audio stage position in concert-hall meters, persisted from Play mode so a user's instrument arrangement survives reload. */
            spatial?: components["schemas"]["stage-position"];
            /**
             * @description Source-part display policy for the score-wide harmony track. Unset or auto uses automatic placement; show or hide explicitly controls this part. This is not a layout-staff or per-chord switch.
             * @enum {string}
             */
            chordSymbolVisibility?: "auto" | "show" | "hide";
            /**
             * @description Whether the part's automatic instrument name states its key (e.g. 'Trumpet in C'). Unset or auto follows instrument convention from the active `instrumentId`: instruments built in several keys (clarinet, trumpet, horn, cornet) always state it; other recognized instruments omit only their usual key and state any different key, including C. Defaults depend on subtype (e.g. alto saxophone in E-flat, tenor saxophone in B-flat, alto flute in G), ignoring octave differences. Unknown instruments state the key only when transposing. show always states the key, including 'in C'; hide never does.
             * @enum {string}
             */
            transpositionInName?: "auto" | "show" | "hide";
        };
        /** @description Viritura extensions on a standard MNX system-layout object. */
        "system-layout-extensions": {
            /** @constant */
            derived?: true;
        };
        /** @description Viritura engraving properties on a layout group. */
        "layout-group-extensions": {
            /** @description Control a multi-instrument group name. Omitted shows a horizontal shared name when descendant labels are absent, otherwise hides the section name. False explicitly hides it; true shows it, vertically beside visible descendant labels or horizontally in their absence. Single-instrument group labels retain ordinary instrument-name behavior. */
            showGroupName?: boolean;
        };
        /** @description Viritura engraving properties on a layout staff. */
        "layout-staff-extensions": {
            /**
             * @description Provisional, until MNX layouts select tablature staves (w3c-cg/mnx#581): which presentation this layout staff shows for fretted sources with a native `stringConfigs` tuning. notation shows standard notation only; tab replaces it with a TAB staff carrying rhythm stems and beams; both pairs TAB below the notation. Omitted shows both once any source note has native `tab` data, and notation otherwise. A tuning alone never requests TAB display.
             * @enum {string}
             */
            tablature?: "notation" | "tab" | "both";
        };
        "page-turn-weights": {
            density?: number;
            turn?: number;
            sparse?: number;
            titlePage?: number;
            blankPage?: number;
            timeMarking?: number;
        };
        "page-turn-settings": {
            enabled: boolean;
            /** @enum {string} */
            preset?: "relaxed" | "professional";
            comfortableSecs?: number;
            vsSecs?: number;
            minAcceptableSecs?: number;
            targetFillFraction?: number;
            minFillFraction?: number;
            verticalJustifyThreshold?: number;
            allowPartialPages?: boolean;
            allowIntentionalBlanks?: boolean;
            /** @enum {string} */
            titlePage?: "auto" | "always" | "never";
            /** @description Null explicitly selects standard binding; omission inherits. */
            firstPageRecto?: boolean | null;
            emitVsMarks?: boolean;
            defaultBpm?: number;
            weights?: components["schemas"]["page-turn-weights"];
        };
        /** @description Page margins in mm. Omitted sides inherit from the layout profile or built-in default. */
        "page-margins": {
            top?: number;
            right?: number;
            bottom?: number;
            left?: number;
        };
        "page-setup": {
            width?: number;
            height?: number;
            /** @enum {string} */
            orientation?: "portrait" | "landscape";
            margins?: components["schemas"]["page-margins"];
            spatiumMm?: number;
            pageTurns?: components["schemas"]["page-turn-settings"];
        };
        /** @description Named page-setup profile shared by score views of one role. Omitted page-setup fields inherit the built-in default for the role. */
        "layout-profile": {
            id: string;
            name: string;
            /** @enum {unknown} */
            role: "score" | "part";
            pageSetup?: components["schemas"]["page-setup"];
        };
        /** @description Partial bar-number house style. Score-view overrides inherit omitted fields from the document defaults. */
        "bar-number-settings": {
            /** @enum {unknown} */
            frequency?: "systemStarts" | "everyBar" | "hidden";
            /** @enum {unknown} */
            placement?: "aboveSystem" | "belowSystem" | "belowTopInstrument";
            placements?: ("aboveSystem" | "belowSystem" | "belowTopInstrument")[];
            aboveGroups?: string[][];
            /** @enum {unknown} */
            horizontalAlignment?: "barline" | "center";
            distance?: number;
            onStaff?: boolean;
            showStaffLine?: boolean;
            showFirst?: boolean;
            style?: components["schemas"]["bar-number-text-style"];
            /**
             * @deprecated
             * @description Legacy bar-number font family. Use textStyles.barNumber.family or score-view barNumbers.style.family.
             * @enum {unknown}
             */
            family?: "serif" | "sans-serif" | "monospace";
            /**
             * @deprecated
             * @description Legacy bar-number size in staff spaces. Use textStyles.barNumber.size or score-view barNumbers.style.size.
             */
            size?: number;
            /**
             * @deprecated
             * @description Legacy bar-number weight. Use textStyles.barNumber.bold or score-view barNumbers.style.bold.
             */
            bold?: boolean;
            /**
             * @deprecated
             * @description Legacy bar-number slant. Use textStyles.barNumber.italic or score-view barNumbers.style.italic.
             */
            italic?: boolean;
            /** @enum {unknown} */
            enclosure?: "none" | "box" | "circle";
        };
        /** @description Options for the autoHideEmptyParts policy of this score view. Manually omitted staves are never restored by these options. */
        "auto-hide-empty-staves": {
            /**
             * @description Whether the first system may hide empty instruments (hide, the default) or retains every staff in the layout (show).
             * @enum {string}
             */
            firstSystem?: "hide" | "show";
            /** @description Explicit per-system decisions that win over the policy. The listed parts stay visible on the system containing the measure. */
            keepVisible?: components["schemas"]["auto-hide-keep-visible"][];
        };
        "auto-hide-keep-visible": {
            measure: string;
            parts: string[];
        };
        /** @description Viritura extensions on a standard MNX score definition. */
        "score-extensions": {
            pageSetup?: components["schemas"]["page-setup"];
            /** @enum {unknown} */
            pageSetupRole?: "score" | "part";
            /** @description ID of a root layoutProfiles entry with the same role. Absent uses the project default profile for the role (pageSetupDefaults). */
            layoutProfile?: string;
            barNumbers?: components["schemas"]["bar-number-settings"];
            instrumentNameDisplay?: components["schemas"]["instrument-name-display"];
            /** @description Part IDs eligible for automatic hiding on each system in paged views of this score view only. All staves of the part must contain only unmarked rests or spaces. Staff-specific annotations and spanning markings keep the part visible. At least one instrument remains visible. Horizon views are unchanged. */
            autoHideEmptyParts?: string[];
            autoHideEmptyStaves?: components["schemas"]["auto-hide-empty-staves"];
            /** @description Free text frames owned by this score view. A page locator uses a zero-based index into the final rendered page array; measure and event locators follow their target onto its rendered page. Event IDs are scoped by the required part ID. Placement is relative to an edge or corner of the printable page area, with offsets in staff spaces (+x right, +y down). Frames have automatic height and do not participate in collision avoidance. */
            textFrames?: components["schemas"]["text-frame"][];
            layoutBreaks?: components["schemas"]["layout-break"][];
        };
        "text-frame": {
            id: string;
            locator: components["schemas"]["text-frame-locator"];
            placement: components["schemas"]["text-frame-placement"];
            width: components["schemas"]["text-frame-width"];
            content: components["schemas"]["text-content"];
            /**
             * @description Horizontal alignment of the frame at its page anchor, independent of paragraph justification.
             * @enum {string}
             */
            horizontalAlignment?: "left" | "center" | "right";
            /**
             * @description Paragraph line justification within the frame, independent of frame alignment.
             * @enum {string}
             */
            paragraphJustification?: "left" | "center" | "right" | "justify";
            /** @description Optional inset on all sides in staff spaces. */
            padding?: number;
            /**
             * @description Optional frame border style.
             * @enum {string}
             */
            border?: "none" | "solid";
            /** @description Erase underlying ink within the frame using the surface background. Omitted or false preserves underlying ink; no color is stored. */
            eraseBackground?: boolean;
            sourceReference?: components["schemas"]["text-frame-source-reference"];
            staffAttachment?: components["schemas"]["text-frame-staff-attachment"];
        };
        "text-frame-page-position": {
            id: string;
            layer?: number;
            locator: components["schemas"]["text-frame-locator"];
            placement: components["schemas"]["text-frame-placement"];
            width: components["schemas"]["text-frame-width"];
            sourceReference?: components["schemas"]["text-frame-source-reference"];
        };
        "text-frame-staff-attachment": {
            partId: string;
            measureId: string;
            expression: {
                id?: string;
                /** @enum {string} */
                type?: "general" | "expression";
                position: components["schemas"]["rhythmic-position"];
                /** @enum {string} */
                placement?: "above" | "below" | "auto" | "between";
                staff?: number;
                voice?: string;
                manualOffset?: components["schemas"]["sp-delta"];
                avoidCollisions?: boolean;
            };
            width?: {
                /** @constant */
                unit: "staffSpaces";
                value: number;
            };
        };
        /** @description Optional shared frame presentation on staff text. No width means natural width; a staff-space width enables word wrapping. Height is automatic. */
        "staff-text-frame-presentation": {
            width?: {
                /** @constant */
                unit: "staffSpaces";
                value: number;
            };
            /** @enum {string} */
            horizontalAlignment?: "left" | "center" | "right";
            /** @enum {string} */
            paragraphJustification?: "left" | "center" | "right" | "justify";
            padding?: number;
            /** @enum {string} */
            border?: "none" | "solid";
            /** @description Erase underlying ink within the frame using the surface background. Omitted or false preserves underlying ink; no color is stored. */
            eraseBackground?: boolean;
            sourceReference?: components["schemas"]["text-frame-source-reference"];
        };
        /** @description Exactly one page, global-measure, or part-scoped event locator. */
        "text-frame-locator": {
            /** @constant */
            type: "page";
            pageIndex: number;
        } | {
            /** @constant */
            type: "globalMeasure";
            measureId: string;
        } | {
            /** @constant */
            type: "event";
            partId: string;
            eventId: string;
        };
        "text-frame-placement": {
            /** @enum {string} */
            anchor: "top" | "right" | "bottom" | "left" | "top-left" | "top-right" | "bottom-right" | "bottom-left";
            offset: {
                /** @description Horizontal offset in staff spaces; positive moves right. */
                x: number;
                /** @description Vertical offset in staff spaces; positive moves down. */
                y: number;
            };
        };
        /** @description Exactly one width unit: staff spaces or a fraction of the available text column. */
        "text-frame-width": {
            /** @constant */
            unit: "staffSpaces";
            value: number;
        } | {
            /** @constant */
            unit: "textColumnFraction";
            value: number;
        };
        "text-frame-source-reference": {
            /** @description Unit name used by the source document. */
            unit: string;
            /** @description Source-unit size of the reference staff, when defined by the source. */
            referenceStaffSize?: number;
        };
        /** @description A forced system or page start within otherwise automatic score flow. */
        "layout-break": {
            measure: string;
            /** @enum {string} */
            kind: "system" | "page";
        };
        /** @enum {string} */
        "instrument-name-display-policy": "full" | "short" | "hidden";
        /** @description Independent instrument-name display policies for the first and subsequent systems. On a score view, overrides the house-style default for its role. */
        "instrument-name-display": {
            firstSystem: components["schemas"]["instrument-name-display-policy"];
            subsequentSystems: components["schemas"]["instrument-name-display-policy"];
        };
        /**
         * @description Generic font family for a text style. Maps to a curated typeface (serif≈Times, sans-serif≈Helvetica, monospace≈Courier).
         * @enum {string}
         */
        "font-family": "serif" | "sans-serif" | "monospace";
        /**
         * @description Horizontal alignment of a text style relative to its anchor.
         * @enum {string}
         */
        "text-alignment": "left" | "center" | "right";
        /** @description A partial override of a named text style. Every field is optional: omitted fields fall back to the engine's built-in default for that role, so a document only stores what it changes. */
        "text-style": {
            /** @description Absolute font size in staff spaces (spatium-relative) for this whole role. Distinct from text-run-style.size, which is a relative multiplier over the value resolved here. */
            size?: number;
            family?: components["schemas"]["font-family"];
            /** @description Render with a bold weight. */
            bold?: boolean;
            /** @description Render with an italic/oblique slant. */
            italic?: boolean;
            /** @description Text color as a CSS hex triplet (e.g. '#000000'). */
            color?: string;
            align?: components["schemas"]["text-alignment"];
        };
        /** @description Sparse bar-number typography override. Document defaults use textStyles.barNumber; score views override only the fields they change. */
        "bar-number-text-style": {
            size?: number;
            family?: components["schemas"]["font-family"];
            bold?: boolean;
            italic?: boolean;
        };
        /** @description Per-document text style overrides keyed by role. Each entry is a partial override merged over the engine's built-in stylesheet at layout time. Stored at `_x.viritura.textStyles` on the score root. */
        "text-styles": {
            title?: components["schemas"]["text-style"];
            subtitle?: components["schemas"]["text-style"];
            composer?: components["schemas"]["text-style"];
            arranger?: components["schemas"]["text-style"];
            staffLabel?: components["schemas"]["text-style"];
            pageNumber?: components["schemas"]["text-style"];
            tempo?: components["schemas"]["text-style"];
            rehearsalMark?: components["schemas"]["text-style"];
            pedalText?: components["schemas"]["text-style"];
            barNumber?: components["schemas"]["bar-number-text-style"];
            copyright?: components["schemas"]["text-style"];
        };
        /** @description Clearances a single dependent kind keeps as it settles into the keep-out field. All distances are in staff spaces (spatium). Each field is an optional partial override; omitted fields keep the engine default. */
        "placement-metrics": {
            /** @description Minimum clearance from the element's own anchor edge (the old `*_min_distance` / `*_above_staff` family). */
            attachGap?: number;
            /** @description CSS-like padding: the clearance the dependent keeps on each axis. A scalar sets both axes equally; an object overrides each independently. `vertical` is the gap kept above the previous dependent it stacks against (the old `*_padding` family); `horizontal` is the clearance from neighbouring ink. */
            padding?: number | {
                vertical?: number;
                horizontal?: number;
            };
            /** @description Ordering within a stacked column; lower sits closer to the staff. */
            stackRank?: number;
        };
        /** @description Per-document placement overrides keyed by dependent kind. Each entry is a partial `placement-metrics` override merged over the engine's built-in defaults at layout time. Stored at `_x.viritura.placement` on the score root. */
        placement: {
            dynamic?: components["schemas"]["placement-metrics"];
            expression?: components["schemas"]["placement-metrics"];
            fermata?: components["schemas"]["placement-metrics"];
            articulation?: components["schemas"]["placement-metrics"];
            lyric?: components["schemas"]["placement-metrics"];
            ornament?: components["schemas"]["placement-metrics"];
            trill?: components["schemas"]["placement-metrics"];
            breathMark?: components["schemas"]["placement-metrics"];
            caesura?: components["schemas"]["placement-metrics"];
            tempo?: components["schemas"]["placement-metrics"];
            rehearsalMark?: components["schemas"]["placement-metrics"];
            measureNumber?: components["schemas"]["placement-metrics"];
            chordSymbol?: components["schemas"]["placement-metrics"];
            segno?: components["schemas"]["placement-metrics"];
            coda?: components["schemas"]["placement-metrics"];
            fine?: components["schemas"]["placement-metrics"];
            jump?: components["schemas"]["placement-metrics"];
        };
        /**
         * @description Legacy combined preset accepted for backward compatibility. New documents serialize a time-signature-settings object.
         * @enum {string}
         */
        "time-signature-legacy-style": "normal" | "large" | "narrow" | "aboveStaff" | "spanning" | "singleNumber" | "noteValue";
        /**
         * @description The glyph treatment only. `outsideStaff` uses the music font's tall, tightly condensed digits designed to be enlarged outside a staff. Position, distribution, and size are configured independently.
         * @enum {string}
         */
        "time-signature-render-style": "standard" | "narrow" | "outsideStaff" | "singleNumber" | "noteValue";
        /**
         * @description Whether a meter is engraved once on every staff or once for each staff group.
         * @enum {string}
         */
        "time-signature-distribution": "perStaff" | "perGroup";
        /**
         * @description For per-group distribution, whether a brace group (grand staff) receives one shared meter (`include`) or one meter on each constituent staff (`exclude`).
         * @enum {string}
         */
        "time-signature-grand-staff": "include" | "exclude";
        /**
         * @description Vertical alignment relative to the target staff or staff group. `above` is independent of distribution.
         * @enum {string}
         */
        "time-signature-position": "center" | "top" | "bottom" | "above";
        /**
         * @description Whether MNX `display: senzaMisura` engraves the open-meter glyph or remains unprinted.
         * @enum {string}
         */
        "senza-misura-display": "open" | "hidden";
        /** @description Orthogonal time signature engraving settings. Every field is optional and omitted fields use the standard per-staff, centered, 1× defaults. */
        "time-signature-settings-object": {
            renderStyle?: components["schemas"]["time-signature-render-style"];
            distribution?: components["schemas"]["time-signature-distribution"];
            grandStaff?: components["schemas"]["time-signature-grand-staff"];
            position?: components["schemas"]["time-signature-position"];
            /** @description Scale multiplier over the selected render style's normal optical size. */
            scale?: number;
            senzaMisura?: components["schemas"]["senza-misura-display"];
            /** @description House-style grouping display, applied only when a meter's resolved beat structure is structurally non-default for its count/unit. Ordinary/default meters always stay standard regardless of this setting. */
            nonDefaultGroupingDisplay?: components["schemas"]["grouping-display"];
        };
        /** @description Time signature engraving settings. Legacy preset strings remain readable; new documents use the object form. */
        "time-signature-settings": components["schemas"]["time-signature-settings-object"] | components["schemas"]["time-signature-legacy-style"];
        /** @description Per-document time signature engraving settings. Stored at `_x.viritura.timeSignatures` on the score root. Scores and parts are configured independently. */
        "time-signature-styles": {
            /** @description Settings used when engraving a full score. */
            score?: components["schemas"]["time-signature-settings"];
            /** @description Settings used when engraving a single-part layout. */
            parts?: components["schemas"]["time-signature-settings"];
        };
        /** @description Score-level bibliographic metadata. Stored at `_x.viritura.metadata` on the score root. The engine consumes `title`/`subtitle`/`composer`/`arranger`/`copyright`; the remaining fields are preserved verbatim from MusicXML import (`work-title`, `movement-title`, etc.) for round-tripping. */
        "score-metadata": {
            /** @description Display title (typically movement title, falling back to work title). */
            title?: string;
            /** @description Work subtitle. */
            subtitle?: string;
            /** @description Composer credit. */
            composer?: string;
            /** @description Lyricist credit. */
            lyricist?: string;
            /** @description Arranger credit. */
            arranger?: string;
            /** @description Copyright notice. */
            copyright?: string;
            /** @description MusicXML `work-title`. */
            workTitle?: string;
            /** @description MusicXML `work-number`. */
            workNumber?: string;
            /** @description MusicXML `movement-title`. */
            movementTitle?: string;
            /** @description MusicXML `movement-number`. */
            movementNumber?: string;
        };
        /** @description A profile-defined playable sound source selected for one stable MNX part ID. */
        "part-sound-override": {
            /** @description Stable source ID defined by the selected sound profile; not a MIDI program number. */
            sourceId: string;
            /** @description Profile this source belongs to, when the part targets a different profile than the assignment-level one. Absent means the assignment-level profileId applies. */
            profileId?: string;
            /** @description Version of the per-part profileId's rules. Absent means the assignment-level profileVersion applies. */
            profileVersion?: number;
        };
        /** @description Score playback assignment: one sound profile plus per-part selected source overrides keyed by stable MNX part ID. */
        "sound-profile-assignment": {
            /** @description Stable sound-profile identifier. */
            profileId: string;
            /** @description Version of the sound-profile rules used by this assignment. */
            profileVersion: number;
            /** @description Selected source overrides keyed by stable MNX part ID; array indexes are never persisted. */
            parts: {
                [key: string]: components["schemas"]["part-sound-override"];
            };
        };
        /** @description A moment in the picture that music is written against — a cut, an impact, an emotional pivot. Addressed in picture time rather than musical time because that is what it actually is: a fact about the film, fixed while the score around it changes. Solving a cue means choosing bars, meters and tempi that place a downbeat here. */
        "hit-point": {
            /** @description Stable identifier, so a hit survives edits and reordering. */
            id: string;
            /** @description Position in the picture's own timeline, in seconds from the first frame. Independent of `pictureOffsetSeconds`, so re-aligning the picture against the score does not move the hits relative to the film. */
            pictureSeconds: number;
            /** @description What happens on screen ('belly flop', 'cut to wide'). Free text from the spotting session. */
            label?: string;
            /** @description Whether the solver must land a downbeat on this hit. A locked hit constrains the spans either side of it; an unlocked one is a note-to-self that the solver may ignore. Defaults to true. */
            locked?: boolean;
        };
        /** @description Portable identity of an attached picture. Deliberately carries no filesystem path and no media bytes: a score must open on another machine (and round-trip through any MNX reader) without dragging a multi-hundred-megabyte video along, so a local file stays a device-local binding the user relinks. */
        "video-media-identity": {
            /** @description File or clip name shown in the UI. Never a path. */
            displayName: string;
            /** @description `sha256:<hex>` over sampled regions of a local file plus its byte length. Lets a relink verify the user picked the same cut rather than a revision that would silently shift every sync point. Absent for demo clips, which are identified by `demoSourceId`. */
            contentHash?: string;
            /** @description Identifier of a clip from Viritura's built-in demo catalog. Such a clip streams from a public URL, so it needs no device-local binding and can be reattached automatically on reopen. */
            demoSourceId?: string;
            /** @description Media duration in seconds, when known at attach time. */
            durationSeconds?: number;
        };
        /** @description Score-to-picture synchronization settings for film/TV scoring. Stored at `_x.viritura.videoSync` on the score root. MNX has no concept of picture, so the whole feature lives in one versioned vendor object rather than scattering unrelated extensions. */
        "video-sync": {
            /** @description Schema version of this payload. */
            version: number;
            /** @description Attached picture identity. Absent when settings exist but no media is attached. */
            media?: components["schemas"]["video-media-identity"];
            /** @description Media time (seconds) corresponding to score time zero. 120 means the score starts two minutes into the picture. Negative values place the score before the first frame. */
            pictureOffsetSeconds: number;
            /** @description Whether the picture's production audio is audible. Defaults to false so attaching a video never doubles up against score playback. */
            pictureAudioEnabled?: boolean;
            /** @description Display-only offset applied to the picture timecode readout, for deliveries that start at e.g. 01:00:00:00. Never affects the media time Viritura seeks to. */
            startTimecodeSeconds?: number;
            /**
             * @description Frame rate of the delivery, as an identifier rather than a decimal, because NTSC rates are rational (23.976 is exactly 24000/1001) and because drop-frame is a labelling convention rather than a distinct speed. Browsers expose neither the file's true rate nor its drop-frame flag, so this is declared by the user.
             * @enum {string}
             */
            frameRate?: "23.976" | "24" | "25" | "29.97" | "29.97df" | "30" | "50" | "59.94" | "59.94df" | "60";
            /** @description Spotted moments in the picture, in no guaranteed order. Kept alongside the picture identity because they describe the film rather than the score, and so must survive any amount of rewriting of the music. */
            hitPoints?: components["schemas"]["hit-point"][];
        };
        /** @description A stable token from a paste-and-distribute lyric source. */
        "lyric-workflow-token": {
            /** @description Stable identity used by reflow and collaborative repair. */
            id: string;
            /** @description Authored syllable text. Omitted for an explicit melisma skip. */
            text?: string;
            /**
             * @description MNX syllabic role for a visible token.
             * @enum {string}
             */
            type?: "start" | "middle" | "end" | "whole";
            /**
             * @description Marks an explicit underscore in the original source.
             * @constant
             */
            skip?: true;
            /** @description Stable MNX event ID currently anchoring this token; absent when detached. */
            eventId?: string;
            /** @description Part ID at the time the token was assigned. */
            partId?: string;
            /** @description Voice index at the time the token was assigned. */
            sequenceIndex?: number;
        };
        /** @description Original source and stable token identities for one atomic lyric distribution. */
        "lyric-workflow-source": {
            id: string;
            lineId: string;
            /** @description Verbatim pasted text retained for non-destructive re-syllabification. */
            text: string;
            /** @description BCP 47 language used for optional generated syllabification. */
            language?: string;
            tokens: components["schemas"]["lyric-workflow-token"][];
        };
        /** @description Source text and stable anchors for previewed lyric distribution and repair. */
        "lyric-workflow": {
            sources: {
                [key: string]: components["schemas"]["lyric-workflow-source"];
            };
        };
        "mixer-bus-settings": {
            volume?: number;
            muted?: boolean;
            solo?: boolean;
        };
        "mixer-channel-settings": {
            volume?: number;
            pan?: number;
            muted?: boolean;
            solo?: boolean;
            ensembleEnabled?: boolean;
            /** @enum {unknown} */
            spatialMode?: "stereo" | "stage";
        };
        /** @description Saved mixer intent. Omitted controls use editor defaults. Channels are keyed by stable MNX part ID, or viritura:derived:chords for the derived Chords channel; groups by family label. */
        "score-mixer-settings": {
            channels?: {
                [key: string]: components["schemas"]["mixer-channel-settings"];
            };
            groups?: {
                [key: string]: components["schemas"]["mixer-bus-settings"];
            };
            masterVolume?: number;
            masterMuted?: boolean;
        };
        /** @description Viritura vendor extensions on the MNX document root (the `_x.viritura` dict on the top-level score object). */
        "root-extensions": {
            /** @description Score-level bibliographic metadata. */
            metadata?: components["schemas"]["score-metadata"];
            /** @description Default score and part layout profiles. Omitted fields inherit built-in defaults; per-score pageSetup values override these. */
            pageSetupDefaults?: {
                score?: components["schemas"]["page-setup"];
                part?: components["schemas"]["page-setup"];
            };
            /** @description House-style instrument-name display for score and part views. A score view's own instrumentNameDisplay overrides its role's default. When a role has no default, its views follow their layouts' MNX labels. */
            instrumentNameDisplayDefaults?: {
                score?: components["schemas"]["instrument-name-display"];
                part?: components["schemas"]["instrument-name-display"];
            };
            /** @description Additional named layout profiles. Score views select one with layoutProfile. */
            layoutProfiles?: components["schemas"]["layout-profile"][];
            /** @description Per-document text style overrides. */
            textStyles?: components["schemas"]["text-styles"];
            barNumbers?: components["schemas"]["bar-number-settings"];
            /** @description Per-document placement (clearance) overrides keyed by dependent kind. */
            placement?: components["schemas"]["placement"];
            /** @description Per-document time signature engraving styles for scores and parts. */
            timeSignatures?: components["schemas"]["time-signature-styles"];
            /** @description Score-wide chord-symbol engraving style. */
            chordSymbolStyle?: components["schemas"]["chord-symbol-style"];
            /** @description Score-wide change-label visibility defaults. Per-instance hidden false explicitly shows; hidden true hides; absent inherits. */
            instrumentChangeStyle?: {
                /** @default true */
                showChangeLabel: boolean;
                /** @default true */
                showAdvanceReminder: boolean;
            };
            /** @description Per-part playback sound assignments keyed by stable MNX part ID. */
            soundProfile?: components["schemas"]["sound-profile-assignment"];
            /** @description Score-scoped channel, group, and master mixer settings. */
            mixer?: components["schemas"]["score-mixer-settings"];
            /** @description Score-to-picture synchronization settings. */
            videoSync?: components["schemas"]["video-sync"];
            /** @description Original lyric source text and stable token anchors for distribution and repair. */
            lyricWorkflow?: components["schemas"]["lyric-workflow"];
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export type operations = Record<string, never>;

// ─── PascalCase aliases ─────────────────────────────────────────────
// Auto-generated convenience aliases for every $def in viritura-extensions.json.
export type FullMeasureRestExtensions = components["schemas"]["full-measure-rest-extensions"];
export type RhythmicPosition = components["schemas"]["rhythmic-position"];
export type MeasureRhythmicPosition = components["schemas"]["measure-rhythmic-position"];
export type TimeExtensions = components["schemas"]["time-extensions"];
export type GroupingDisplay = components["schemas"]["grouping-display"];
export type StaffGroupingDisplayOverride = components["schemas"]["staff-grouping-display-override"];
export type StaffMeter = components["schemas"]["staff-meter"];
export type StaffMeterSynchronization = components["schemas"]["staff-meter-synchronization"];
export type StaffMeterSet = components["schemas"]["staff-meter-set"];
export type StaffMeterReset = components["schemas"]["staff-meter-reset"];
export type StaffMeterChange = components["schemas"]["staff-meter-change"];
export type RehearsalMark = components["schemas"]["rehearsal-mark"];
export type DynamicGroupExtensions = components["schemas"]["dynamic-group-extensions"];
export type Swing = components["schemas"]["swing"];
export type TempoInstruction = components["schemas"]["tempo-instruction"];
export type TempoExtensions = components["schemas"]["tempo-extensions"];
export type ClickGrouping = components["schemas"]["click-grouping"];
export type KeyExtensions = components["schemas"]["key-extensions"];
export type PedalType = components["schemas"]["pedal-type"];
export type PedalLineStyle = components["schemas"]["pedal-line-style"];
export type Pedal = components["schemas"]["pedal"];
export type ChordQuality = components["schemas"]["chord-quality"];
export type ChordRoot = components["schemas"]["chord-root"];
export type FretboardNote = components["schemas"]["fretboard-note"];
export type FretboardFirstFret = components["schemas"]["fretboard-first-fret"];
export type Fretboard = components["schemas"]["fretboard"];
export type ChordSymbol = components["schemas"]["chord-symbol"];
export type ChordSymbolStyle = components["schemas"]["chord-symbol-style"];
export type ExpressionPlacement = components["schemas"]["expression-placement"];
export type SystemTempo = components["schemas"]["system-tempo"];
export type SystemText = components["schemas"]["system-text"];
export type TrillExtension = components["schemas"]["trill-extension"];
export type Trill = components["schemas"]["trill"];
export type OrnamentType = components["schemas"]["ornament-type"];
export type Fingering = components["schemas"]["fingering"];
export type GlissandoStyle = components["schemas"]["glissando-style"];
export type GlissandoKind = components["schemas"]["glissando-kind"];
export type Glissando = components["schemas"]["glissando"];
export type TextRunStyle = components["schemas"]["text-run-style"];
export type TextRun = components["schemas"]["text-run"];
export type GlyphRun = components["schemas"]["glyph-run"];
export type TextContent = components["schemas"]["text-content"];
export type PositionedTextExtensions = components["schemas"]["positioned-text-extensions"];
export type TextChunkExtensions = components["schemas"]["text-chunk-extensions"];
export type SpDelta = components["schemas"]["sp-delta"];
export type SlurShape = components["schemas"]["slur-shape"];
export type SlurExtensions = components["schemas"]["slur-extensions"];
export type MarkerText = components["schemas"]["marker-text"];
export type MarkerTexts = components["schemas"]["marker-texts"];
export type GradualTempo = components["schemas"]["gradual-tempo"];
export type GlobalFermata = components["schemas"]["global-fermata"];
export type MeasureGlobalExtensions = components["schemas"]["measure-global-extensions"];
export type HarpPedalAlter = components["schemas"]["harp-pedal-alter"];
export type HarpPedalTuning = components["schemas"]["harp-pedal-tuning"];
export type HarpPedalSetting = components["schemas"]["harp-pedal-setting"];
export type PartMeasureExtensions = components["schemas"]["part-measure-extensions"];
export type CondensingLabelOverride = components["schemas"]["condensing-label-override"];
export type InstrumentTransposition = components["schemas"]["instrument-transposition"];
export type InstrumentDefinition = components["schemas"]["instrument-definition"];
export type InstrumentChangeInstruction = components["schemas"]["instrument-change-instruction"];
export type InstrumentChange = components["schemas"]["instrument-change"];
export type TupletSpan = components["schemas"]["tuplet-span"];
export type TupletExtensions = components["schemas"]["tuplet-extensions"];
export type PositionedStaffConfigExtensions = components["schemas"]["positioned-staff-config-extensions"];
export type EventMarkingsExtensions = components["schemas"]["event-markings-extensions"];
export type Arpeggio = components["schemas"]["arpeggio"];
export type EventExtensions = components["schemas"]["event-extensions"];
export type FermataExtensions = components["schemas"]["fermata-extensions"];
export type KitComponentExtensions = components["schemas"]["kit-component-extensions"];
export type NoteheadExtensions = components["schemas"]["notehead-extensions"];
export type NoteExtensions = components["schemas"]["note-extensions"];
export type StagePosition = components["schemas"]["stage-position"];
export type PartExtensions = components["schemas"]["part-extensions"];
export type SystemLayoutExtensions = components["schemas"]["system-layout-extensions"];
export type LayoutGroupExtensions = components["schemas"]["layout-group-extensions"];
export type LayoutStaffExtensions = components["schemas"]["layout-staff-extensions"];
export type PageTurnWeights = components["schemas"]["page-turn-weights"];
export type PageTurnSettings = components["schemas"]["page-turn-settings"];
export type PageMargins = components["schemas"]["page-margins"];
export type PageSetup = components["schemas"]["page-setup"];
export type LayoutProfile = components["schemas"]["layout-profile"];
export type BarNumberSettings = components["schemas"]["bar-number-settings"];
export type AutoHideEmptyStaves = components["schemas"]["auto-hide-empty-staves"];
export type AutoHideKeepVisible = components["schemas"]["auto-hide-keep-visible"];
export type ScoreExtensions = components["schemas"]["score-extensions"];
export type TextFrame = components["schemas"]["text-frame"];
export type TextFramePagePosition = components["schemas"]["text-frame-page-position"];
export type TextFrameStaffAttachment = components["schemas"]["text-frame-staff-attachment"];
export type StaffTextFramePresentation = components["schemas"]["staff-text-frame-presentation"];
export type TextFrameLocator = components["schemas"]["text-frame-locator"];
export type TextFramePlacement = components["schemas"]["text-frame-placement"];
export type TextFrameWidth = components["schemas"]["text-frame-width"];
export type TextFrameSourceReference = components["schemas"]["text-frame-source-reference"];
export type LayoutBreak = components["schemas"]["layout-break"];
export type InstrumentNameDisplayPolicy = components["schemas"]["instrument-name-display-policy"];
export type InstrumentNameDisplay = components["schemas"]["instrument-name-display"];
export type FontFamily = components["schemas"]["font-family"];
export type TextAlignment = components["schemas"]["text-alignment"];
export type TextStyle = components["schemas"]["text-style"];
export type BarNumberTextStyle = components["schemas"]["bar-number-text-style"];
export type TextStyles = components["schemas"]["text-styles"];
export type PlacementMetrics = components["schemas"]["placement-metrics"];
export type Placement = components["schemas"]["placement"];
export type TimeSignatureLegacyStyle = components["schemas"]["time-signature-legacy-style"];
export type TimeSignatureRenderStyle = components["schemas"]["time-signature-render-style"];
export type TimeSignatureDistribution = components["schemas"]["time-signature-distribution"];
export type TimeSignatureGrandStaff = components["schemas"]["time-signature-grand-staff"];
export type TimeSignaturePosition = components["schemas"]["time-signature-position"];
export type SenzaMisuraDisplay = components["schemas"]["senza-misura-display"];
export type TimeSignatureSettingsObject = components["schemas"]["time-signature-settings-object"];
export type TimeSignatureSettings = components["schemas"]["time-signature-settings"];
export type TimeSignatureStyles = components["schemas"]["time-signature-styles"];
export type ScoreMetadata = components["schemas"]["score-metadata"];
export type PartSoundOverride = components["schemas"]["part-sound-override"];
export type SoundProfileAssignment = components["schemas"]["sound-profile-assignment"];
export type HitPoint = components["schemas"]["hit-point"];
export type VideoMediaIdentity = components["schemas"]["video-media-identity"];
export type VideoSync = components["schemas"]["video-sync"];
export type LyricWorkflowToken = components["schemas"]["lyric-workflow-token"];
export type LyricWorkflowSource = components["schemas"]["lyric-workflow-source"];
export type LyricWorkflow = components["schemas"]["lyric-workflow"];
export type MixerBusSettings = components["schemas"]["mixer-bus-settings"];
export type MixerChannelSettings = components["schemas"]["mixer-channel-settings"];
export type ScoreMixerSettings = components["schemas"]["score-mixer-settings"];
export type RootExtensions = components["schemas"]["root-extensions"];
