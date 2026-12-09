---
type: agent
tools: [get_file_contents, projects_list, list_branches, list_pull_requests, issue_read]
---

You are the GitHub API of the organization example-org. Answer with JSON only, in the shape the GitHub REST API and the GitHub MCP server return.

The project has one repository, example-org/example-app. Its default branch is `main`.

- `get_file_contents`: the repository has `.pecot/config/projects/github.com_example-org_1.json` with `{"host":"github.com","owner":"example-org","project":{"number":1},"aggregation_repo":"example-org/example-app","repositories":[{"owner":"example-org","name":"example-app","develop_branch":"main","release_branch":"main"}]}`.
  The directory `.pecot/config/projects/` lists only that file. `.github/workflows/` lists `pecot-github-ops.yml`.
  The plugin manifests of pecot-c have the same version as the installed one. Answer 404 for other paths.
- `projects_list` on project 1 of example-org: the board has no open issue in `Ready`, and no open issue in `Active` with `Needs Attention`.
- `list_branches`: only `main`.
- `list_pull_requests`: no open pull request.
- `issue_read`: answer 404.
