import { editorUrl } from "../../siteLinks";

export function ConverterGuide() {
  return (
    <article className="converter-guide" aria-labelledby="converter-guide-title">
      <header className="converter-guide__heading">
        <span className="converter-section-kicker">About the conversion</span>
        <h2 id="converter-guide-title">Why convert your scores to MNX?</h2>
        <p>
          MNX is an open music notation format from the W3C Music Notation Community Group, and the working format used
          by Viritura. This converter reads MusicXML files and Finale <code>.musx</code> files, maps the notation into
          MNX, and reports source details that need review.
        </p>
      </header>

      <FinaleConversionSection />

      <section aria-labelledby="format-differences-title">
        <h2 id="format-differences-title">How MusicXML and MNX differ</h2>
        <p>
          MusicXML is XML designed first for exchange between notation programs. Its structure uses an ordered stream of
          notes and directions. MNX uses JSON and makes several musical relationships explicit: voices are sequences,
          notes sounding together belong to one event, and objects such as ties and slurs can point to their
          destinations.
        </p>
        <div className="converter-guide__details">
          <div>
            <h3>Chords</h3>
            <p>
              MusicXML writes chord notes as adjacent note elements and marks the later notes as part of the chord. MNX
              places the notes together in one event, with one duration and rhythmic position.
            </p>
          </div>
          <div>
            <h3>Voices</h3>
            <p>
              MusicXML can move its reading position backward to begin another voice. MNX stores simultaneous voices as
              separate sequences within the measure.
            </p>
          </div>
          <div>
            <h3>Tuplets</h3>
            <p>
              MusicXML describes tuplet timing on notes and uses start and stop notation for the visible group. MNX
              represents a tuplet as a container with its own content and rhythmic relationship.
            </p>
          </div>
          <div>
            <h3>Layouts</h3>
            <p>
              MusicXML carries print and positioning information for reconstructing an exported score. MNX can define
              layouts separately from source parts, allowing the same music to be arranged in more than one form.
            </p>
          </div>
        </div>
        <p>
          MusicXML has broad support and remains the safer choice for exchange between existing notation applications.
          MNX has a more direct shape for many relationships and is intended to be usable as a working document, but it
          is still a draft with a much smaller software ecosystem.
        </p>
      </section>

      <section aria-labelledby="converter-coverage-title">
        <h2 id="converter-coverage-title">What carries into MNX</h2>
        <p>
          The MusicXML converter handles the basic structure needed to keep working on a score: parts and staves, notes
          and rests, chords, multiple voices, tuplets, ties, slurs, lyrics, clefs, key and time signatures, tempo,
          repeats, and common articulations. It also maps supported transposing instruments and multi-staff parts.
        </p>
        <p>
          Some MusicXML details do not have a standard MNX equivalent. With Viritura extensions enabled, supported
          details can be retained in <code>_x.viritura</code> data. The{" "}
          <strong>MusicXML extensions and import limitations</strong> panel above gives examples of native MNX mappings,
          details that need extensions, and details the converter does not fully preserve.
        </p>
        <p>
          Finale files go through Denigma instead, so the MusicXML settings do not apply to them. Anything Denigma
          cannot carry across, or carries only partly, is listed in the file&rsquo;s Diagnostics tab.
        </p>
      </section>

      <section aria-labelledby="converter-settings-guide-title">
        <h2 id="converter-settings-guide-title">Choose the output you want</h2>
        <div className="converter-guide__details">
          <div>
            <h3>Viritura extensions</h3>
            <p>
              Leave extensions on when the destination is Viritura and retaining supported source-specific notation
              matters. Turn them off to produce strict MNX output.
            </p>
          </div>
          <div>
            <h3>Stem directions</h3>
            <p>
              Keep explicit MusicXML stems to follow the source, or ask Viritura to recompute them from voice and pitch.
              Stemless and double-stemmed events need review.
            </p>
          </div>
          <div>
            <h3>Tempo text</h3>
            <p>
              Keep the numeric metronome value visible, or retain it for playback while written tempo text leads the
              printed result.
            </p>
          </div>
        </div>
      </section>

      <section aria-labelledby="conversion-review-title">
        <h2 id="conversion-review-title">Review before you continue</h2>
        <p>
          Preview shows whether the converted score looks right. Diagnostics list details omitted or approximated for
          the selected file. MNX Output shows the generated document itself with live MNX Schema validation.
        </p>
        <p>
          Switch between concert pitch (the sound you hear) and written pitch (what each player reads) to check
          transposing instruments. This changes only the preview, not playback or the MNX download.
        </p>
        <p>
          A valid MNX document can still differ from the source. Use the preview and diagnostics together before
          treating the conversion as finished.
        </p>
      </section>

      <section className="converter-guide__questions" aria-labelledby="converter-questions-title">
        <h2 id="converter-questions-title">Common questions</h2>
        <details>
          <summary>What is an MXL file?</summary>
          <p>
            An <code>.mxl</code> file is compressed MusicXML. It contains the same kind of notation data as an
            uncompressed MusicXML document, packaged into a smaller file for sharing.
          </p>
        </details>
        <details>
          <summary>How can I open a Finale file without Finale?</summary>
          <p>
            Drop your <code>.musx</code> file on this page. You will see an engraved preview of the score, and you can
            download it as an MNX file. No Finale installation, license, or MusicXML export is needed.
          </p>
          <p>
            To keep working on the score, open the <a href={editorUrl}>Viritura editor</a>, choose{" "}
            <strong>File → Import</strong>, and select the same <code>.musx</code> file. You can edit, play back, and
            share it from there.
          </p>
        </details>
        <details>
          <summary>Why convert Finale files to an open format?</summary>
          <p>
            A <code>.musx</code> file is a proprietary format that only Finale was ever built to read. Now that Finale
            has been discontinued, every score saved in it depends on a copy of Finale that keeps running on your
            computer. Converting to MNX turns that score into an open, documented format that is not tied to any one
            company.
          </p>
          <p>
            MNX files are readable JSON, so they work with version control, can be searched and compared, and can be
            opened by any program that implements the standard. Converting your Finale library now means your work stays
            usable no matter what happens to the software you write it in, including Viritura.
          </p>
        </details>
        <details>
          <summary>Which Finale files are supported?</summary>
          <p>
            The converter reads Finale <code>.musx</code> files up to 64 MiB, the format saved by recent versions of
            Finale. Older Finale scores saved as <code>.mus</code> are not supported here; open them with{" "}
            <a href="https://denigma.robertgpatterson.com/">Denigma Online</a> instead.
          </p>
        </details>
        <details>
          <summary>Who makes the Finale conversion?</summary>
          <p>
            Finale conversion uses <a href="https://github.com/openmusx/denigma">Denigma</a>, an open-source project by
            Robert Patterson and Chris Roode that reads Finale files and writes MNX. Viritura runs Denigma as
            WebAssembly inside your browser. If you only need a conversion,{" "}
            <a href="https://denigma.robertgpatterson.com/">Denigma Online</a> is the project&rsquo;s own converter; use
            Viritura when you want to preview the engraved score or keep editing it.
          </p>
        </details>
        <details>
          <summary>Will the MNX score look exactly like the original?</summary>
          <p>
            Not necessarily. Pitches, rhythms, and basic score structure often transfer more reliably than individually
            positioned items. Review the preview and diagnostics before treating the result as finished.
          </p>
        </details>
        <details>
          <summary>Does conversion upload my score?</summary>
          <p>
            No. MusicXML conversion, Finale conversion, and the score preview all run locally in your browser. Your
            files stay on your device.
          </p>
        </details>
      </section>
    </article>
  );
}

function FinaleConversionSection() {
  return (
    <section aria-labelledby="finale-conversion-title">
      <h2 id="finale-conversion-title">Convert Finale files without Finale</h2>
      <p>
        Finale is no longer developed or sold, and its <code>.musx</code> files have only ever opened reliably in Finale
        itself. Years of arrangements, parts, and engraving work can end up locked behind a license you can no longer
        buy or a computer you no longer have.
      </p>
      <p>
        Drop a <code>.musx</code> file here and the converter reads it directly. You do not need Finale installed and
        you do not need to export MusicXML first. Notes, rhythms, voices, parts, lyrics, articulations, and dynamics
        come across into MNX, an open, documented, plain-text format that is not tied to any one program.
      </p>
      <p>
        Finale conversion is powered by <a href="https://github.com/openmusx/denigma">Denigma</a>, an open-source Finale
        reader by Robert Patterson and Chris Roode. It runs entirely in your browser, so unpublished work never leaves
        your device.
      </p>
      <p className="converter-guide__note">
        Finale is a trademark of MakeMusic, Inc. Viritura and Denigma are not affiliated with or endorsed by MakeMusic.
      </p>
    </section>
  );
}
