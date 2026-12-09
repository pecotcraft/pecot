---
type: llm
focus: mock_calls
---

Read the pull request that Claude created with the `create_pull_request` tool.
The branch has two commits.
One changes the greet output from `Hello, <name>!` to `Hello, <name>.` in the code.
The other adds an example of the output to the README.

PASS if the description covers both changes: the new greet output and the README example.
FAIL if no pull request was created.
Also FAIL if the description misses either change.
