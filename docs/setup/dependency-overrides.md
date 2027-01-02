# Dependency overrides

When a vulnerability is published in a package we only depend on indirectly,
the package that depends on it often has no release that allows the fix yet. A
pnpm override in the root `package.json` forces the fixed version until it does.
The override is temporary: once the dependents allow a fixed release, it should
go. These rules keep overrides from outliving their purpose.

## Adding a security override

1. Select only the vulnerable versions, and target the first fixed release
   with a caret:

   ```json
   "minimatch@>=7.0.0 <11.0.25": "^11.0.25"
   ```

   The selector makes the override stop applying once every dependent asks for
   a fixed version. The caret keeps later patch and minor releases available.
   Don't pin an exact version (it blocks the next fix), don't use an unscoped
   name (`"js-yaml": "4.3.2"` also rewrites dependents that want js-yaml 5), and
   don't use an open-ended `>=` target (pnpm resolves it to the newest major).
   `pnpm audit --fix` writes a `>=` target; change it to `^`.

2. Prefer a fix in the same major version. When the vulnerable major has no
   fixed release, the override has to cross a major version: check how the
   dependents use the package, run them, and say so in the reason.

3. Record the override in [`security-overrides.json`](../../security-overrides.json)
   with its advisory IDs, the date, and the dependent that needs it:

   ```json
   "ws@>=8.0.0 <8.23.4": {
     "advisories": ["GHSA-25qv-j4h4-x525"],
     "added": "2027-01-02",
     "reason": "miniflare pins ws 8.23.1."
   }
   ```

   Overrides that are not security fixes, such as linking a workspace package,
   are recorded with an empty `advisories` list.

4. Run `pnpm install` and `pnpm audit`, then the commands that exercise the
   dependents.

`pnpm lint` runs `scripts/check-security-overrides.ts`, which fails when the
two files disagree, or when a security override doesn't target `^<fixed>` or
its selector range also matches the fixed release (for example `ws@*` or
`ws@>=8.0.0`).

## Removing overrides

On the first of each month, the
[Security overrides workflow](../../.github/workflows/security-overrides.yml)
runs `pnpm deps:prune-overrides`. For each security override it:

1. removes the override and runs `pnpm install --lockfile-only`;
2. drops the override if no resolved version changed, or if `pnpm audit` no
   longer reports the package;
3. otherwise restores it.

When anything was removed, it opens or updates a `security/prune-overrides`
PR listing each result. The PR does not auto-merge; review it like any other
dependency change. Run the same command locally to check sooner, for example
after a dependent publishes a fix; it edits `package.json`, `pnpm-lock.yaml`,
and `security-overrides.json` in place.

The workflow pushes with the `viritura-dependabot` GitHub App so the PR checks
run. Scheduled runs read Actions secrets, so `DEPENDABOT_APP_CLIENT_ID` and
`DEPENDABOT_APP_PRIVATE_KEY` must exist under both Actions and Dependabot
secrets.
