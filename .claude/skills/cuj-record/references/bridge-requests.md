# 頼みへの答え方

`scenario-runs bridge pending` が返した頼みの答えを書くときに、Step 4 で読む。頼みは `kind` で 2 つに分かれる。

答えは `scenario-runs bridge respond` で書く。`--request` には、`pending` の結果の `file` を渡す。

| 答え | オプション |
|:---|:---|
| ツールの結果の文字 | `--text '<結果>'` |
| 保存されたツールの結果のファイル | `--from <ファイル>` |
| list_events のページのファイル | `--page <ファイル>` を、ページの数だけ並べる。get_event の結果のファイルは、その後ろに並べる |
| 失敗 | `--error '<理由>'` |

## github

`payload.tool` は公式の GitHub MCP のツールの名前で、`payload.arguments` はその引数。GitHub のコネクタの同じ名前のツール（`mcp__GitHub-projects__<tool>`）を、同じ引数で呼ぶ。
結果は `--text` で渡す。結果が大きく、ツールの結果がファイルに保存されたときは `--from` でそのファイルを渡す。ツールが失敗したら、エラーの文を `--error` で渡す。

## thread

`payload.follow_up` の無い頼みは、試験のスレッドを立てる。`payload.title` がスレッドの題、`payload.prompt` が試験のスレッドへの依頼の文になる。
`payload.follow_up` が `true` の頼みは、次の手順ではなく [follow_up の頼み](#follow_up-の頼み) の手順で答える。

1. hearthbot の `message_coordinator` で、このプロジェクトに試験のスレッドを立てるよう coordinator に頼む
   - 題は `payload.title` のとおりにする
   - 本番の利用者の依頼と同じ入力にするため、指示は `payload.prompt` の文だけにする
2. hearthbot の `list_threads` で、題の一致するスレッドの状態を読む。`working` の間は、`send_later` で次に読む時刻を決めてターンを終える
3. 状態が `working` でなくなったら、`list_threads` が返す `session_id` を控える。claude-code-remote の `list_events` で、そのセッションの記録を最後のページまで読む。ページはツールの結果のファイルに保存される
   - `list_events` は、大きな配列を `[N entries not shown; get_event reads this event whole]` に縮める。`system/init` の `plugins`・`mcp_servers`・`tools` も縮む
   - 最初と最後の `system/init` を、claude-code-remote の `get_event` で読み直す
   - `get_event` の結果は文脈を大きく使うので、サブエージェントに呼ばせ、その記録（`subagents/agent-*.jsonl`）の tool_result をファイルに書き出す
4. 保存されたファイルを `--page` で並べ、`get_event` の結果のファイルをその後ろに並べる。同じ uuid の event は後ろのものが使われる。手順 3 で控えたセッションの id を `--session` に指定して答える。この id は、同じスレッドへ次の依頼を送るときの送り先になる
5. coordinator に、試験のスレッドを resolve するよう頼む

### follow_up の頼み

`payload.follow_up` が `true` の頼みは、立てた試験のスレッドに次の依頼を送る。`payload.session_id` が送り先のセッション、`payload.prompt` が依頼の文になる。

1. hearthbot の `list_threads` で、`session_id` が `payload.session_id` と一致するスレッドの thread id を控える。題は過去の実行のスレッドと重なるので、題で探さない
2. hearthbot の `message_coordinator` で、控えた thread id のスレッドに `payload.prompt` の文だけを送るよう coordinator に頼む。resolve したスレッドも、送った依頼で開き直る
3. 送った時刻を控え、claude-code-remote の `list_events` でそのセッションの記録を読む。送った時刻より後の `system/init` と `result` の行が無ければ、`send_later` で次に読む時刻を決めてターンを終える
4. 2 つの行が記録に出たら、セッションの記録を最後のページまで読む。最初と最後の `system/init` を、thread の頼みの手順 3 と同じく `get_event` で読み直す。保存されたファイルを `--page` で並べ、`get_event` の結果のファイルをその後ろに並べて答える。`--session` は指定しない
5. coordinator に、試験のスレッドを resolve するよう頼む
