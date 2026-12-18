import { act } from "react";
import { createRoot } from "react-dom/client";
import { assert, expect, it, vi } from "vitest";
import { MusicXmlConverterPage } from "./MusicXmlConverterPage";

vi.mock("@viritura/score-viewer-react", () => ({
  ScoreViewer: () => <div data-score-preview />,
  loadEngine: vi.fn().mockResolvedValue(undefined),
}));

const MUSICXML = `
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Flute</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note>
    </measure>
  </part>
</score-partwise>`;

it("keeps the standalone converter mounted and shows the preview after a MusicXML upload", async () => {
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
    transfer.items.add(new File([MUSICXML], "flute.musicxml", { type: "application/vnd.recordare.musicxml+xml" }));
    input.files = transfer.files;

    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(container.textContent).toContain("flute.musicxml");
    expect(container.textContent).toContain("Download .mnx");
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(container.querySelector("[data-score-preview]")).not.toBeNull();
    });
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
