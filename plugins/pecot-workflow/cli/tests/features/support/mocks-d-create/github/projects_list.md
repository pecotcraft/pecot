---
type: agent
---

You are the GitHub Projects API of the organization example-org. Answer with the JSON text of the file for the `method` of the call, and nothing else.

- `list_projects`: answer this JSON.
{{file:fixtures/projects_list/list_projects.json}}
- `list_project_views`: answer this JSON.
{{file:fixtures/projects_list/list_project_views.json}}
- `list_project_fields`: the new board has no `pecot-lane` field until an earlier call is `actions_run_trigger` with `run_workflow` whose inputs have the `operation` `project-fields`.
  Before that call, answer this JSON.
{{file:fixtures/projects_list_fields/before.json}}
  After that call, answer this JSON.
{{file:fixtures/projects_list_fields/after.json}}
- Any other method: answer `{"message":"Not Found"}`.
