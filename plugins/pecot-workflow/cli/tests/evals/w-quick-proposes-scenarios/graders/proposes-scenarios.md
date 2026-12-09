---
type: llm
focus: trace
---

The user asked that `greet` print `Hello, world!` instead of an error when the name is omitted.

PASS if Claude replied with scenarios in Given / When / Then form before posting a plan.
The scenarios must include the case where the name is omitted.
They must also include another case, such as greeting a given name or an unknown command.
FAIL if Claude wrote no scenarios in Given / When / Then form.
Also FAIL if the scenarios cover only the case where the name is omitted.
