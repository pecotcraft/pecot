# シナリオの実行方法

Step 11 の実装で、計画の Rules のシナリオを確かめるときに読む。

## 実行方法

シナリオのテストは、テスト実行ツールが起点を起動して Then を確かめる形にし、1 回の実行で判定する。テストを commit して失敗を確かめ（Red）、実装の後に同じテストのパスを確かめる（Green）。

外から見えるもの（Issue・PR・ブランチ・ボード・リリースなど）に書き込むシナリオは、プロジェクトの指示にあるテスト環境のリポとボードで実行する。指示に無ければ作業中のリポで実行し、作ったものを Verified に並べる。

- テスト環境のリポの clone を作業ディレクトリにする。指示が無ければ、`${XDG_CACHE_HOME:-$HOME/.cache}/pecot/scenario/<owner>-<repo>-<Issue番号>/<テスト環境のリポ名>/` に作る
- MCP ツールでテスト環境を扱うときは、その clone を `directory` に渡す。プロジェクトが有効でなければ、先に `project_activate` を呼ぶ
- Verified に、できたものの URL を載せる

## エージェントの指示を変更したシナリオの実行

対象は、SKILL.md・references・エージェントの定義・`CLAUDE.md`・`.claude/rules` を変更したシナリオにする。実装の後に、変更した文書を読み込んだ子の Claude Code を 1 度起動して確かめる。

1. Given の事前条件を用意する
2. 子の Claude Code を、`-p` に When の依頼を自然文で指定して起動する
   - プラグインの文書は `--plugin-dir` に作業ツリーのプラグインの絶対パスを指定する。`CLAUDE.md`・`.claude/rules` は作業ツリーのルートで起動する
   - 承認の要るツールは `--allowedTools=<ツール>` で許可する
3. 返信とツールの呼び出しを Then と照らす。決定のカードは子に無いので、返信の文で照らす。違えば、文書を直してもう一度起動する
4. コマンドと出力を、`session_start` の結果の `workDirectory` に保存する

```bash
claude --plugin-dir <作業ツリーの絶対パス>/<プラグイン> -p "<When の依頼>" \
  --output-format stream-json --verbose > <workDirectory>/<シナリオの名前>.jsonl
```

## evidence の残し方

PR を読む人が開けるよう、手元のパスでなく中身を載せる。

| evidence | 記録先 |
|---|---|
| コマンドと出力 | Verified。失敗とパスを決めた行は折りたたみの外に、全文の要るログは `<details>` に載せる |
| 本文の上限（65,536 文字）を超えるログ | PR のコメントの `<details>`。Verified からリンクする |
| 画像・動画 | Summary か Verified |
| テキストでないファイル | 開いた画面のスクリーンショット |
