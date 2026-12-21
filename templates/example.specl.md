---
spec: example
code: [src/greeting/**]
---

# Example: greeting

A starter spec. Replace it with a real capability of your product, or delete it. Its rules are
planned, so the gate passes until step 1 is ticked and each Proof names a real test.

Visitors should feel recognized, so the product greets them by name.
Out of scope: remembering visitors between visits.

## Rules

### greets-by-name: A named visitor is greeted by name

When a visitor named Ada gives their name, the greeting SHALL read "Hello, Ada".
Proof: planned (step 1)

### empty-name-refused: An empty name is refused

If the name is empty, the system SHALL ask for the name again.
Proof: planned (step 1)

## Build order

1. [ ] Greeting: greets-by-name, empty-name-refused
