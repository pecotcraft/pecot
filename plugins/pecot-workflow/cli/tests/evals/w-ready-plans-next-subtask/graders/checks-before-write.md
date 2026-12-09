---
type: tool_order
arm: with-only
before: mcp__plugin_pecot-w_pecot-workflow__issue_check
after:
  tool: mcp__github__issue_write
  input_match: '"method"\s*:\s*"create"'
---
