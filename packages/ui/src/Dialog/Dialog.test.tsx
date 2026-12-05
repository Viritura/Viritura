import * as RadixDialog from "@radix-ui/react-dialog";
import * as RadixTooltip from "@radix-ui/react-tooltip";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { DialogHeader, DialogTitle } from "./Dialog";

it("includes subtitle context in the header heading without including adjacent controls", () => {
  const html = renderToStaticMarkup(
    <RadixTooltip.Provider>
      <RadixDialog.Root>
        <DialogHeader title="Percussion Map" subtitle="Orchestral Percussion" onClose={() => undefined}>
          <button>Preview</button>
        </DialogHeader>
      </RadixDialog.Root>
    </RadixTooltip.Provider>,
  );
  const heading = html.match(/<h2\b[^>]*>(.*?)<\/h2>/)?.[1];
  expect(heading).toContain("Percussion Map");
  expect(heading).toContain("Orchestral Percussion");
  expect(heading).not.toContain("Preview");
  expect(html).toContain('aria-label="Close"');
});

it("supports subtitles on compact titles and preserves title-only callers", () => {
  const html = renderToStaticMarkup(
    <RadixTooltip.Provider>
      <RadixDialog.Root>
        <DialogTitle subtitle="Full score and instrumental parts">Page Setup</DialogTitle>
        <DialogTitle>Help</DialogTitle>
      </RadixDialog.Root>
    </RadixTooltip.Provider>,
  );
  const headings = [...html.matchAll(/<h2\b[^>]*>(.*?)<\/h2>/g)].map((match) => match[1]);
  expect(headings[0]).toContain("Page Setup");
  expect(headings[0]).toContain("Full score and instrumental parts");
  expect(headings[1]).toBe("Help");
});
