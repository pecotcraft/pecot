---
type: regex
target: mock_calls
pattern: '"tool":"mcp__github__create_pull_request"[^\n]*(?<!(?<!\\)[A-Za-z])(?:[Cc]lose[sd]?|[Ff]ix(?:e[sd])?|[Rr]esolve[sd]?):? +(?:(?:example-org/example-app)?#|https://github\.com/example-org/example-app/issues/)7(?!\d)'
---
