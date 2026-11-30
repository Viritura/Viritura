/** @type {import("stylelint").Config} */
export default {
  plugins: ["stylelint-order", "./scripts/stylelint/flowRelativeConflicts.ts"],
  ignoreFiles: ["**/dist/**", "**/build/**", "**/out/**", "**/.turbo/**", "**/storybook-static/**", "**/coverage/**"],
  rules: {
    // Shorthands stay ahead of their longhands and prefixed properties ahead of unprefixed ones.
    // The local rule below rejects physical/flow-relative mixes that alphabetical sorting could reorder.
    "order/properties-alphabetical-order": true,
    "viritura/no-physical-logical-conflicts": true,
    "declaration-block-no-duplicate-properties": [true, { ignore: ["consecutive-duplicates-with-different-syntaxes"] }],
    "declaration-block-no-shorthand-property-overrides": true,
    "property-no-unknown": [true, { ignoreProperties: ["composes"] }],
    "declaration-property-value-no-unknown": true,
  },
};
