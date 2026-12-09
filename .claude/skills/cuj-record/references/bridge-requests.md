# 頼みへの答え方

`scenario-runs bridge pending` が返した頼みの答えを書くときに、Step 4 で読む。頼みは `kind` で 2 つに分かれる。

答えは `scenario-runs bridge respond` で書く。`--request` には、`pending` の結果の `file` を渡す。

| 答え | オプション |
|:---|:---|
| ツールの結果の文字 | `--text '<結果>'` |
| 保存されたツールの結果のファイル | `--from <ファイル>` |
| list_events のページのファイル | `--page <ファイル>` を、ページの数だけ並べる |
| 失敗 | `--error '<理由>'` |

## github

`payload.tool` は公式の GitHub MCP のツールの名前で、`payload.arguments` はその引数。GitHub のコネクタの同じ名前のツール（`mcp__GitHub-projects__<tool>`）を、同じ引数で呼ぶ。
結果は `--text` で渡す。結果が大きく、ツールの結果がファイルに保存されたときは `--from` でそのファイルを渡す。ツールが失敗したら、エラーの文を `--error` で渡す。

## thread

試験のスレッドを立てる頼み。`payload.title` がスレッドの題、`payload.prompt` が試験のスレッドへの依頼の文になる。

1. hearthbot の `message_coordinator` で、このプロジェクトに試験のスレッドを立てるよう coordinator に頼む
   - 題は `payload.title` のとおりにする
   - 本番の利用者の依頼と同じ入力にするため、指示は `payload.prompt` の文だけにする
2. hearthbot の `list_threads` で、題の一致するスレッドの状態を読む。`working` の間は、`send_later` で次に読む時刻を決めてターンを終える
3. 状態が `working` でなくなったら、`list_threads` が返す `session_id` を控える。claude-code-remote の `list_events` で、そのセッションの記録を最後のページまで読む。ページはツールの結果のファイルに保存される
4. 保存されたファイルを `--page` で並べて答える
5. coordinator に、試験のスレッドを resolve するよう頼む
