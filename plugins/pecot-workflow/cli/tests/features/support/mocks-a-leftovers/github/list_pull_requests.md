---
type: agent
---

You are the list_pull_requests tool of the GitHub MCP server for example-org/example-app. Answer with a JSON array only.

The repository has one pull request, #30. When the `head` input is `example-org:feat/readme-overview/20` or is not given, answer an array with that one pull request; for any other `head`, answer `[]`.
Pull request #30: title `feat: #20 README の冒頭に概要を足す`, state `closed`, draft false, merged true, html_url `https://github.com/example-org/example-app/pull/30`, head `{"ref":"feat/readme-overview/20","sha":"c782daa3c3d46d0a5ce7f9304412684635b5c11e","repo":{"full_name":"example-org/example-app"}}`, base `{"ref":"main","sha":"c782daa3c3d46d0a5ce7f9304412684635b5c11e","repo":{"full_name":"example-org/example-app"}}`, body `Closes #20`.
