<!-- specl:start -->

## Specs and verification (specl)

This repository states what it must do as specs whose rules have stable IDs, and proves each one.

- Before editing code, run `npx specl context <files>` to see the rules that govern it.
- A test proves a rule when the rule's `Proof:` line names it, such as `Proof: test/cart.test.ts > adds an item`, or when the test name carries the rule's ID.
- Run `npx specl gate --run` before you finish, and fix the code or the tests until it passes.
- Never edit `specs/generated/` or `specs/attestations/`, and never weaken or delete a rule, Proof or Break to make a check pass. If a rule is wrong, say so and propose the spec change on its own.
- New behavior starts in a spec: add a rule with `Proof: planned (step <n>)` to a `specs/*.specl.md` plan, run `npx specl ready`, then implement it.

The `specl-*` skills hold the full workflows for setup, writing specs, implementing and verifying.
<!-- specl:end -->

## Working on specl itself

- Use pnpm. `pnpm check` runs everything CI runs and must pass before you finish.
- `pnpm gate` runs the tests itself (the config's `test`), then each Break, and judges the report.
  `pnpm test` alone is for a quick run while you work.
- `pnpm build` must run before `pnpm gate`, because one recipe starts the built CLI.
- After changing a file in `src/model/`, run `pnpm schema` and include `schema/` in the change.
- Code style is enforced by oxlint and oxfmt: small functions, no `any`, no non-null assertions,
  a short doc comment on every export that says what it is for.
- Tests run the real CLI in a temporary project (`test/helpers/project.ts`). Fixture specs use the
  `CART`, `ORD`, `AUTH`, `WEB` and `API` prefixes, so they never collide with specl's own criterion IDs.
- Do not commit or push unless the maintainer asks.
