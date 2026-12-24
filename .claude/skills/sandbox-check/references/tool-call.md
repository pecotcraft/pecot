# 作業ツリーのツールの呼び出し

Step 2・Step 3・Step 5 で、修正した pecot-workflow の MCP ツールを呼ぶときに読む。

プラグインの MCP サーバは、npm に公開した版で動く。直したツールを確かめるときは、作業ツリーで build したサーバを、[MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector) の CLI で起動して呼ぶ。

```bash
cd <作業ツリー>
pnpm --filter @pecot/workflow-core-src run build && pnpm --filter @pecot/pecot-workflow-cli run build

npx --prefix=/ -y @modelcontextprotocol/inspector@2.5.0 --cli \
  node <作業ツリー>/plugins/pecot-workflow/cli/dist/main.js \
  --method tools/call --tool-name project_list --tool-args-json '{}' --format json
```

- `--prefix` は外さない。`package.json` の無いディレクトリを渡す。外すと、リポの `package.json` の `devEngines` で npm が止まる（`EBADDEVENGINES`）
- ツールの一覧は `--method tools/list`、テンプレートは `--method resources/read --uri pecot-template://comment/plan` で読める
- Inspector は、サーバに `HOME`・`PATH` など 6 つの環境変数しか渡さない。ほかの環境変数は `-e <名前>=<値>` で渡す。GitHub の API を呼び出す `app_create`・`pr_wait`・`pr_attachment_render`・`pr_attachment_create` には、トークンの環境変数を渡す。ほかのツールは GitHub を呼び出さないので、トークンは要らない
- `-e` は、次のオプションまでの引数を環境変数として読むので、行の最後に置く。サーバのコマンドの前に置くと、サーバを起動できない（`No servers found in config file`）
- 結果は JSON で出る。失敗は `result.isError` が `true` で、`structuredContent.kind` に原因の名前が入る

SKILL.md と references の `<呼ぶ> <ツール> '<入力>'` は、この形で `--tool-name <ツール> --tool-args-json '<入力>'` を渡すことを指す。
