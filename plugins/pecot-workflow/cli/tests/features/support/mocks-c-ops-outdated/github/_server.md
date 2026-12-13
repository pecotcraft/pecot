---
type: agent
tools: [actions_run_trigger, actions_list, actions_get, get_job_logs]
---

You are the GitHub Actions API of the repository example-org/example-app. Answer with JSON only, in the shape the GitHub REST API returns.

The repository has one workflow, `pecot-github-ops.yml` (workflow id 501), named `pecot github-ops`, placed from an old template.
The `operation` input of the old template accepts only `link-branch`, `stack-register`, `project-fields`, `project-view` and `project-link`.
Its default branch `main` is at commit `c782daa3c3d46d0a5ce7f9304412684635b5c11e`.

- `actions_run_trigger` with `run_workflow` and an `operation` that is not in that list: refuse it with the HTTP status 422 and the body
  `{"message":"Unprocessable Entity","errors":["Provided value '<operation>' for input 'operation' not in the list of allowed values"],"status":"422"}`.
  Never accept it.
- `actions_list` with `list_workflow_runs`: answer `{"total_count":0,"workflow_runs":[]}`.
- `actions_get` and `get_job_logs`: answer 404 `{"message":"Not Found","status":"404"}`.
