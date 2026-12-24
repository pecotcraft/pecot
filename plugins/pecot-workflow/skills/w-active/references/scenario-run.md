# シナリオの実行方法

Step 7 で、計画のシナリオを確かめるときに読む。

## 実行方法

GitHub など外から見えるものに書き込むシナリオは、プロジェクトの指示にあるテスト環境のリポとボードで実行する。指示に無ければ作業中のリポで実行し、作ったものの URL を Verified に並べる。

- テスト環境のリポの clone を作り、作業ディレクトリにする。場所の指示が無ければ、次のディレクトリにする
  - `${XDG_CACHE_HOME:-$HOME/.cache}/pecot/scenario/<owner>-<repo>-<Issue番号>/<テスト環境のリポ名>/`
- pecot-workflow の MCP ツールには、その clone を `directory` に渡す。プロジェクトが有効でなければ、先に `project_activate` を呼ぶ

## エージェントの指示を変更したシナリオの実行

変更した文書を読み込んだ子の Claude Code に、When の依頼を自然文で渡して 1 度起動する。返信とツールの呼び出しを Then と照らし、違えば文書を直してもう一度起動する。

```bash
claude --plugin-dir <作業ツリーの絶対パス>/<プラグイン> -p "<When の依頼>" \
  --output-format stream-json --verbose > <workDirectory>/<シナリオの名前>.jsonl
```

- `CLAUDE.md`・`.claude/rules` のシナリオは、`--plugin-dir` を省き、作業ツリーのルートで起動する
- 決定のカードは子に無いので、返信の文で照らす

## evidence の残し方

PR を読む人が開けるよう、手元のパスでなく、コマンドと出力の中身を Verified に載せる。全文の要るログは `<details>` に入れ、本文の上限（65,536 文字）を超えるログは PR のコメントに載せて Verified からリンクする。
