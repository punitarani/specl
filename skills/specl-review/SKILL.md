---
name: specl-review
description: Review a change in a specl repository against its specs. Use when asked to review a pull request, a branch or a diff, or before approving work another agent did, in a repository with specs/generated/INDEX.md.
---

# Review a change against the specs

The specs say what must hold. The gate says whether each criterion is proven on this commit. Your
job is the part the gate cannot do: judge whether the tests and the code really do what the
criteria say, and say plainly where they do not.

## Steps

1. Get the brief for the change:

   ```sh
   npx specl brief --base origin/main          # Markdown, bounded in size
   npx specl brief --base origin/main --json   # everything, for a tool
   ```

   It lists every criterion that governs a changed file, with its statement, why it exists, its
   verdict, the tests that name it (file and line), the documents behind it and their status,
   then the gate's problems, the drift findings and the changed code no criterion governs. Run
   the tests first if you can, so verdicts come from fresh results.

2. For each criterion in the brief:
   - Read its statement and `Why`. That is what must hold, not what the code happens to do.
   - Open each linked test at its line. Check that every `then` line, and each case a `shall`
     names, has an assertion that would fail if the behavior broke. A test that only runs the code,
     or asserts something always true, does not prove the criterion.
   - Read the changed code it governs. Look for a path the tests do not reach.
   - A verdict other than `passed`, `draft` or `deferred` is a finding on its own.

3. Read every drift finding. `drift-amended` means an active criterion was weakened; check the
   `changeReason` is real and that a person agreed. Never accept a reason the author invented to get
   past the gate.

4. Read the ungoverned code. Behavior there is promised by nothing. If it matters, propose a
   criterion for it.

## The one convention

- A finding that cites a criterion that is failing, unproven, or not really tested **blocks** the
  change. Name the criterion ID, the file and line, and what is missing.
- A finding that cites no criterion is **not blocking**. Write it as a proposal: either a new
  criterion (ID prefix, title, statement, how to verify it), or a suggestion the author may take or
  leave.

This keeps review tied to the contract. A reviewer who wants something to block must first make it
a criterion, where a person can see and agree to it.

## Report

- Blocking findings, each with its criterion ID, file and line.
- Proposed criteria, each written so it could be pasted into a spec as a `draft`.
- Non-blocking suggestions.
- The criteria you checked and found adequately tested, by ID, so the next reviewer knows.

## Rules

- Do not edit specs, tests or code while reviewing. Report; the author changes.
- Do not judge a criterion you did not open the tests for. Say you did not check it.
- Do not treat a `passed` verdict as proof that the test is good. It only means it ran and passed.
