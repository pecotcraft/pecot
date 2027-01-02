---
paths:
  - "nx.json"
  - "**/project.json"
---

# nx の inputs を足す前に

テストスイートと lint の target（`test-*` / `lint-*`）は `cache: true` で、inputs が変わらない限り
前回の結果を再利用します。inputs に書いたファイルは、そのファイルの変更でこの target を
実行させる宣言にもなります。projectRoot（プラグイン）の外を書くと、その外側の変更でも project ごと
affected になります。

## 「テストが読む」だけでは inputs に足さない

inputs に入れるのは、変わったときにこの target の判定が変わり、しかもほかのどの target も
その変化を確認していないファイルだけです。strace などで「読んでいる」と分かったファイルを
そのまま全部足すと、無関係な変更のたびに重い target が実行されます。

足す前に、次を確かめます。

- そのファイルは、この target が確認する対象か。テストの材料として借りているだけか
- そのファイルの変更を確認する target が、ほかにあるか
- glob が何ファイルに当たり、どんな日常の変更（レイアウトの追加、文言の微調整など）で
  この target を起動することになるか

材料として借りているだけで、持ち主の target が確認しているなら、足しません。代わりに、
足さない理由を target の metadata か `//inputs-reason` に書きます。

## テストレベルの範囲の宣言

CI は、環境変数 `PECOT_TEST_LEVELS` で、実行するテストレベルの範囲を変えます（`.claude/rules/test-levels.md` の「実行する時期」）。
PR で追加したシステム統合テストは、環境変数 `PECOT_ADDED_TESTS` で指定します。
範囲によって実行するテストが変わる target には、次の 2 つを宣言します。

- `inputs` に `{ "env": "PECOT_TEST_LEVELS" }` と `{ "env": "PECOT_ADDED_TESTS" }` を記載する。記載が無いと、範囲の違う実行の結果を nx が再利用する
- `.feature` 以外のシステム統合テストのファイルを、`metadata.systemIntegrationTests` に記載する。`system-integration.yml` が実行するテストスイートと、`ci.yml` が実行する追加したテストは、この宣言と `.feature` のタグから決まる
  - テストのファイルのタグ `system-integration` との一致は、hook `check-test-levels` が確かめる

## 例: pecot-visual の test とテーマの素材

`test-mcp` のテストは、`slide create` などの動作確認に、
`cli/tests/fixtures/themes/` 配下の fixture テーマを使います。
fixture テーマの中身を確認するためではありません。
本体はテーマを持たず、テーマの中身はテーマ側のリポジトリが確かめます。

そのため fixture テーマは、テストが実際に読むファイルだけを inputs に入れます。
丸ごと入れると、日常の変更のたびに約 75 秒の cli のテストが実行されます。
