/**
 * Stylelint rule: reject declaration blocks that set the same box side or axis
 * through both a physical property (`margin-left`, `width`) and a flow-relative
 * one (`margin-inline-start`, `inline-size`).
 *
 * Within one block the later declaration wins, but `order/properties-alphabetical-order`
 * sorts physical and flow-relative names independently, so its autofix could silently
 * change which value applies. Flagging the mix regardless of order keeps the autofix safe.
 * All-sides shorthands (`margin`, `inset`, `border-width`) are writing-mode neutral and
 * stay allowed alongside either system.
 */
import stylelint from "stylelint";
import type { Rule } from "stylelint";
import type { Declaration } from "postcss";

const {
  createPlugin,
  utils: { report, ruleMessages, validateOptions },
} = stylelint;

export const ruleName = "viritura/no-physical-logical-conflicts";

const messages = ruleMessages(ruleName, {
  rejected: (physical: string, logical: string) =>
    `Physical "${physical}" and flow-relative "${logical}" set the same side; use one system per block so property ordering cannot change which value wins`,
});

type System = "physical" | "logical";

interface PropertyMapping {
  system: System;
  atoms: readonly string[];
}

// Flow-relative names resolve to physical sides for horizontal, left-to-right text.
const LOGICAL_SIDES: Readonly<Record<string, readonly string[]>> = {
  "block-start": ["top"],
  "block-end": ["bottom"],
  "inline-start": ["left"],
  "inline-end": ["right"],
  block: ["top", "bottom"],
  inline: ["left", "right"],
};
const PHYSICAL_SIDES = ["top", "right", "bottom", "left"] as const;
const BORDER_PARTS = ["width", "style", "color"] as const;
const CORNERS: Readonly<Record<string, string>> = {
  "start-start": "top-left",
  "start-end": "top-right",
  "end-start": "bottom-left",
  "end-end": "bottom-right",
};
const AXIS_PAIRS: ReadonlyArray<readonly [physical: string, logical: string]> = [
  ["width", "inline-size"],
  ["height", "block-size"],
  ["min-width", "min-inline-size"],
  ["min-height", "min-block-size"],
  ["max-width", "max-inline-size"],
  ["max-height", "max-block-size"],
  ["overflow-x", "overflow-inline"],
  ["overflow-y", "overflow-block"],
  ["overscroll-behavior-x", "overscroll-behavior-inline"],
  ["overscroll-behavior-y", "overscroll-behavior-block"],
  ["contain-intrinsic-width", "contain-intrinsic-inline-size"],
  ["contain-intrinsic-height", "contain-intrinsic-block-size"],
];

function buildMappings(): ReadonlyMap<string, PropertyMapping> {
  const map = new Map<string, PropertyMapping>();
  const add = (property: string, system: System, atoms: readonly string[]): void => {
    map.set(property, { system, atoms });
  };
  const logicalSides = Object.entries(LOGICAL_SIDES);
  const borderAtoms = (sides: readonly string[], parts: readonly string[]): string[] =>
    sides.flatMap((side) => parts.map((part) => `border-${side}-${part}`));

  for (const family of ["margin", "padding", "scroll-margin", "scroll-padding"]) {
    for (const side of PHYSICAL_SIDES) add(`${family}-${side}`, "physical", [`${family}-${side}`]);
    for (const [logical, sides] of logicalSides) {
      add(
        `${family}-${logical}`,
        "logical",
        sides.map((side) => `${family}-${side}`),
      );
    }
  }

  for (const side of PHYSICAL_SIDES) add(side, "physical", [`inset-${side}`]);
  for (const [logical, sides] of logicalSides) {
    add(
      `inset-${logical}`,
      "logical",
      sides.map((side) => `inset-${side}`),
    );
  }

  for (const side of PHYSICAL_SIDES) {
    add(`border-${side}`, "physical", borderAtoms([side], BORDER_PARTS));
    for (const part of BORDER_PARTS) add(`border-${side}-${part}`, "physical", borderAtoms([side], [part]));
  }
  for (const [logical, sides] of logicalSides) {
    add(`border-${logical}`, "logical", borderAtoms(sides, BORDER_PARTS));
    for (const part of BORDER_PARTS) add(`border-${logical}-${part}`, "logical", borderAtoms(sides, [part]));
  }

  for (const [logical, physical] of Object.entries(CORNERS)) {
    add(`border-${physical}-radius`, "physical", [`radius-${physical}`]);
    add(`border-${logical}-radius`, "logical", [`radius-${physical}`]);
  }

  for (const [physical, logical] of AXIS_PAIRS) {
    add(physical, "physical", [physical]);
    add(logical, "logical", [physical]);
  }

  return map;
}

const MAPPINGS = buildMappings();

const mappingFor = (property: string): PropertyMapping | undefined =>
  MAPPINGS.get(property.toLowerCase().replace(/^-(webkit|moz|ms|o)-/, ""));

function reportConflicts(
  declarations: readonly Declaration[],
  report: (physical: Declaration, logical: Declaration) => void,
) {
  const byAtom = new Map<string, Record<System, Declaration[]>>();
  for (const declaration of declarations) {
    const mapping = mappingFor(declaration.prop);
    if (!mapping) continue;
    for (const atom of mapping.atoms) {
      const entry = byAtom.get(atom) ?? { physical: [], logical: [] };
      entry[mapping.system].push(declaration);
      byAtom.set(atom, entry);
    }
  }

  const seen = new Set<string>();
  for (const { physical, logical } of byAtom.values()) {
    for (const physicalDeclaration of physical) {
      for (const logicalDeclaration of logical) {
        const key = `${physicalDeclaration.prop}\0${logicalDeclaration.prop}`;
        if (seen.has(key)) continue;
        seen.add(key);
        report(physicalDeclaration, logicalDeclaration);
      }
    }
  }
}

const rule: Rule = (primary) => (root, result) => {
  if (!validateOptions(result, ruleName, { actual: primary })) return;

  root.walk((container) => {
    if (!("nodes" in container) || !container.nodes) return;
    const declarations = container.nodes.filter((node): node is Declaration => node.type === "decl");
    reportConflicts(declarations, (physical, logical) => {
      const later = (physical.source?.start?.offset ?? 0) > (logical.source?.start?.offset ?? 0) ? physical : logical;
      report({
        result,
        ruleName,
        message: messages.rejected(physical.prop, logical.prop),
        node: later,
        word: later.prop,
      });
    });
  });
};

rule.ruleName = ruleName;
rule.messages = messages;
rule.meta = { url: "https://github.com/Viritura/Viritura/blob/main/docs/setup/css-lint.md" };

export default createPlugin(ruleName, rule);
