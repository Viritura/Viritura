import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipPrimitives } from "@viritura/ui";
import { afterEach, expect, it, vi } from "vitest";
import { ReaderViewPopover } from "./ReaderViewPopover";
import { useReaderViewStore } from "./readerViewStore";

vi.mock("../store/DocumentContext", () => ({ useDocument: () => ({ score: null }) }));

afterEach(() => {
  cleanup();
  useReaderViewStore.setState({ settings: { responsive: false } });
});

it("keeps navigation disabled in two columns and restores the saved one-column preference", async () => {
  const user = userEvent.setup();
  useReaderViewStore.setState({ settings: { responsive: true, columns: 2, navigation: "scroll" } });
  render(
    <TooltipPrimitives.Provider>
      <ReaderViewPopover scoreIndex={0} />
    </TooltipPrimitives.Provider>,
  );
  await user.click(screen.getByRole("button", { name: "Reader view settings" }));
  const navigation = screen.getByRole("radiogroup", { name: "Reader navigation" });
  expect(navigation.getAttribute("aria-disabled")).toBe("true");
  expect(within(navigation).getByRole("radio", { name: "Screen turns" }).getAttribute("aria-checked")).toBe("true");
  for (const radio of within(navigation).getAllByRole("radio")) {
    expect((radio as HTMLButtonElement).disabled).toBe(true);
  }
  const cover = screen.getByRole("radiogroup", { name: "Reader cover page" });
  await user.click(within(cover).getByRole("radio", { name: "On" }));
  expect(useReaderViewStore.getState().settings.coverPage).toBe("on");
  await user.click(
    within(screen.getByRole("radiogroup", { name: "Reader columns" })).getByRole("radio", { name: "One" }),
  );
  expect(navigation.getAttribute("aria-disabled")).toBe("false");
  expect(within(navigation).getByRole("radio", { name: "Vertical scroll" }).getAttribute("aria-checked")).toBe("true");
  expect(screen.queryByRole("radiogroup", { name: "Reader cover page" })).toBeNull();
});
