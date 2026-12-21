# Results bound to content

A checkout, a rebase or a task runner's cache restore changes file times without changing what the
tests ran on, so file times cannot say whether a result is fresh. `specl record` writes the digest
of every input next to the JUnit report, and the gate compares content. See ADR-018.
