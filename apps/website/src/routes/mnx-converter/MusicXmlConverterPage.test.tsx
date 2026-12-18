import { act } from "react";
import { createRoot } from "react-dom/client";
import { convertMusicXmlToMnx } from "@viritura/musicxml";
import { createMusxImporter } from "@viritura/musx-import";
import { ScoreViewer } from "@viritura/score-viewer-react";
import { assert, expect, it, vi } from "vitest";
import { MusicXmlConverterPage } from "./MusicXmlConverterPage";

vi.mock("@viritura/score-viewer-react", () => ({
  ScoreViewer: vi.fn(() => <div data-score-preview />),
  loadEngine: vi.fn().mockResolvedValue(undefined),
}));

const convertMusx = vi.fn();
vi.mock("@viritura/musx-import", () => ({
  MAX_MUSX_BYTES: 64 * 1024 * 1024,
  createMusxImporter: vi.fn(() => ({ convert: convertMusx, terminate: vi.fn() })),
}));

const MUSICXML = `
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Clarinet</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
        <transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose>
      </attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;

it("previews a MusicXML upload in concert and written pitch without changing its download", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", async () => new Response("RIFF\0\0\0\0sfbk"));
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);

  try {
    await act(async () => root.render(<MusicXmlConverterPage />));
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    assert(input, "Expected a file picker");
    const transfer = new DataTransfer();
    transfer.items.add(new File([MUSICXML], "clarinet.musicxml", { type: "application/vnd.recordare.musicxml+xml" }));
    input.files = transfer.files;

    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(container.textContent).toContain("clarinet.musicxml");
    const download = [...container.querySelectorAll("button")].find((button) => button.textContent === "Download .mnx");
    assert(download, "Expected the converted score to be downloadable");
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(container.querySelector("[data-score-preview]")).not.toBeNull();
    });

    const concert = container.querySelector<HTMLInputElement>('input[value="concert"]');
    const written = container.querySelector<HTMLInputElement>('input[value="written"]');
    assert(concert && written, "Expected concert and written pitch options");

    const viewerDocument = () => vi.mocked(ScoreViewer).mock.lastCall?.[0].mnx;
    const concertDocument = viewerDocument();
    expect(concert.checked).toBe(true);
    expect(concertDocument).toMatchObject({
      parts: [{ transposition: { interval: { halfSteps: 2, staffDistance: 1 } } }],
      scores: [{ layout: "full-score" }],
    });

    await act(async () => written.click());
    expect(written.checked).toBe(true);
    expect(viewerDocument()).toMatchObject({ scores: [{ layout: "full-score", useWritten: true }] });

    const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:clarinet");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    download.click();
    const downloadBlob = createUrl.mock.lastCall?.[0];
    assert(downloadBlob instanceof Blob, "Expected the download to contain an MNX document");
    expect(JSON.parse(await downloadBlob.text())).toEqual(concertDocument);

    await act(async () => concert.click());
    expect(concert.checked).toBe(true);
    expect(viewerDocument()).toBe(concertDocument);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it("converts a Finale file with Denigma and reports what it could not preserve", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", async () => new Response("RIFF\0\0\0\0sfbk"));
  convertMusx.mockResolvedValue({
    mnxJson: JSON.stringify(convertMusicXmlToMnx(MUSICXML)),
    gapReport: { schemaVersion: 8, producer: { name: "denigma", version: "4.0.0", commit: "test" }, gaps: [] },
    gapOutcomes: [{ gapIndex: 0, type: "smartShape", disposition: "unhandled", reason: "no MNX equivalent" }],
    diagnostics: [{ severity: "warning", message: "Unknown font substituted." }],
    denigmaVersion: "4.0.0",
    denigmaCommit: "test",
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);

  try {
    await act(async () => root.render(<MusicXmlConverterPage />));
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    assert(input, "Expected a file picker");
    expect(input.accept).toContain(".musx");
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array([0x50, 0x4b, 3, 4])], "symphony.musx"));
    input.files = transfer.files;

    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });

    await vi.waitFor(async () => {
      await act(async () => {});
      expect(container.querySelector("[data-score-preview]")).not.toBeNull();
    });
    expect(createMusxImporter).toHaveBeenCalledOnce();
    expect(convertMusx).toHaveBeenCalledWith(expect.any(ArrayBuffer), "symphony.musx", { includeTempoTool: true });
    expect(container.querySelector(".result-tab-badge")?.textContent).toBe("2");

    const diagnosticsTab = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.startsWith("Diagnostics"),
    );
    assert(diagnosticsTab, "Expected a diagnostics tab");
    await act(async () => diagnosticsTab.click());
    expect(container.textContent).toContain("Unknown font substituted.");
    expect(container.textContent).toContain("Finale smartShape was not preserved: no MNX equivalent");

    const musicXmlOption = container.querySelector<HTMLInputElement>('.converter-options input[type="checkbox"]');
    assert(musicXmlOption, "Expected a MusicXML conversion setting");
    await act(async () => musicXmlOption.click());
    expect(convertMusx).toHaveBeenCalledOnce();

    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      expect(this.download).toBe("symphony.mnx");
    });
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:symphony");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const download = [...container.querySelectorAll("button")].find((button) => button.textContent === "Download .mnx");
    assert(download, "Expected the converted Finale score to be downloadable");
    download.click();
    expect(anchorClick).toHaveBeenCalledOnce();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
