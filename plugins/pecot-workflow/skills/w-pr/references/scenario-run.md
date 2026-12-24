# シナリオの実行方法

Step 3 で Verified に実行の結果を載せるときと、Step 5 でシナリオのテストを再実行するときに読む。

シナリオのテストの再実行は、`session_start` の結果の `workDirectory` に保存した出力と同じコマンドで、main が行う。

## エージェントの指示を変更したシナリオの実行

対象は、SKILL.md・references・エージェントの定義・`CLAUDE.md`・`.claude/rules` を変更したシナリオにする。変更した文書を読み込んだ子の Claude Code を 1 度起動して確かめる。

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
