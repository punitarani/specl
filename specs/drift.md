# Drift check

## Who needs this and why

Specs rot when code changes and nobody looks at the criterion that governs it. Reviewers need a
cheap, deterministic signal that points at the places where code, criteria and tests moved apart
in a change, so they look there first.

## What matters

- Three rules, each explainable in one sentence, each off, a warning or an error.
- The normal way to work is never flagged: adding a criterion, or making a draft active, in the
  same change as its code and tests. What is flagged is a change to what an active criterion
  already demands, made together with the code it governs.
- Findings come from the git diff against the base branch and the compiled contract. No model
  calls, no heuristics.
- A finding is a question for the author, not a verdict. The default severity is a warning.

## Out of scope

- Deciding whether a code change is semantically covered by its tests.
- Working without git.
