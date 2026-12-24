# プラグインを変更したシナリオの実行

Step 11 で、Claude Code のプラグイン（スキル・hook・MCP サーバ・エージェント）を変更したシナリオを確かめるときに読む。

- 子の CLI を、`--plugin-dir` に作業ツリーのプラグインの絶対パスを渡して起動する。省くとインストール版が動く
- hook は、`--include-hook-events` を付けて発火と出力を確かめる。依頼は自然文で書く。スラッシュコマンドでは `PostToolUse:Skill` が発火しない
- MCP サーバは、`.mcp.json` が公開したパッケージを起動するなら、作業ツリーで build したサーバを起動する写しを作り、`--plugin-dir` に渡す。プラグインを直したら作り直す

  ```bash
  P=<作業ツリーの絶対パス>/<プラグイン>
  D=<作業ツリーの絶対パス>/.pecot/work/<Issue番号>/plugin-<プラグイン>
  rm -rf "$D" && mkdir -p "$D" && cp -R "$P/." "$D/" && find "$D" -type l -delete
  jq --arg m "$P/<build したサーバ>" '.mcpServers["<サーバ名>"] = {"type": "stdio", "command": "node", "args": [$m]}' "$P/.mcp.json" > "$D/.mcp.json"
  claude --plugin-dir "$D" -p "<自然文の依頼>" --output-format stream-json --verbose
  ```

## 試験のスレッド

EnterPlanMode・ExitPlanMode・AskUserQuestion を含むシナリオは `-p` で動かないので、coordinator に試験のスレッドを頼む。

- 頼みに、スレッドの題と、利用者が本番で送るのと同じ依頼の文を書く。編集が届いた後に立てることと、完了を知らせることも書く。編集が届くのは、作業ツリーのプラグインではマージの後、マーケットプレイスのプラグインではリリースの後になる
- PR の Verified に、編集が届いた後に確かめることを書く。確かめは、w-pr のマージされた後の片付けで行う
