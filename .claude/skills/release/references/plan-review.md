# 案の確かめ方

Step 2 で、dry-run の案を示す前に読む。

## bump の確かめ方

dry-run の出力から次を拾い、ユーザーに示す。

- project ごとの、今の版と新しい版
- plan ごとの bump の種類（`patch`・`minor`・`major`）と、plan のファイル名

次の点を確かめる。

- 外に影響の無い変更が、`major` になっていないか。使われていない機能の削除・内部に閉じた変更・文書の追加が当たる
- 後方互換のある追加が、`major` になっていないか
- 不具合の修正だけなのに、`minor` 以上になっていないか

過去の #205 では、機能の削除を `major` の plan のまま流し、`1.0.0` から `2.0.0` に上げすぎた。
削除でも、使われていない機能や内部だけの機能なら `patch` が合う。

## preflight と依存の監査

「Run release preflight」の step は、`release-check` の action で、open の alert を確かめる。

- Dependabot の open の alert は、件数・最も高い severity・一覧の URL を警告に出すだけで、止めない。一覧を取得できないときも警告にとどめる
- `warning: could not check Dependabot alerts` が出たときは、App の権限とトークンを、ユーザーに確かめてもらう。要る権限は Dependabot alerts の read
- code scanning・secret scanning の open の alert があるときと、その一覧を取得できないときは、止まる
  - alert は、解消（fixed）か理由付きの dismiss で 0 件にして、dry-run をやり直す
  - 一覧を取得できないときは、トークンと権限を直して、dry-run をやり直す

pecot-tools・pecot-workflow・pecot-visual の version を作る前に、プラグインごとに依存の監査が動く。dry-run でも実際に動く。

- 対象は、プラグインの配布ツリー（`@pecot/<name>-mcp`）。pecot-visual は、永続層も対象にする
- どちらかで high 以上の脆弱性を検出したときと、監査の結果を得られなかったときは、version の前で止まる。commit・タグ・push はできない
- high 以上でも止めない advisory は、`libs/repo/ci/src/audit-exceptions.json` に並べている
  - 期限で失効しないので、リリースのたびに各項目の `reevaluate` を読む
  - 上流に修正版が出ていれば、依存を上げて項目を消す
