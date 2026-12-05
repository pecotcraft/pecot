# 公式の MCP をつなぐ

w-onboarding を始めるときと、GitHub の公式の MCP のツールで読み書きできないときに読む。

GitHub は、公式の MCP サーバ（github-mcp-server）のツールで読み書きする。スキルは、公式のツールをツール名（`issue_read`・`issue_write` など）で指す。
書き込みのツールは、先にチェックのツール（`issue_check`・`issue_dependency_check` など）に通してから呼ぶ。手順は [GitHub に公式の MCP と github-ops で書く](github-write.md) にある。

## 使う toolset と features

- 前提のツール（`issue_dependency_read`・`issue_dependency_write`）は、features の `issue_dependencies` で有効にする
- `issue_write` が書かずに入力の画面へ回さないよう、features に `mcp_apps_disable_form_deferral` も足す
- `list_*` の結果をチェックのツールに渡せるよう、insiders のモードでなく通常のモードでつなぐ。insiders のモードは、`list_*` の結果を CSV のテキストにする
- 既定の toolset のほかに、次の toolset を使う
  - `projects`: ボードを読み書きする（`projects_list`・`projects_write` など）
  - `actions`: github-ops を起動して結果を読む（`actions_run_trigger`・`get_job_logs` など）

## サーバをつなぐ

リモートのサーバは、全部の toolset を開く次の URL 1 本でつなぐ。手元のサーバは、`--toolsets all` と、同じ値の `--features` を渡す。

- `https://api.githubcopilot.com/mcp/x/all?features=issue_dependencies,mcp_apps_disable_form_deferral`

## GitHub Copilot CLI でつなぐ

GitHub Copilot CLI は、組み込みのサーバ（`github-mcp-server`）に features を渡す設定を持たない。同じ名前のサーバで組み込みを上書きし、`/x/all` に `X-MCP-Features` ヘッダーで同じ features を渡して起動する。
`--mcp-github-auth` が query string のある URL を断るので、上の URL でなく、ヘッダーを渡す次の形を使う。

```bash
copilot \
  --additional-mcp-config '{"mcpServers":{"github-mcp-server":{"type":"http","url":"https://api.githubcopilot.com/mcp/x/all","headers":{"X-MCP-Features":"issue_dependencies,mcp_apps_disable_form_deferral"},"tools":["*"]}}}' \
  --mcp-github-auth github-mcp-server=https://api.githubcopilot.com
```

## 書き込めないとき

公式のツールが無い、または読み取りだけでつながっているときは、書かずに止める。利用者に、上の形で書き込みのできるサーバをつなぐよう伝える。

## Dependabot の alert を読む

リポの Dependabot の alert は、`list_dependabot_alerts` で読む。
