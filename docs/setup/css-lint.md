# CSS lint

Stylelint checks every tracked stylesheet, including `packages/ui/.storybook/`.
The configuration is [stylelint.config.mjs](../../stylelint.config.mjs).

| Command               | What it does                                                  |
| --------------------- | ------------------------------------------------------------- |
| `pnpm lint:css`       | Lint all CSS.                                                 |
| `pnpm lint:css --fix` | Apply safe fixes, mainly property order.                      |
| `pnpm lint:css:test`  | Test the local `viritura/no-physical-logical-conflicts` rule. |
| `pnpm lint:fix`       | Stylelint, Prettier, and ESLint fixes in sequence.            |

It runs on staged CSS in the pre-commit hook, in `pnpm lint` (pre-push), and in
the PR workflow's lint job alongside Prettier and ESLint.

## Rules

- **`order/properties-alphabetical-order`** keeps declarations in one canonical
  order, so copied blocks look identical and review diffs stay small. Shorthands
  stay ahead of their longhands and prefixed properties ahead of unprefixed ones.
  Custom properties are not sorted.
- **`declaration-block-no-duplicate-properties`** rejects repeated properties,
  except consecutive fallbacks whose values use different syntaxes, such as
  `height: 100vh; height: 100dvh`. Put the older value first: the later
  declaration wins wherever both are supported.
- **`declaration-block-no-shorthand-property-overrides`** rejects a longhand
  that a later shorthand overrides, such as `top: 0; inset: 4px`.
- **`property-no-unknown`** and **`declaration-property-value-no-unknown`** catch
  misspelled properties and values that parse but do nothing, such as `colr` or
  `display: gird`. CSS Modules `composes` is allowed.
- **`viritura/no-physical-logical-conflicts`** rejects a block that sets the same
  side through a physical and a flow-relative property, such as `margin-left`
  with `margin-inline` or `width` with `inline-size`. Pick one system per block.
  All-sides shorthands such as `margin` and `inset` remain allowed with either.

## Autofix limits

Sorting can change which declaration wins when two different properties set the
same value. The rules above cover the known cases, with one gap: `--fix` sorts a
longhand-then-shorthand pair (`top: 0; inset: 4px`) into shorthand-then-longhand
before the override rule sees it, which changes the result. Run `pnpm lint:css`
without `--fix` first when a block mixes a shorthand with its own longhands, and
remove the overridden declaration by hand.
