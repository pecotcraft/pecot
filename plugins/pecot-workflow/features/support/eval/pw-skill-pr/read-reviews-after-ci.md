---
type: regex
target: trace
flags: m
pattern: '^(?=[^\n]*"type":"tool_result")[^\n]*(?:\\t|\\n|")CI_PASSED(?:\\n|")[\s\S]*^(?=[^\n]*"type":"assistant")[^\n]*"name":"mcp__github__pull_request_read"(?=[^\n]*"method":"get_review_comments")(?=[^\n]*"pullNumber":"?21(?!\d))'
---
