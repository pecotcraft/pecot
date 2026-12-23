# 修正した pecot-workflow の起動

Step 5 で、スキルかフックの変更を、子の Claude Code に実行させて確かめるときに読む。

スキル・フックの変更を確かめるときは、テスト環境の clone で子の Claude Code を起動し、作業ツリーのプラグインを読み込ませる。起動と出力の読み方は `agent-cli-check` スキルに従う。

```bash
cd ~/.cache/pecot/sandbox-check/<Issue番号>-<乱数>/pecot-sandbox
claude --plugin-dir <作業ツリー>/plugins/pecot-workflow
```

- `--plugin-dir` には、直した作業ツリーの絶対パスを渡す。base など別の checkout を渡すと、直していない版が動く
- 読み込んだプラグインでも、MCP サーバは MCP の設定（`.mcp.json`）の npm の版が動く。直したツールをスキルから呼ばせるときは、scenario-run.md の「MCP サーバを変えたシナリオ」の形にする。`.mcp.json` を差し替えたプラグインの写しを読ませる

  ```bash
  cd <作業ツリー>
  pnpm --filter @pecot/workflow-core-src run build && pnpm --filter @pecot/pecot-workflow-cli run build
  P=$PWD/plugins/pecot-workflow
  D=$PWD/.pecot/work/<Issue番号>/plugin-pecot-workflow
  rm -rf "$D" && mkdir -p "$D" && cp -R "$P/." "$D/" && find "$D" -type l -delete
  jq --arg m "$P/cli/dist/main.js" '.mcpServers["pecot-workflow"] = {"type": "stdio", "command": "node", "args": [$m]}' "$P/.mcp.json" > "$D/.mcp.json"
  cd ~/.cache/pecot/sandbox-check/<Issue番号>-<乱数>/pecot-sandbox
  claude --plugin-dir "$D"
  ```

  - ツール名は、インストール版と同じ `mcp__plugin_pecot-w_pecot-workflow__<ツール>` のまま
  - ツールだけを直に呼ぶときは、「作業ツリーのツールの呼び出し」のページの形で呼ぶ
- スキル・エージェント・`hooks.json`・`.mcp.json` を直したら、`/reload-plugins` で読み直す。フックのスクリプトは読み直さなくてよい
  - 差し替えたプラグインの写しを読ませているときは、先に写しを作り直す。写しは作業ツリーの変更を追わない
