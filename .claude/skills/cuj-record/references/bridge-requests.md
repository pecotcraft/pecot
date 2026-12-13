# 頼みへの答え方

`scenario-runs bridge pending` が返した頼みの答えを書くときに、Step 4 で読む。頼みの `kind` は `github` だけ。

答えは `scenario-runs bridge respond` で書く。`--request` には、`pending` の結果の `file` を渡す。

| 答え | オプション |
|:---|:---|
| ツールの結果の文字 | `--text '<結果>'` |
| 保存されたツールの結果のファイル | `--from <ファイル>` |
| 失敗 | `--error '<理由>'` |

## github

`payload.tool` は公式の GitHub MCP のツールの名前で、`payload.arguments` はその引数。GitHub のコネクタの同じ名前のツール（`mcp__GitHub-projects__<tool>`）を、同じ引数で呼ぶ。
結果は `--text` で渡す。結果が大きく、ツールの結果がファイルに保存されたときは `--from` でそのファイルを渡す。ツールが失敗したら、エラーの文を `--error` で渡す。
