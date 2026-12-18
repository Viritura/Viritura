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
        <h2 id="format-differences-title">Why MNX, when MusicXML already exists?</h2>
        <p>
          MusicXML was designed to move a finished score from one notation program to another, and it does that well.
          MNX comes from the same W3C community group and builds on two decades of MusicXML experience, but it answers a
          different question: what should a score look like if it is meant to be kept, edited, and built on directly?
        </p>
        <div className="converter-guide__details">
          <div>
            <h3>A file you work in, not just export</h3>
            <p>
              MusicXML is usually a copy made on the way out of an application. MNX is designed to be the score itself,
              so it can be opened, edited, and saved again without becoming a lossy snapshot.
            </p>
          </div>
          <div>
            <h3>One way to write each idea</h3>
            <p>
              MusicXML often allows the same music to be written several ways, so programs read the same file
              differently. MNX aims for one clear representation, so a score means the same thing wherever it opens.
            </p>
          </div>
          <div>
            <h3>Easier for software to build on</h3>
            <p>
              MNX uses JSON, the everyday format of web and app development. That makes it simpler to write tools,
              scripts, and online services that read and change scores, and to compare versions of a score over time.
            </p>
          </div>
          <div>
            <h3>One score, many layouts</h3>
            <p>
              MNX keeps the music separate from how it is laid out, so a full score and every instrumental part can come
              from the same source instead of drifting apart as separate files.
            </p>
          </div>
        </div>
        <p>
          MusicXML has broad support and remains the safer choice for exchange between existing notation applications.
          MNX is still a draft with a much smaller software ecosystem, which is why converting into it, and keeping your
          original files, is the sensible way to start.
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
