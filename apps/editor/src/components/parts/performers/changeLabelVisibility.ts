type Visibility = "inherit" | "show" | "hide";

export function changeLabelVisibilityValue(shown: boolean | undefined): Visibility {
  return shown === undefined ? "inherit" : shown ? "show" : "hide";
}

export function parseChangeLabelVisibility(value: string): boolean | undefined {
  return value === "show" ? true : value === "hide" ? false : undefined;
}

export function changeLabelVisibilityOptions(shownByHouseStyle: boolean): { value: Visibility; label: string }[] {
  return [
    { value: "inherit", label: `Use house style (${shownByHouseStyle ? "shown" : "hidden"})` },
    { value: "show", label: "Show" },
    { value: "hide", label: "Hide" },
  ];
}
