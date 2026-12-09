# Legato 2 PDF import experiment

Date: 2026-12-08. Status: local experimental adapter, not a shipped PDF-import feature.

## What the paper does and does not establish

[Legato 2](https://arxiv.org/html/2607.05769v1) combines a YOLO system detector,
a system-conditioned vision-language transcriber, and rule-based ABC merging.
Prior symbolic context is left-truncated to 1,024 tokens; recognition uses a
2,048-token context. Its 113.7M **trainable** parameters do not include the frozen
vision encoder: the released transcriber contains approximately 950M parameters.

Section 2.5 tests whether supplying OMR text alongside an image helps a frontier
model answer music questions. It is not a test of exhaustive, iterative
system-by-system correction of an existing score. Section 3.1 also benchmarks
direct VLM transcription. Neither establishes that modern tool-using agents
cannot repair an Audiveris draft.

The paper names GPT-5 and Gemini 3.1 Pro, not just Gemini 3. Table 3 additionally
uses Gemini 3 Flash and GPT-5 Mini for MusiXQA. Model identities and task
differences matter more than calling all of these baselines "frontier."
The relevant extension is **OMR + source-grounded correction**, not replacing
OMR with one full-page prompt.

Use the [released implementation's results](https://github.com/guang-yng/legato)
separately from arXiv v1. The repository explicitly revises its evaluation
pipeline and some reported figures. For example, its camera quartet OMR-NED is
31.6 for Legato 2, 70.6 for Audiveris, and 94.8 for direct Gemini 3.1 Pro.
These are author-reported dataset results, not results from this experiment.
MuseScore 3.6.2 normalization is part of that measurement; merely converting
ABC with abc2xml does not reproduce those numbers.

## Archived local evidence

Read-only inspection found three November 7 Windows Copilot runs, with source
crops, raw exports, score-specific correction scripts, per-page audits, and
validation JSON still present. The initial session metadata records
`selectedModel: gpt-6.1-sol` for all three.

- Tabun, session `0b1c1351-a1d2-4b8d-a50f-36b5b75d3903`: 5 pages, 24 systems,
  87 written slots. Recorded repairs include missing chord heads, false rests,
  ties, octave spans, and both alternate-ending structures. Saved validation
  reports 13 false rests removed, 12 duplicate events merged, 111 reviewed note
  ties, zero duration mismatches, and the exact expanded itinerary of
  96 measures / 381 quarter-note beats.
- Monster, session `5429de92-fabb-4ceb-abcd-52ac0aa6056e`: 7 pages, 35 systems.
  The raw export has 145 bars; the reviewed score has 144 after removing a
  clef-related phantom bar. Saved checks cover 288 staff-measure durations,
  52 note ties without destination reattacks, four octave spans, and
  573.5 quarter-note beats.
- Tracing That Dream, session `03bf4b55-e2fa-405c-ba53-1b8a563b0ff0`: 7 pages,
  40 systems. The saved correction list includes pitch/accidental repairs,
  reconstructed measures, restored sustained voices, and an explicitly
  uncertain 8va endpoint. The completion record reports schema, duration,
  reference, and 137 tied-pitch playback checks.

The pattern was Audiveris pass 1, conversion to MNX, enlarged source-system
review against event audits, targeted edits, then schema/reference/rhythm and
playback checks. Originals and raw exports were retained. No score uploads
were performed in this investigation.

This is substantive feasibility evidence, not an independently measured
recognition-accuracy result. The reports explicitly say native rendered-score
verification was unavailable. The same agent made and checked many repairs;
there is no blinded gold score, standardized budget, or paired Legato run.
Some input screenshots are low resolution, and upscaling cannot restore detail.
Do not treat the reviewed MNX as unquestionable ground truth.

To find the evidence locally, use the session IDs under the Windows user's
`.copilot/session-state/<id>/files/` directory. Tabun's page report is beside its
originals; Monster's preserved report is `files/report.md`. Keep private score
contents, transcripts, crops, and credentials out of this repository.

## Proposed controlled experiment

Hypotheses:

1. Modern system-by-system correction substantially improves an Audiveris draft.
2. Legato 2 is a better initial draft, or reduces correction time/cost, or both.

Use five arms on identical held-out inputs:

| Arm | Initial recognition | Correction                                           |
| --- | ------------------- | ---------------------------------------------------- |
| A   | Audiveris           | None                                                 |
| B   | Legato 2            | None                                                 |
| C   | Audiveris           | Current frontier model, system by system             |
| D   | Legato 2            | The same model and review protocol as C              |
| E   | Image only          | The same model, with the same system crops and tools |

Start with 12 licensed/public-domain pages from at least six unseen pieces:
four piano, four quartet/small ensemble, and four dense orchestral pages.
Include native PDFs and scans, mid-piece excerpts without repeated meter/key
information, cross-system ties, pickups, key/clef changes, tuplets, and repeats.
Keep the archived three pieces as a separate regression set, not the primary
blind test: their corrections have already influenced protocol design.

For C/D/E, choose currently available GPT and Gemini snapshots at execution time.
Record exact IDs, dates, reasoning settings, token budgets, image resolution,
tool access, elapsed time, cost, and retries. Do not silently substitute models.
Run both families if credentials and authorized score processing are available.
This proof of concept does **not** make new paid frontier-model calls.

Freeze the protocol before scoring:

- Give every arm the same PDF rasterization and page order. Audiveris may need
  documented DPI normalization, as in the paper's Appendix B.
- Use a manually verified common system map for the primary correction
  comparison. Evaluate native detector errors separately, including missed
  systems and incorrect multi-page ordering.
- Review every system, with neighboring-system context, explicit inherited
  meter/key/clef/ottava state, and readable symbolic events. Permit at most two
  correction passes per system and one boundary-validation pass, with identical
  token/tool/time caps across C/D/E.
- Require structured patches, reasons tied to source evidence, and explicit
  uncertainty. Never fill unclear notes merely to make durations pass.
- Validate schema, references, measure durations, spelled tie endpoints,
  sounding pitch, and repeat-expanded playback after patches. Render the
  resulting score and inspect it against the original, not only an event dump.
- Randomize arm order and hide other arms' corrections. Obtain independently
  prepared/adjudicated reference transcriptions before final scoring.

Primary endpoints are notation OMR-NED and blinded human correction minutes per
page. Report pitch/onset/duration error, lost/extra bars and staves, ties,
accidentals, octave spans, text, part identities, and playback itinerary
separately. Score both the pre-import MusicXML and the final MNX so importer
losses cannot be attributed to the recognizer. Use the same pinned
MuseScore/musicdiff pipeline for every OMR-NED arm; score Viritura-specific
semantics separately. Count failed/partial documents rather than excluding them.

Suggested pilot continuation rule: D must preserve 100% of source systems and
pass schema/reference/duration checks, with no critical part/bar/repeat loss,
then either reduce paired OMR-NED by at least 20% relative to C or stay within
two absolute OMR-NED points while reducing median review time/cost by at least
30%. Report paired per-piece results and uncertainty intervals; 12 pages are a
pilot, not evidence of universal superiority.

## Local implementation

The experimental [runner](../../tools/legato-import/transcribe.py) creates:

```text
PDF -> 200-DPI image -> YOLO systems -> conditional ABC
    -> strict all-system merge -> upstream ABC cleanup -> abc2xml
    -> existing Viritura MusicXML converter -> validated .mnx
```

The [MNX adapter](../../tools/legato-import/index.ts) uses existing package
barrels, enables vendor extensions, records conversion/parser diagnostics,
rejects empty or error-bearing imports, and validates the editor
parse/serialize round-trip. It marks results unreviewed and warns when the
initial meter is absent, rather than inventing one. This does not certify
recognition accuracy.
No application import menu or production service has been changed.

Two deliberate deviations from the released inference helper:

- Decode byte-fallback characters without discarding them as "special" tokens,
  following the Space implementation. Otherwise letters such as J and
  non-ASCII text can disappear.
- Call the strict all-system merge. The convenience merger can silently discard
  terminal systems until something parses. An import experiment must fail
  visibly instead of reporting a partial score as complete.

Retain per-system raw ABC/crops, merged raw ABC, cleaned ABC, MusicXML, MNX,
diagnostics, source SHA-256, pinned revisions, and timings. Upstream cleanup
can repair syntax, alter labels, and pad/truncate voices; keep its input and
output separately and review those changes. The model's output remains
**unreviewed** even when schema checks pass.

### Setup and run

Clone upstream outside the Viritura checkout:

```bash
git clone https://github.com/guang-yng/legato.git "$HOME/legato"
git -C "$HOME/legato" checkout 052c3b9701188d7bc1f3f3295294372796b8a418
python3 -m venv "$HOME/.venvs/legato"
source "$HOME/.venvs/legato/bin/activate"
# Install the appropriate PyTorch + torchvision build for the hardware first.
pip install -r tools/legato-import/requirements.txt
hf auth login
```

Accept access at [the gated model page](https://huggingface.co/guang-yang/legato-2)
and use a read-only token entered into the CLI's hidden prompt. Never put tokens
in commands, repository files, or chat. The runner downloads the pinned snapshot
`b45b36b9ed254c62b771da5d0bfd463f8fa87113` into the normal Hugging Face cache.

From the Viritura root, after `pnpm install --frozen-lockfile`:

```bash
python tools/legato-import/transcribe.py /absolute/path/score.pdf \
  --upstream "$HOME/legato" --output /absolute/path/new-run
```

The output directory must not already exist. GPU is required by default; use
`--device cpu` explicitly for CPU inference. Open the resulting `score.mnx` in
Viritura using its existing file-opening flow. To test only the import boundary:

```bash
pnpm exec tsx tools/legato-import/index.ts input.musicxml output.mnx report.json
```

### Ubuntu / AMD WSL GPU setup used here

The machine has an RX 7900 XTX, not an NVIDIA GPU. `/dev/dxg` was already
available. Installed ROCm 7.2.1 HIP/HSA/math libraries and ROCDXG 1.2.2, with no
Linux display/kernel driver and no Windows/WSL restart. PyTorch uses the `cuda`
device API for ROCm too; that name does not imply NVIDIA hardware.

Persistent login-shell configuration is in `/etc/profile.d/rocm-wsl.sh`;
runtime search paths are in `/etc/ld.so.conf.d/rocm-wsl.conf`. Existing shells
can run `source /etc/profile.d/rocm-wsl.sh`. This enables
`HSA_ENABLE_DXG_DETECTION=1` and includes both `/opt/rocm-7.2.1/lib` and
`/opt/rocm/lib`, because the WSL bridge and ROCm packages install separately.
ROCm's lightweight PyTorch wheel also needs the native math libraries.

The isolated experiment environment uses AMD's Python 3.12 wheels:

```bash
pip install \
  'https://repo.radeon.com/rocm/manylinux/rocm-rel-7.2.1/torch-2.9.1%2Brocm7.2.1.lw.gitff65f5bc-cp312-cp312-linux_x86_64.whl' \
  'https://repo.radeon.com/rocm/manylinux/rocm-rel-7.2.1/torchvision-0.24.0%2Brocm7.2.1.gitb919bd0c-cp312-cp312-linux_x86_64.whl' \
  'https://repo.radeon.com/rocm/manylinux/rocm-rel-7.2.1/triton-3.5.1%2Brocm7.2.1.gita272dfa8-cp312-cp312-linux_x86_64.whl'
```

PyTorch differs from upstream's 2.6.0 pin for AMD's validated runtime. This is
an inference compatibility experiment, not an exact paper-environment
reproduction. Follow [AMD's WSL guide](https://rocm.docs.amd.com/projects/radeon-ryzen/en/docs-7.2.1/docs/install/installrad/wsl/howto_wsl.html)
and [PyTorch instructions](https://rocm.docs.amd.com/projects/radeon-ryzen/en/docs-7.2.1/docs/install/installrad/native_linux/install-pytorch.html)
for other systems. System installations occupy approximately 17 GB, in
addition to the Python environment, package caches, and model weights.

### License boundary

The public code is MIT, but that does not make the entire pipeline MIT.
The [model card](https://huggingface.co/guang-yang/legato-2) identifies the
transcriber as Llama 3.2 Community License and the YOLO detector as AGPL-3.0.
The Space and Ultralytics also have AGPL considerations. Keep this local,
optional, and out of the production dependency graph pending license review.
No weights, upstream source copies, private scores, or credentials are vendored.

## Measured proof-of-concept result

Input: the Space's Schubert _Death and the Maiden_, movement IV example,
wrapped locally in a one-page raster PDF. This exercises the PDF path but is
not a native-vector PDF test or a representative accuracy benchmark.

Code revision: `052c3b9701188d7bc1f3f3295294372796b8a418`.
Model revision: `b45b36b9ed254c62b771da5d0bfd463f8fa87113`.
GPU: AMD Radeon RX 7900 XTX.

The first attempt transcribed five systems but abc2xml produced no XML for an
unclosed generated staff-group bracket. Adding the demo's existing
`cleanup_abc` step made the complete pipeline succeed. Both attempts remain
separate; raw predictions were not overwritten.

The final strict-merge run took **111.6 seconds** including 11.9 seconds model
loading and 98.3 seconds rasterization/recognition/ABC conversion. An earlier
successful run took 81.8 seconds; these are illustrative timings on a shared
development machine, not a controlled latency benchmark. The final run detected and
transcribed **5 systems**, importing **48 measures and 869 main-note heads**.
All four staves are present, but grouped as **one four-staff part named Piano**,
not four separately identified quartet instruments. The source excerpt has no
printed time signature, and the prediction uses `M:none`; inherited meter
must be supplied/reviewed rather than invented.

MNX schema and editor parse/serialize schema checks pass. There are **626
informational unknown-field diagnostics**, predominantly redundant per-note
staff fields plus text; this is not a zero-diagnostic or lossless import.
Revalidating with the final adapter also emits one explicit missing-meter warning.

The resulting MNX was opened through the editor's existing file-drop flow and
visually verified to render on Canvas with all four staves. This revealed a
material downstream issue: absent inherited meter, the editor's normal
beat-count repair assumes 4/4 and adds end-of-bar rests. The screenshot confirms
renderability, **not faithful rhythm**. Recover the inherited meter from source
context before relying on editing or playback. The untouched generated MNX and
MusicXML remain available separately from this repaired editor view.

### One-page system-review follow-up

The same five-system scan was run through Audiveris 5.11, then reviewed in two
different ways. GPT-6.2-Sol received the source page, enlarged system crops,
Audiveris event audits, and the inherited 6/8/key/instrument context. It could
not inspect Legato output or the reference. It transcribed all five systems
from the image, using Audiveris as a scaffold, and recorded 153 correction
entries. Its rebuilt MusicXML has 48 measures and 852 noteheads; all 192
part-measures pass the 6/8 duration check. Review and validation took about
2 minutes 17 seconds. This was source-grounded visual correction, not merely
patching the remaining Audiveris discrepancies.

Legato is not instruction-following, so its reviewer arm was implemented as a
teacher-forced likelihood comparison, not a claim that the model can proofread
in natural language. For 110 aligned measure/instrument cells where the
Audiveris and Legato event readings differed, each candidate was rendered in
Legato's ABC dialect and scored against the system image, conditioned on the
accepted preceding systems. The Audiveris-starting run chose Legato in 106
cells and Audiveris in four. Nine Legato measures had no Audiveris match,
mostly where Audiveris merged bars. The Legato-starting run chose Legato in
all 110 cells, effectively returning its original transcription. The two runs
took 4 minutes 53 to 57 seconds each (115 scoring calls apiece).

Scores use the OpenScore CC0 transcription of the same edition, with two
explicit visual adjudications: the source has a 48th, final full-rest measure
missing from OpenScore, and the second violin's repeated m9 note is D5 rather
than the encoded E5. The benchmark reference was extended by that rest measure
and corrected for the three repeated m9 noteheads. It contains 852 noteheads.
The remaining m29 difference is one viola pitch (reference C5, Sol B4).
This is still a one-page reference comparison with limited adjudication, not OMR-NED.
Legato may also have seen OpenScore quartet data during training, so the
reference is not guaranteed independent of the model.

| Arm                                   | Exact note F1 | Perfect measures | Output noteheads | Recognition and review time |
| ------------------------------------- | ------------: | ---------------: | ---------------: | --------------------------- |
| Audiveris                             |        0.4654 |             2/48 |              940 | 69 s                        |
| Legato 2                              |        0.8913 |            24/48 |              869 | 111.6 s                     |
| Audiveris + GPT-6.2-Sol visual review |    **0.9988** |        **47/48** |              852 | 69 s + about 137 s          |
| Audiveris + Legato likelihood review  |        0.8807 |            23/48 |              858 | 69 s + 296.8 s              |
| Legato + Legato likelihood review     |        0.8913 |            24/48 |              869 | 111.6 s + 292.9 s           |
| Legato + GPT-6.2-Sol visual review    |    **1.0000** |        **48/48** |              852 | 111.6 s + 161 s             |
| Legato + GPT-6.2-Sol verify-only      |    **1.0000** |        **48/48** |              852 | 111.6 s + 169 s             |
| GPT-6.2-Sol image only                |    **1.0000** |        **48/48** |              852 | 148 s                       |

Exact note F1 matches spelled pitch including octave, onset, and duration after
dynamic-programming measure alignment. The Sol arm has one remaining note
substitution; the other 47 measures match the amended reference. The Legato
reviewer did not improve either starting transcription: from Audiveris it
slightly reduced F1 compared with raw Legato, and from Legato it made no
changes. Its image-conditioned token likelihood is therefore not a substitute
for source-grounded, instruction-following review on this example.

Two further Sol arms started from Legato's output, split losslessly into four
parts with Legato's own system breaks. Both had the same page, crops, context,
and isolation rules as the Audiveris arm. The first used the identical review
prompt, with only the draft source swapped. The second was told the draft was
usually right and asked to verify it, change only demonstrable errors, and zoom
only into flagged spots. Both produced the amended reference exactly. They
also independently read the m29 viola note as C5, supporting the reference
over the Audiveris-started review.

The better draft did not make review cheaper. Each Sol run used a similar
number of tool calls (30 to 32). Each also consumed a similar number of tokens
(sub-agent totals including cached input): 712,384 from Audiveris,
689,119 from Legato with the full prompt, and 918,639 for verify-only. The
reviewer cannot tell which of Legato's 869 noteheads are wrong without
inspecting every system, so the visual read dominates cost whichever draft it
checks. The verify-only arm still changed note content in 59 part-measures and
spent extra effort restoring directions and checking beams. The better draft
reduced corrections (55 versus 153 entries for the same full prompt). It
removed the last remaining error. On this page, a stronger first pass improved
accuracy, not cost. Savings would require the reviewer to skip material, for
example by trusting regions where two independent engines agree and sending
only disagreements and duration failures for visual review. A retrospective
check on this page: of the 192 measure/instrument cells, Audiveris and Legato
disagreed in 146 (counting all four instruments where Legato measures had no
Audiveris match). Those 146 cells contained all 45 Legato error cells, so the
routing missed nothing. It still left 76% of the page for review, because
Audiveris is too weak a second opinion to clear much material. The routing
policy and its actual review cost remain untested.

#### Observed recognition strengths and failure modes

The paired observations are from one Schubert quartet page. Only
Audiveris was run on the [three archived piano scores](#archived-local-evidence);
those reviews reveal recurring problems but do not give comparative error
rates or independently verified accuracy.

- **Audiveris strengths:** Four of the five Schubert systems had a one-to-one
  bar map (37 of the 48 printed bars). Its MusicXML included horizontal
  positions on 958 of 962 note/rest entries. Sol could use those positions to
  slice the incorrectly merged system during reconstruction. The archived
  piano exports likewise provided a scaffold for system-by-system review.
- **Audiveris failures:** In Schubert's fourth system, it collapsed 11 printed
  bars into two MusicXML measures covering the same span and assigned some
  staves to the wrong parts. The archived piano reviews repeatedly found
  phantom rests or voices, missing chord notes or sustained voices, incorrect
  rhythms, and incomplete ties within chords. Missed clef or octave changes
  could affect several subsequent bars. Two false fermatas from the raw
  exports survived the first Sol review and were caught by the user. Both
  added unwanted playback holds despite correct written bar lengths.
- **Legato 2 strengths:** It detected all five Schubert systems and retained
  all 48 bars in order. All four staves were present, and after a lossless
  split into four parts, Sol could audit each bar without reconstructing the
  measure map. The raw draft matched the reference notes in 24 of 48 complete
  bars, compared with two for Audiveris.
- **Legato 2 failures:** Most corrections were inside otherwise plausible
  bars: wrong ledger-line pitches or accidentals, extra or missing notes in
  chords, and occasional missing notes or wrong durations. Of the 45
  part-measures with an exact-note mismatch, **41 still added up to 6/8**.
  Summing event durations against the supplied meter, counting each chord once,
  flagged only four.
  The draft also encoded some whole-measure rests as dotted half rests.
  Separately, the raw export grouped the four staves as one Piano part and
  lacked the inherited meter; these are structure/context issues, not note
  recognition errors. This page does not test Legato on the ties, octave
  spans, or repeat navigation found in the archives.

Audit bar and staff alignment first, then compare pitches, chord membership,
and notation against the source even when durations balance. Use duration
checks to flag some errors, not to clear a bar from review.

#### Image-only Sol with a freely chosen output format

A fresh GPT-6.2-Sol agent received only the original 1024 by 1412 page image
and the same inherited key, meter, instrument, and five-system context. It
received no OMR draft, audits, pre-made system crops, reference notes, or prior
results. It could crop and enlarge the page itself and choose its own output
format, with the same maximum of two passes per system and one boundary check.

It chose compact plain text: one row per measure, four instrument columns,
explicit absolute spelled pitches, bracketed chords, and durations in eighth
notes. Accidentals are absolute, not inferred from key or bar-local state.
The output omits dynamics and articulations beyond the opening tempo.
A separate scoring adapter used the agent's parser to map the frozen output
directly to the existing evaluator's pitch/onset/duration tuples, without
correcting notes or requiring a MusicXML export.

All 852 noteheads matched the amended reference, with exact note F1 1.0000
and 48/48 perfect measures. Structural validation also passed for four parts,
five systems of 9, 8, 10, 11, and 10 measures, and 192/192 part-measures
filling 6/8. This metric does not establish accuracy of omitted notation.

| Sol workflow                 | Exact note F1 | Aggregate agent tokens | Tool calls | Agent elapsed time |
| ---------------------------- | ------------: | ---------------------: | ---------: | -----------------: |
| Audiveris draft, full review |        0.9988 |                712,384 |         31 |            142.7 s |
| Legato draft, full review    |        1.0000 |                689,119 |         30 |            161.4 s |
| Legato draft, verify-only    |        1.0000 |                918,639 |         32 |            169.4 s |
| Image only, chosen format    |        1.0000 |                554,933 |         24 |            148.3 s |

Image-only used about 19.5% fewer aggregate tokens than Legato plus full
review and 22.1% fewer than Audiveris plus review, with no recognition-stage
latency. These totals include cached input and are not dollar costs: a
per-agent billed input/output/cache breakdown was not obtained. Recognition
time is additional to the review-arm elapsed times above.

On this page, neither OMR scaffold was necessary to reach the best measured
note accuracy. Direct image transcription is therefore a serious baseline,
not just a fallback. However, the change combines removal of the draft,
self-selected crops, and a compact output format; it does not isolate which
factor reduced tokens. It is also one stochastic run per workflow on one
page with possible training overlap. Repeat on unseen, independently
adjudicated pages, use the same required notation coverage, and separately
measure compact-format export cost before concluding it is generally cheaper
or production-ready for Viritura import.

These are encouraging feasibility results for system-by-system visual review,
not evidence that one reviewer generalizes. Review cost was observed, not
controlled under a fixed budget; the model's training overlap
with the reference is unknown; and the benchmark is a single page from the
Legato example itself. Do not compare these numbers directly to the paper's
OMR-NED scores.

Verified GPU access with both `rocminfo` and a real PyTorch GPU matrix
multiplication. A fresh login shell also detects the RX 7900 XTX.

### Validation

- `pnpm exec tsx --test tools/legato-import/index.test.ts`: passed, 3 tests.
- `python3 -m unittest discover -s tools/legato-import -p 'test_*.py'`: passed,
  1 byte-fallback regression test.
- `pnpm --filter @viritura/musicxml test -- src/__tests__/convert.test.ts`:
  passed, 181 existing conversion tests.
- `pnpm exec eslint tools/legato-import/*.ts`: passed.
- `pnpm exec prettier --check tools/legato-import/*.ts`: passed.
- `pnpm exec tsc --noEmit --target ES2024 --module ESNext --moduleResolution bundler --strict --skipLibCheck --esModuleInterop --allowImportingTsExtensions tools/legato-import/index.ts tools/legato-import/index.test.ts`:
  passed.
- `pnpm dev:stack up editor`: passed, including a fresh optimized WASM build.
- Browser smoke test: opened the generated MNX and visually confirmed four-staff
  rendering; missing-meter repair adds rests as described above. No exhaustive
  source-versus-render accuracy review was performed.

Recommendation: continue with multi-piece, blinded paired tests using
independently adjudicated references, a fixed review budget, and the same
notation metric for every arm. This one-page result does not justify replacing
Audiveris or advertising production-quality PDF import.
