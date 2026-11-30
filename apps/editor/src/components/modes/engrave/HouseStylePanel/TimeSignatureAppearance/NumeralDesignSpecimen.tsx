import type { TimeSignatureRenderStyle } from "@viritura/core";
import { TimeSignatureStaffPreview } from "../../../../palette";
import styles from "./TimeSignatureAppearance.module.css";

function specimenScale(style: TimeSignatureRenderStyle): number {
  if (style === "outsideStaff") return 3;
  if (style === "singleNumber") return 1.5;
  return 1;
}

/** Single-staff specimen of a time-signature numeral design. */
export function NumeralDesignSpecimen({ design }: { design: TimeSignatureRenderStyle }) {
  return (
    <TimeSignatureStaffPreview
      count={4}
      unit={4}
      numeralStyle={design}
      scale={specimenScale(design)}
      width={108}
      signatureX={14}
      staffStart={8}
      staffEnd={104}
      className={styles.numeralSpecimen}
    />
  );
}
