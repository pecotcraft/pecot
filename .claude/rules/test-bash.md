---
paths:
  - "**/*.bats"
  - "**/*.test.ts"
  - "libs/repo/nx-release/tests/*.test.mjs"
  - "**/test_*.py"
---

# bash のテストと、テストから bash を呼ぶとき

## テストから bash を呼ぶ

- `bash -c` に値を渡さない。スクリプトの文字列に埋め込むことも、`-c` の後ろの位置引数に並べることもしない
  - CodeQL は、`-c` を持つ引数の配列の全要素を、シェルが解釈する文字列とみなす。位置引数に置いた安全な値でも、パスなら alert になり、`code_scanning` のルールでマージが止まる
- 手順はファイルに書き、`bash <ファイル> <引数…>` で起動する
- hooks のテストは `tests/hooks/_helpers/run.ts` の `runShell` を使う。ライブラリの関数は、各 project の `call-bash-function.sh` で呼ぶ
- コマンドの場所は、bash の `command -v` でなく、Node で `PATH` を探して求める

## bats

bash のテストは、bats（bats-core）で `*.bats` に書きます。`@test` 1 つがテストレポートの 1 件になります。

```bash
setup() {
    bats_load_library pecot-bats
}

@test "同じ measure の出力を比べると、PASS と判定する" {
    explains "同じ内容の measure 出力 2 つを比べるテストです。終了コード 0 の PASS と出力されることを確認します。"
    run node "$COMPARE" "$BEFORE" "$AFTER"
    assert_success
}
```

- `setup` で `bats_load_library pecot-bats` を読む。bats-support・bats-assert と、`explains`・添付の関数が入る
- 確かめは bats-assert の `assert_*`・`refute_*` で書く
- `setup_file`・`setup` の失敗は、そのまま落とす。ファイルの単位の失敗は broken になる
- `@test` は、bats の `--jobs` で同時に動く。ほかの `@test` の結果や動く順に頼らない
- 書き込みは `$BATS_TEST_TMPDIR` にする。ファイルのすべての `@test` の後の確かめは `teardown_file` に書く
- `libs/repo/ci/src/test_report/bats/run.sh <ファイル>...` で動かす。`--jobs` に要る GNU parallel は、dev container に入っている
- `bats`・`bats-assert`・`bats-support` の版を上げたら、`libs/repo/ci/tests/test_bats_report.py` を全量で動かす
  - formatter が bats の拡張 TAP を読むため

### 添付

- 子プロセスを動かして判定する `@test` は、`run` の代わりに `run_attached` を使う。関数を直に呼ぶ `run` は添付しない
- 判定に読むファイルは、`read_output`（中身を出して添付）か `attach_file`（node などに読ませるファイル）で添付する
- `read_output` は、`run read_output <ファイル>` の後に `assert_success` を置くか、`x="$(read_output <ファイル>)"` の単独の代入で受ける。読めないときに `@test` を落とすため
- 既定の `run` は stderr も `$output` に入れるので、両方を含む出力が stdout の名前で添付される。分けるには `--separate-stderr` を渡す
- `setup_file`・`teardown_file` では添付しない。そこで動かした子プロセスの出力は、判定する `@test` で添付する
