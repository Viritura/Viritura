import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { filterCategories } from "../components/SettingsDialog/categoryFilter";
import { availableCategories } from "../components/SettingsDialog/settingsCategories";
import { InstrumentProfilesPanel } from "../instrumentProfiles";

afterEach(cleanup);

describe("InstrumentProfilesPanel", () => {
  it("lists only built-in sounds in the browser", () => {
    render(<InstrumentProfilesPanel desktop={false} />);

    expect(screen.getByText("The default SoundFont instruments. Always available.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New profile" })).toBeNull();
    expect(screen.queryByText(/VST/)).toBeNull();
    expect(filterCategories(availableCategories(), "vst")).toEqual([]);
  });

  it("offers VST profile creation on desktop", () => {
    render(<InstrumentProfilesPanel desktop />);

    expect(screen.getByRole("button", { name: "New profile" })).toBeTruthy();
  });
});
