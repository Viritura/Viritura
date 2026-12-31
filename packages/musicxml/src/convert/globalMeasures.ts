import { BARLINE_STYLE_MAP, BEAT_UNIT_MAP } from "../constants";
import { Fraction } from "../fraction";
import { childElements, childText, findChild, findChildren } from "../xmlHelpers";
import type { MnxGlobalMeasure, MnxRhythmicPosition, MnxTempo, MnxTempoInstruction } from "../types";
import { normalizeMusicXmlColor } from "./colors";
import { durationFraction } from "./durationFraction";
import { IdGenerator } from "./idGenerator";
import { makePosition } from "./pitchDuration";
import { plainOf, textContentFromDirectionType } from "./textRuns";
import type { Swing, TextContent } from "@viritura/core";
import { applyNavigationSound, navigationDirectionWords } from "./navigation";
import { isAboveSystem, readSoundSwing, type SwingWords } from "./swing";

interface PositionedDirection {
  element: Element;
  position: Fraction;
}

const positionKey = (pos: Fraction) => JSON.stringify(makePosition(pos).fraction);

/**
 * The tempo marking for a swing without a tempo of its own, or `undefined` if
 * the direction's system text can carry the swing. Records which prints the words.
 */
function swingTempo(
  swing: Swing,
  pos: Fraction,
  direction: PositionedDirection | undefined,
  swingWords: SwingWords,
): MnxTempoInstruction | undefined {
  const words = direction && printedWords(direction.element);
  if (
    words &&
    isAboveSystem(direction.element) &&
    direction.element.getAttribute("directive") !== "yes" &&
    positionKey(pos) === positionKey(direction.position)
  ) {
    swingWords.set(words.directionType, { owner: "system-text", swing });
    return undefined;
  }
  if (words) swingWords.set(words.directionType, { owner: "tempo" });
  return {
    swing,
    location: makePosition(pos),
    text: words?.text ?? [{ text: swing.mode === "straight" ? "Straight" : "Swing" }],
  };
}

/** The first of the direction's words that the note pass would import as text. */
function printedWords(direction: Element): { directionType: Element; text: TextContent } | undefined {
  for (const directionType of findChildren(direction, "direction-type")) {
    if (!findChild(directionType, "words") || findChild(directionType, "dynamics")) continue;
    const text = textContentFromDirectionType(directionType);
    if (text && plainOf(text)) return { directionType, text };
  }
  return undefined;
}

// eslint-disable-next-line max-lines-per-function, max-statements, complexity -- branchy traversal of MusicXML measure grammar (time/key/direction/barline/repeat/volta); decomposing further would fragment a single linear pipeline
export function buildGlobalMeasures(
  root: Element,
  ids: IdGenerator,
  vendorExt = false,
  hideMetronomeWhenTempoText = false,
  swingWords: SwingWords = new Map(),
): MnxGlobalMeasure[] {
  const partEls = findChildren(root, "part");
  if (partEls.length === 0) return [];

  const firstPartMeasures = findChildren(partEls[0]!, "measure");
  const globalMeasures: MnxGlobalMeasure[] = [];
  let currentTime: string | null = null;
  let currentKey: number | null = null;
  let divisions = 4;

  for (let mi = 0; mi < firstPartMeasures.length; mi++) {
    const mxmlMeasure = firstPartMeasures[mi]!;
    const measureId = ids.next("m");
    const gm: MnxGlobalMeasure = { id: measureId };
    const orderedTempos: Array<MnxTempo | MnxTempoInstruction> = [];

    const measureNum = mxmlMeasure.getAttribute("number");
    if (measureNum) {
      const n = parseInt(measureNum, 10);
      if (!isNaN(n)) gm.number = n;
    }

    const attrs = findChild(mxmlMeasure, "attributes");

    if (attrs) {
      // Time signature
      const timeEl = findChild(attrs, "time");
      // `senza-misura` (unmetered cadenza) carries no beats/beat-type. Emitting
      // a default 4/4 here would force the engine to bar-fit an arbitrarily long
      // cadenza into four beats; instead we leave the meter unchanged so the
      // measure inherits context and lays out its content freely.
      if (timeEl && !findChild(timeEl, "senza-misura")) {
        const symbol = timeEl.getAttribute("symbol");
        const count = parseInt(childText(timeEl, "beats") ?? "4", 10);
        const unit = parseInt(childText(timeEl, "beat-type") ?? "4", 10);
        const newTimeKey = `${count}/${unit}/${symbol ?? ""}`;
        if (newTimeKey !== currentTime) {
          const time: { count: number; unit: number; display?: string } = { count, unit };
          if (symbol === "common") time.display = "common";
          else if (symbol === "cut") time.display = "cut";
          gm.time = time;
          currentTime = newTimeKey;
        }
      }

      // Key signature
      const keyEl = findChild(attrs, "key");
      if (keyEl) {
        const fifthsText = childText(keyEl, "fifths");
        if (fifthsText !== null) {
          const fifths = parseInt(fifthsText, 10);
          const transpose = findChild(attrs, "transpose");
          if (!transpose) {
            if (fifths !== currentKey) {
              gm.key = { fifths };
              const color = normalizeMusicXmlColor(keyEl.getAttribute("color"));
              if (color) gm.key.color = color;
              currentKey = fifths;
            }
          }
        }
      }
    }

    // Directions for tempo, segno, coda, fine, jumps
    if (attrs) {
      const divEl = findChild(attrs, "divisions");
      if (divEl) divisions = Number(divEl.textContent ?? "4");
    }

    // Tempo / navigation carried by a `<sound>` element. MusicXML allows a
    // `<sound>` either nested inside a `<direction>` or as a direct child of
    // `<measure>` (many exporters emit bare `<sound tempo="…"/>` for tempo
    // changes). Handle both via this closure so neither placement is dropped.
    const navigationWords = new Map<string, string>();
    const applySound = (
      sound: Element,
      pos: Fraction,
      direction?: PositionedDirection,
      metronomeTempo?: MnxTempo,
    ): void => {
      const tempoAttr = sound.getAttribute("tempo");
      let tempo = metronomeTempo;
      if (tempoAttr && !tempo) {
        const bpm = Number(tempoAttr);
        if (!Number.isFinite(bpm) || bpm <= 0) throw new Error("MusicXML sound tempo must be a positive finite BPM.");
        tempo = { bpm, value: { base: "quarter" } };
        if (pos.n !== 0) {
          tempo.location = makePosition(pos);
        }
        (gm.tempos ??= []).push(tempo);
        orderedTempos.push(tempo);
      }
      const swing = readSoundSwing(sound);
      if (vendorExt && swing && !findChild(direction?.element ?? sound, "staff")) {
        if (pos.isNegative()) throw new Error("MusicXML swing position must be inside the current measure.");
        if (tempo && positionKey(pos) === JSON.stringify(tempo.location?.fraction ?? [0, 1])) {
          (tempo._x ??= { viritura: {} }).viritura["swing"] = swing;
        } else {
          const marking = swingTempo(swing, pos, direction, swingWords);
          if (marking) orderedTempos.push(marking);
        }
      }

      applyNavigationSound(gm, sound, makePosition(pos), direction?.element, navigationWords.get(positionKey(pos)));
    };

    let currentPos = Fraction.ZERO;
    // Tempo text directive (e.g. "Molto moderato"). MusicXML carries the tempo
    // value (metronome / `<sound tempo>`) and its textual description in
    // separate elements; the text lives in a `<direction directive="yes">`
    // `<words>`. Captured here and attached to the measure's tempo below as a
    // viritura vendor extension (MNX has no tempo-text field).
    let tempoText: TextContent | undefined;
    for (const child of childElements(mxmlMeasure)) {
      if (child.tagName === "direction") {
        let metronomeTempo: MnxTempo | undefined;
        const navigationSound = findChild(child, "sound");
        const offset = Number(childText(child, "offset") ?? "0");
        const directionPos = currentPos.add(durationFraction(offset, divisions));
        const soundOffset = navigationSound && findChild(navigationSound, "offset");
        const playbackOffset = soundOffset
          ? Number(soundOffset.textContent)
          : findChild(child, "offset")?.getAttribute("sound") === "yes"
            ? offset
            : 0;
        if (!Number.isFinite(playbackOffset)) throw new Error("MusicXML sound offset must be finite.");
        const soundPos = currentPos.add(durationFraction(playbackOffset, divisions));
        const words = navigationDirectionWords(gm, child, makePosition(directionPos));
        if (words) navigationWords.set(positionKey(directionPos), words);
        // Tempo
        for (const dt of findChildren(child, "direction-type")) {
          const metronome = findChild(dt, "metronome");
          if (metronome) {
            const beatUnit = childText(metronome, "beat-unit") ?? "quarter";
            const beatDots = findChildren(metronome, "beat-unit-dot").length;
            const perMinute = childText(metronome, "per-minute");
            if (perMinute) {
              const bpm = parseFloat(perMinute);
              if (bpm > 0) {
                const base = BEAT_UNIT_MAP[beatUnit] ?? "quarter";
                const tempo: MnxTempo = {
                  bpm,
                  value: beatDots > 0 ? { base, dots: beatDots } : { base },
                };
                // eslint-disable-next-line max-depth -- nested MusicXML grammar requires this depth
                if (directionPos.n !== 0) {
                  tempo.location = makePosition(directionPos);
                }
                // eslint-disable-next-line max-depth -- nested MusicXML grammar requires this depth
                if (!gm.tempos) gm.tempos = [];
                gm.tempos.push(tempo);
                orderedTempos.push(tempo);
                metronomeTempo = tempo;
              }
            }
          }

          // Segno
          {
            const segnoEl = findChild(dt, "segno");
            if (segnoEl && (!navigationSound?.getAttribute("dalsegno") || navigationSound.getAttribute("segno"))) {
              const seg: { location: MnxRhythmicPosition; glyph?: string } = {
                location: makePosition(directionPos),
              };
              // MusicXML <segno smufl="segnoSerpent1"/> → MNX `segno.glyph`.
              const smuflName = segnoEl.getAttribute("smufl");
              if (smuflName) seg.glyph = smuflName;
              const color = normalizeMusicXmlColor(segnoEl.getAttribute("color"));
              if (color) (seg as { color?: string }).color = color;
              gm.segno = seg;
            }
          }
          const codaEl = findChild(dt, "coda");
          if (codaEl && (!navigationSound?.getAttribute("tocoda") || navigationSound.getAttribute("coda"))) {
            const coda: { location: MnxRhythmicPosition; glyph?: string; color?: string } = {
              location: makePosition(directionPos),
            };
            const smuflName = codaEl.getAttribute("smufl");
            if (smuflName) coda.glyph = smuflName;
            const color = normalizeMusicXmlColor(codaEl.getAttribute("color"));
            if (color) coda.color = color;
            gm.coda = coda;
          }
        }

        // Sound element for tempo / navigation
        const sound = findChild(child, "sound");
        if (sound) {
          applySound(sound, soundPos, { element: child, position: directionPos }, metronomeTempo);
        }

        // Tempo text directive (e.g. "Molto moderato"). Only directions flagged
        // `directive="yes"` carry tempo/expression directives; the first such
        // direction-type's formatted text becomes the tempo text.
        if (vendorExt && tempoText === undefined && child.getAttribute("directive") === "yes") {
          for (const dt of findChildren(child, "direction-type")) {
            const content = textContentFromDirectionType(dt);
            if (content && plainOf(content).trim() && !swingWords.has(dt)) {
              tempoText = content;
              break;
            }
          }
        }
      } else if (child.tagName === "sound") {
        // Bare `<sound>` directly under `<measure>` (tempo changes, jumps).
        const offset = Number(childText(child, "offset") ?? "0");
        if (!Number.isFinite(offset)) throw new Error("MusicXML sound offset must be finite.");
        applySound(child, currentPos.add(durationFraction(offset, divisions)));
      } else if (child.tagName === "note") {
        if (findChild(child, "chord") === null && findChild(child, "grace") === null) {
          const durEl = findChild(child, "duration");
          if (durEl) {
            currentPos = currentPos.add(durationFraction(Number(durEl.textContent ?? "0"), divisions));
          }
        }
      } else if (child.tagName === "forward") {
        const durEl = findChild(child, "duration");
        if (durEl) {
          currentPos = currentPos.add(durationFraction(Number(durEl.textContent ?? "0"), divisions));
        }
      } else if (child.tagName === "backup") {
        const durEl = findChild(child, "duration");
        if (durEl) {
          currentPos = currentPos.subtract(durationFraction(Number(durEl.textContent ?? "0"), divisions));
          if (currentPos.isNegative()) currentPos = Fraction.ZERO;
        }
      }
    }

    // Attach the captured tempo-text directive to the measure's tempo. MNX has
    // no tempo-text field, so it rides along as a viritura vendor extension
    // (`_x.viritura.text`) on the first tempo of the measure.
    if (tempoText !== undefined && gm.tempos?.length) {
      const tempo = gm.tempos[0]!;
      if (!tempo._x) tempo._x = { viritura: {} };
      tempo._x.viritura["text"] = tempoText;
      // When a written tempo text is present (e.g. "Molto moderato"), hide the
      // numeric metronome mark if requested. Metronome marks are typical of
      // modern repertoire; many earlier works carry a verbal tempo only, and
      // their bpm is often an implicit playback value the exporter added rather
      // than an engraved marking. Tagging `showMetronomeMark: false` keeps the
      // tempo audible for playback while engraving the text alone.
      if (hideMetronomeWhenTempoText) {
        tempo._x.viritura["showMetronomeMark"] = false;
      }
    }
    if (orderedTempos.some((tempo) => tempo.bpm === undefined)) {
      (gm._x ??= { viritura: {} }).viritura.tempos = orderedTempos.map((tempo) => {
        if ("_x" in tempo) {
          const { _x, ...instruction } = tempo;
          return { ...instruction, ..._x?.viritura };
        }
        return tempo;
      });
      delete gm.tempos;
    }

    // Barlines and repeats
    for (const bl of findChildren(mxmlMeasure, "barline")) {
      const location = bl.getAttribute("location") ?? "right";
      const barStyle = findChild(bl, "bar-style");
      const repeat = findChild(bl, "repeat");
      const endingEl = findChild(bl, "ending");

      if (repeat) {
        const direction = repeat.getAttribute("direction");
        const times = repeat.getAttribute("times");
        if (direction === "forward") {
          gm.repeatStart = {};
        } else if (direction === "backward") {
          const repeatEnd: { times?: number } = {};
          if (times) {
            const t = parseInt(times, 10);
            if (t > 0) repeatEnd.times = t;
          }
          gm.repeatEnd = repeatEnd;
        }
      } else if (barStyle && location === "right") {
        const style = BARLINE_STYLE_MAP[barStyle.textContent ?? "regular"] ?? "regular";
        if (style !== "regular") {
          gm.barline = { type: style };
        }
      }

      // Volta endings
      if (endingEl) {
        const endingType = endingEl.getAttribute("type");
        if (endingType === "start") {
          const numberAttr = endingEl.getAttribute("number") ?? "1";
          const numbers = numberAttr
            .split(/[,\s]+/)
            .map((s) => parseInt(s.trim(), 10))
            .filter((n) => !isNaN(n));
          gm.ending = {
            duration: 1, // will be updated by ending stop
            numbers: numbers.length > 0 ? numbers : [1],
          };
          const color = normalizeMusicXmlColor(endingEl.getAttribute("color"));
          if (color) gm.ending.color = color;
        }
      }
    }

    globalMeasures.push(gm);
  }

  // Post-process: fix ending durations by scanning for stop markers
  let activeEndingStart = -1;
  for (let mi = 0; mi < globalMeasures.length; mi++) {
    const gm = globalMeasures[mi]!;
    if (gm.ending) {
      activeEndingStart = mi;
    }

    // Check if this measure has an ending stop
    const mxmlMeasure = firstPartMeasures[mi]!;
    for (const bl of findChildren(mxmlMeasure, "barline")) {
      const endingEl = findChild(bl, "ending");
      if (endingEl) {
        const endingType = endingEl.getAttribute("type");
        if ((endingType === "stop" || endingType === "discontinue") && activeEndingStart >= 0) {
          const startGm = globalMeasures[activeEndingStart]!;
          if (startGm.ending) {
            startGm.ending.duration = mi - activeEndingStart + 1;
            if (endingType === "discontinue") startGm.ending.open = true;
          }
          activeEndingStart = -1;
        }
      }
    }
  }

  // Fix: ensure concert-pitch key from a non-transposing part
  if (currentKey === null && globalMeasures.length > 0) {
    for (const partEl of partEls) {
      const m1 = findChild(partEl, "measure");
      if (!m1) continue;
      const a = findChild(m1, "attributes");
      if (!a) continue;
      const t = findChild(a, "transpose");
      const k = findChild(a, "key");
      if (!t && k) {
        const fifthsText = childText(k, "fifths");
        if (fifthsText !== null) {
          globalMeasures[0]!.key = { fifths: parseInt(fifthsText, 10) };
          break;
        }
      }
    }
  }

  return globalMeasures;
}
