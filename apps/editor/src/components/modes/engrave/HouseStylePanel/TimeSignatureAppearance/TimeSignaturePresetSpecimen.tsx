import { TimeSignatureStaffPreview } from "../../../../palette";
import type { TimeSignaturePreset } from "./timeSignatureAppearanceModel";
import styles from "./TimeSignatureAppearance.module.css";

/** Two-staff specimen showing how a time-signature preset engraves. */
export function TimeSignaturePresetSpecimen({ id }: { id: TimeSignaturePreset["id"] }) {
  const common = {
    count: 4,
    unit: 4,
    staffCount: 2,
    width: 124,
    signatureX: 16,
    staffStart: 10,
    staffEnd: 118,
    className: styles.presetSpecimen,
  } as const;

  switch (id) {
    case "standard":
      return <TimeSignatureStaffPreview {...common} />;
    case "largePerStaff":
      return <TimeSignatureStaffPreview {...common} scale={1.5} />;
    case "filmScore":
      return (
        <TimeSignatureStaffPreview
          {...common}
          scale={8}
          numeralStyle="outsideStaff"
          distribution="perGroup"
          showBracket
        />
      );
    case "aboveGroup":
      return <TimeSignatureStaffPreview {...common} distribution="perGroup" position="above" showBracket />;
  }
}
