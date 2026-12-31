## 0.8.4 (2026-12-31)

### 🩹 Fixes

- `project_activate` は、読み取ったボードが指定と異なると、設定ファイルを変更せずに失敗する。 ([#1874](https://github.com/pecotcraft/pecot/pull/1874), [#1325](https://github.com/pecotcraft/pecot/issues/1325))
  同じボードの設定ファイルが 2 つ以上あるときと、読み取れない設定ファイルがあるときも失敗する。
  標準の名前の設定ファイルが別のボードを指しているときも、上書きせずに失敗する。

- 設定ファイルに、ボードの URL（`board_url`）を記録しない。既存の `board_url` は無視する。 ([#1874](https://github.com/pecotcraft/pecot/pull/1874), [#1325](https://github.com/pecotcraft/pecot/issues/1325))
  `project_activate` の次の実行で削除するので、利用者の作業は不要になる。

- GHE.com のリポジトリで、GitHub の API の URL を修正する。 ([#1740](https://github.com/pecotcraft/pecot/pull/1740), [#1406](https://github.com/pecotcraft/pecot/issues/1406))
  review-finish の action は、ワークフローが動作している GitHub の PR にコメントを投稿する。

- MCP サーバのツールの定義を、ツールごとに 1 つのファイルに分割する。別々のツールを変更する PR は、ソースでコンフリクトしなくなる。 ([#1729](https://github.com/pecotcraft/pecot/pull/1729), [#1610](https://github.com/pecotcraft/pecot/issues/1610))
  ツールの名前・入力・出力と、ワークフローと action の動作は変わらない。

- `.pecot-session-title` のコメントから、削除したフックの記載を削除する。動作は変わらない。 ([#1727](https://github.com/pecotcraft/pecot/pull/1727), [#1651](https://github.com/pecotcraft/pecot/issues/1651))
- `integration/demo` のようなブランチから作業を始めると、`pr_restack` と `session_show` は、そのブランチを base にする。 ([#1866](https://github.com/pecotcraft/pecot/pull/1866), [#1667](https://github.com/pecotcraft/pecot/issues/1667))
  これまでは、開発ブランチを base にしていた。
  `pr_check` も、このブランチのスタックし直しに `pr_restack` を案内する。

- `pr_check` と `pr_restack` は、親の PR のマージ先のブランチが削除されると、その PR のマージ先を base にする。 ([#1856](https://github.com/pecotcraft/pecot/pull/1856), [#1668](https://github.com/pecotcraft/pecot/issues/1668))
  マージ前に削除されたときは、利用者への確認を案内する。
  これまでは、削除されたブランチを base にしていた。

- 自動レビューの Claude Code のトークンから、コードと Issue の書き込みの権限を削除する。 ([#1857](https://github.com/pecotcraft/pecot/pull/1857), [#1671](https://github.com/pecotcraft/pecot/issues/1671))
  行へのコメントの投稿者は `github-actions[bot]` に変わる。Claude の GitHub App は不要になる。
  ワークフローを更新するには、`workflow_install` を `force: true` で実行する。

- `pecot-review.yml` は、名前を変更したスキル `w-pr-review` を実行する。 ([#1798](https://github.com/pecotcraft/pecot/pull/1798), [#1764](https://github.com/pecotcraft/pecot/issues/1764))
- board-sync の action は、GitHub の一時的なエラーか接続の失敗で要求が失敗すると、同じ要求を最大 3 回再送する。 ([#1787](https://github.com/pecotcraft/pecot/pull/1787), [#1781](https://github.com/pecotcraft/pecot/issues/1781))
  Archived のカードを削除できないと、カードごとに Issue か PR の番号とエラーの内容をログに出力する。
  削除の対象のカードがボードから既に削除されていても、step を失敗にしない。

- board-sync と session-finish の action は、GitHub への変更の要求の間隔を 1 秒以上にし、要求を 1 件ずつ順番に送信する。 ([#1799](https://github.com/pecotcraft/pecot/pull/1799), [#1785](https://github.com/pecotcraft/pecot/issues/1785))
  並列に送信していた Issue の読み取りも、1 件ずつに変更する。

- 外部のシステムの実物を使用するテストを、**main へのマージの後に実行**する。プラグインの動作は変わらない。 ([#1804](https://github.com/pecotcraft/pecot/pull/1804), [#1794](https://github.com/pecotcraft/pecot/issues/1794))
- board-sync と session-finish の action は、レート制限のエラーを受信すると、残りの要求を送信せずに step を失敗にする。 ([#1803](https://github.com/pecotcraft/pecot/pull/1803), [#1795](https://github.com/pecotcraft/pecot/issues/1795))
  停止の原因と、再実行できる時刻をログに出力する。
  board-sync は、GraphQL API の残りが 0 のときも、ボードを読み取らずに step を失敗にする。

- tracker-sync と github-ops の action は、GitHub への変更の要求の間隔を 1 秒以上にする。 ([#1858](https://github.com/pecotcraft/pecot/pull/1858), [#1796](https://github.com/pecotcraft/pecot/issues/1796))
  `gh` が画像の添付のために送信する要求の間隔は変更しない。
  この 2 つの action と pr_wait は、要求を 1 件ずつ順番に送信する。

- 自動レビューが指摘の一覧を投稿せずに終了すると、review-finish の action が PR にコメントする。 ([#1839](https://github.com/pecotcraft/pecot/pull/1839), [#1828](https://github.com/pecotcraft/pecot/issues/1828))
  w-pr-review は、PR の差分の一部しか読めないときも、読んでいないファイルを記載した指摘の一覧を投稿する。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.8.3 (2026-12-28)

### 🩹 Fixes

- 開発用の設定が読む、テストの規則とレポーターのパスを変更する。配布物の動作は変わらない。 ([#1714](https://github.com/pecotcraft/pecot/pull/1714), [#1688](https://github.com/pecotcraft/pecot/issues/1688))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.8.2 (2026-12-27)

### 🩹 Fixes

- ボードの進行の欄を確認する処理のコメントを、確認する欄と選択肢の記載に変更する。動作は変わらない。 ([#1686](https://github.com/pecotcraft/pecot/pull/1686), [#1683](https://github.com/pecotcraft/pecot/issues/1683))
- board-sync の action から、入力 `dry-run` を削除する。 ([#1695](https://github.com/pecotcraft/pecot/pull/1695), [#1338](https://github.com/pecotcraft/pecot/issues/1338))
  `dry-run: true` を指定したワークフローは、ボードを変更し、Archived の 20 件を超えるカードも削除する。
  board-sync を呼び出すワークフローの `with` から、`dry-run` を削除する。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.8.1 (2026-12-26)

### 🩹 Fixes

- MCP ツール `pr_check` は、親の PR がマージ済みのときに、開発ブランチではなく親の PR のマージ先を PR の base として確認する。 ([#1666](https://github.com/pecotcraft/pecot/pull/1666), [#1646](https://github.com/pecotcraft/pecot/issues/1646))
  スタック先の Issue の無い記録では、`.pecot-base` の記録のブランチを PR の base として確認する。

- `engines.node` と、ワークフローが導入する Node.js のバージョンを更新する。 ([#1664](https://github.com/pecotcraft/pecot/pull/1664), [#1647](https://github.com/pecotcraft/pecot/issues/1647))
  脆弱性を修正した 24.24.0 以降の 24 系か、26.15.1 以降にする。

- `session_start` の呼び出し方の案内から、削除した引数 `reads` を削除する。 ([#1598](https://github.com/pecotcraft/pecot/pull/1598), [#1590](https://github.com/pecotcraft/pecot/issues/1590))
- 使用しなくなった、Issue の属性の値を確認する処理を削除する。 ([#1607](https://github.com/pecotcraft/pecot/pull/1607), [#1320](https://github.com/pecotcraft/pecot/issues/1320))
- ツールの名前と入力の一覧から `issue_comment_check` を、グループの一覧から `issue_comment` を削除する。 ([#1595](https://github.com/pecotcraft/pecot/pull/1595), [#1321](https://github.com/pecotcraft/pecot/issues/1321))
- `branch_check` が表示する、前提のブランチの上にスタックする操作の案内から、`issue_check` が受け付けない `method: update` を削除する。 ([#1617](https://github.com/pecotcraft/pecot/pull/1617), [#1322](https://github.com/pecotcraft/pecot/issues/1322))
- MCP ツール `issue_dependency_check` を削除する。 ([#1617](https://github.com/pecotcraft/pecot/pull/1617), [#1322](https://github.com/pecotcraft/pecot/issues/1322))
  許可の設定に、このツールの行があれば削除できる。
  Issue の前提は、公式の MCP の `issue_dependency_write` で直接変更する。

- MCP ツール `pr_check` から、PR をマージする前の確認（`method: merge`）と、stash が残っているかの確認を削除する。 ([#1622](https://github.com/pecotcraft/pecot/pull/1622), [#1323](https://github.com/pecotcraft/pecot/issues/1323))
  `pr_check` は、PR の作成（`create`）と変更（`update`）の前だけに呼び出す。

- MCP ツール `pr_restack` から、入力 `check` と出力の `cause`・`pullRequest` を削除する。 ([#1640](https://github.com/pecotcraft/pecot/pull/1640), [#1324](https://github.com/pecotcraft/pecot/issues/1324))
  親の PR のマージ先が開発ブランチ以外なら、そのブランチへスタックし直す。
  利用者が開始した rebase の途中では、rebase を変更せずに停止する。

- `project_link`・`project_set`・`project_unset` を削除する。 ([#1589](https://github.com/pecotcraft/pecot/pull/1589), [#1328](https://github.com/pecotcraft/pecot/issues/1328))
  リポジトリの登録と `aggregation_repo` は、`.pecot/config/projects/` の設定ファイルを直接変更する。

- git の操作の要件を Rule に合意し直し、シナリオのテストを追加する。 ([#1544](https://github.com/pecotcraft/pecot/pull/1544), [#1368](https://github.com/pecotcraft/pecot/issues/1368))
  プラグインと action の動作は変わらない。

- 列と `Status` を変更する方法の案内から、削除したツール `board_check` の名前を削除する。 ([#1586](https://github.com/pecotcraft/pecot/pull/1586), [#1317](https://github.com/pecotcraft/pecot/issues/1317))
- MCP ツール `board_show` の名前を `issue_judge` に変更し、入力 `json` と `repo` を削除する。 ([#1580](https://github.com/pecotcraft/pecot/pull/1580), [#1318](https://github.com/pecotcraft/pecot/issues/1318))
  旧名は呼び出せず、`json` と `repo` の指定は `invalid-input` で失敗する。
  許可の一覧の `board_show` は `issue_judge` に変更する。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.8.0 (2026-12-24)

### 🚀 Features

- w-pr のスクリプト 4 つを、MCP のツール `pr_wait`・`pr_attachment_render`・`pr_attachment_create` に置き換える。 ([#1441](https://github.com/pecotcraft/pecot/pull/1441), [#1434](https://github.com/pecotcraft/pecot/issues/1434))
  `app_create` は gh を実行せず、REST API で鍵を登録する。Playwright MCP は `file://` の URL を開ける。


### 🩹 Fixes

- プラグインとライブラリの中の **スクリプトの場所** の変更に合わせて、build とリリースの設定を修正する。動作は変わらない。 ([#1449](https://github.com/pecotcraft/pecot/pull/1449), [#1430](https://github.com/pecotcraft/pecot/issues/1430))
- リポの中の **CI とリリースのスクリプトの場所** の変更に合わせて、build とリリースの設定を修正する。動作は変わらない。 ([#1446](https://github.com/pecotcraft/pecot/pull/1446), [#1430](https://github.com/pecotcraft/pecot/issues/1430))
- 開発用の設定で、**テストの target の名前** を `test-<分類>` の形にそろえる。 ([#1468](https://github.com/pecotcraft/pecot/pull/1468), [#1458](https://github.com/pecotcraft/pecot/issues/1458))
  分類は `mcp`・`skills`・`hooks`・`release`・`features`・`assets`・`docs`・`lib` の 8 つにする。
  プラグインの動作は変わらない。

- github-ops の `workflow-doctor` は、名前の一覧を読むトークンを自分で発行し、実行に入力の警告が表示されなくなる。 ([#1472](https://github.com/pecotcraft/pecot/pull/1472), [#1462](https://github.com/pecotcraft/pecot/issues/1462))
  `pecot-github-ops.yml` の雛形の版は 9 になるので、`workflow_install` で更新する。

- github-ops とボードの同期は、GitHub App の鍵を `PECOT_WORKFLOW_APP_*` の 1 組から読む。 ([#1438](https://github.com/pecotcraft/pecot/pull/1438), [#1105](https://github.com/pecotcraft/pecot/issues/1105))
  `PECOT_AGENT_APP_*`・`PECOT_BOARD_SYNC_APP_*` は読まないので、ワークフローの更新の前に新しい名前で登録する。

- `workflow_doctor` は、GitHub App の権限の不足と、前の名前の鍵の登録を、対処の手順と合わせて報告する。 ([#1447](https://github.com/pecotcraft/pecot/pull/1447), [#1106](https://github.com/pecotcraft/pecot/issues/1106))
  github-ops の `workflow-doctor` は、App のインストールの権限と、鍵の登録の有無を返す。
  `pecot-github-ops.yml` の雛形の版は 8 になるので、`workflow_install` で更新する。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.7.2 (2026-12-22)

### 🩹 Fixes

- pecot-actions のワークフローを、actions/workflows/ と pecot-workflow の cli/workflows/ に置く。 ([#1423](https://github.com/pecotcraft/pecot/pull/1423), [#1418](https://github.com/pecotcraft/pecot/issues/1418))
  workflow_install・workflow_doctor の説明も、ワークフローとして書き直す。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.7.1 (2026-12-18)

### 🩹 Fixes

- エージェントが読む文書とテストの題・コメントの用語を、**ISTQB の語**（コンポーネントテスト・リグレッション・カバレッジなど）にそろえる。 ([#1375](https://github.com/pecotcraft/pecot/pull/1375), [#1374](https://github.com/pecotcraft/pecot/issues/1374))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.7.0 (2026-12-16)

### 🚀 Features

- `issue_check`・`issue_comment_check`・`pr_check` は本文を雛形と照合しなくなった。 ([#1262](https://github.com/pecotcraft/pecot/pull/1262), [#1172](https://github.com/pecotcraft/pecot/issues/1172))
  引数 `template`・`template_text`・`screenshot` を削除し、指定するとエラーになる。
  review-finish の action も作成したコメントを照合しなくなった。


### 🩹 Fixes

- `app_create` の App の既定の名前を `pecot-workflow-<owner>` に、鍵の名前を `PECOT_WORKFLOW_APP_*` に変更する。 ([#1266](https://github.com/pecotcraft/pecot/pull/1266), [#1265](https://github.com/pecotcraft/pecot/issues/1265))
  前の版の `PECOT_APP_*` の鍵は読まず、登録済みとしても扱わない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.6.0 (2026-12-14)

### 🚀 Features

- MCP ツール `app_create` を追加した。GitHub App を作成し、鍵を組織かリポの Actions に登録する。 ([#1124](https://github.com/pecotcraft/pecot/pull/1124), [#1103](https://github.com/pecotcraft/pecot/issues/1103))
  秘密鍵は会話と結果に含めない。ツールの打ち切りを 15 分にした。

- 計画のコメントを Story・Rules・Questions の h2 にし、シナリオごとに Given・When・Then の語の後ろに文を続けて書く形にした。 ([#1147](https://github.com/pecotcraft/pecot/pull/1147), [#1140](https://github.com/pecotcraft/pecot/issues/1140))
  計画の見出しと折りたたみのチェックと、CUJ の「流す先」の項目を削除した。
  Questions には、決定のカードの問いと選ばれた案をそのまま写す形にした。


### 🩹 Fixes

- 独自の worktree の機能（スキル・MCP ツール・設定・フック・wtN の扱い）を廃止した。 ([#994](https://github.com/pecotcraft/pecot/pull/994), [#991](https://github.com/pecotcraft/pecot/issues/991))
  スキル w-repo-add・w-release と、`release_check`・github-ops の `release-create` も廃止した。
  リポの登録は w-onboarding が行う。

- w-release の取り残しを消した。 ([#1012](https://github.com/pecotcraft/pecot/pull/1012), [#997](https://github.com/pecotcraft/pecot/issues/997))
  `project_link` の `changelog_file`・`package`・`clear_packages`・`release_type` が無くなる。
  `pr_check` の `pr/release`・`title-scope` と、release-check の入力 `version`・`package` も無くなる。

- テーマの宣言（`pecot-theme.json`）の誤りの文言が、同梱の `THEME.md` の絶対パスを案内するようにした。 ([#1007](https://github.com/pecotcraft/pecot/pull/1007), [#998](https://github.com/pecotcraft/pecot/issues/998))
  npm の配布物にも `assets/slidev/THEME.md` を入れた。
  コードのコメントとテストの説明が、消えた設計文書を指さないようにした。

- 同梱するコードのコメントが、actions の定義書の review-finish を指すようにした。 ([#1004](https://github.com/pecotcraft/pecot/pull/1004), [#999](https://github.com/pecotcraft/pecot/issues/999))
- 自動レビューの後始末（review-finish）の判定から、action が渡さない入力の形と、その形だけが生む値を消した。PR に書くコメントと判定は変わらない。 ([#1018](https://github.com/pecotcraft/pecot/pull/1018), [#1008](https://github.com/pecotcraft/pecot/issues/1008))
- テストの本体を、Given・When・Then の 3 種類の step に分けて書き直した。ライブラリの動作は変わらない。 ([#1116](https://github.com/pecotcraft/pecot/pull/1116), [#1089](https://github.com/pecotcraft/pecot/issues/1089))
- GitHub App の manifest を同梱した。manifest を読むツールは後の版で追加するので、利用者の操作は変わらない。 ([#1111](https://github.com/pecotcraft/pecot/pull/1111), [#1102](https://github.com/pecotcraft/pecot/issues/1102))
- テストレベルの表を `test-levels.txt` に改めた。 ([#1167](https://github.com/pecotcraft/pecot/pull/1167), [#1158](https://github.com/pecotcraft/pecot/issues/1158))
  値は JSTQB のテストレベル（`component`・`component-integration`・`system-integration`・`system`）にした。

- 本文の検証と `Closes #N` の探索が、インラインコードを GitHub と同じ形（CommonMark と GFM）で見つけるようにした。 ([#1003](https://github.com/pecotcraft/pecot/pull/1003), [#981](https://github.com/pecotcraft/pecot/issues/981))
  改行をまたぐコードスパンの中身を検証にかけず、コードスパンの中の改行を段落の改行に数えない。
  インラインコードで始まる行の前の改行は、段落の改行として止める。

- **ラベル起動の自動処理を消した**。w-auto・auto の 3 つの action・`name: "auto"` が無くなる。 ([#993](https://github.com/pecotcraft/pecot/pull/993), [#990](https://github.com/pecotcraft/pecot/issues/990))
  入れているリポは、`.github/workflows/pecot-auto.yml`・起動ラベル・`PECOT_AUTO_` で始まる変数を消す。
  消すまでは、起動ラベルを付けると `pecot-auto.yml` が失敗する。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.5.1 (2026-11-30)

### 🩹 Fixes

- ブランチ名を読み取る処理のコメントと w-help の参照を、今のブランチ名の組み方とカードの動かし方に合わせた。 ([#975](https://github.com/pecotcraft/pecot/pull/975), [#952](https://github.com/pecotcraft/pecot/issues/952))
- 本文の検証と `Closes #N` の探索が、コードブロックを GitHub と同じ形（CommonMark と GFM）で見つけるようにした。 ([#979](https://github.com/pecotcraft/pecot/pull/979), [#956](https://github.com/pecotcraft/pecot/issues/956))
  4 個以上の空白かタブで字下げした ```` ``` ```` の行を、フェンスとして読まない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.5.0 (2026-11-30)

### 🚀 Features

- pecot-workflow のすべての MCP ツールが入力 `directory` を受け、渡した Git リポジトリのルートで動くようになった。 ([#966](https://github.com/pecotcraft/pecot/pull/966), [#959](https://github.com/pecotcraft/pecot/issues/959))
  Git の外のセッションで `directory` を省くと、直下の Git リポジトリを候補に挙げて失敗を返す。instructions にも候補を並べる。

- `workflow_doctor` の `auto` が、起動ラベル・Status の Needs Attention・ボードの既定の自動化・CI の名前を確かめるようにした。 ([#961](https://github.com/pecotcraft/pecot/pull/961), [#716](https://github.com/pecotcraft/pecot/issues/716))
  w-onboarding に、自動処理を入れる Step を足した。


### 🩹 Fixes

- 自動処理の結果のファイルの本文がテンプレートに合わないときも、`auto-finish` が本文をコードブロックに入れて結果のコメントを書くようにした。 ([#954](https://github.com/pecotcraft/pecot/pull/954), [#948](https://github.com/pecotcraft/pecot/issues/948))
  スキル w-auto に、結果のファイルの本文の書き方を書いた。

- 自動レビューと引き継ぎの雛形が `PECOT_AGENT_APP_*` を読まなくなり、自動処理の鍵を置いても投稿者が替わらない。 ([#953](https://github.com/pecotcraft/pecot/pull/953), [#941](https://github.com/pecotcraft/pecot/issues/941))
  Claude の GitHub App を入れられないリポでは、自動レビューが動かない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.4.0 (2026-11-29)

### 🚀 Features

- pecot-workflow の MCP サーバから、GitHub の API を呼ぶ処理をなくした。 ([#926](https://github.com/pecotcraft/pecot/pull/926), [#799](https://github.com/pecotcraft/pecot/issues/799))
  tracker-sync の source に issue-surface を足し、Issue の機能の写しと今のスキーマの差を Tracker に書く。

- **`github-ops` の `pr-attach`** を足し、クラウドのスレッドの w-pr が PR に画像を載せられるようにした。 ([#927](https://github.com/pecotcraft/pecot/pull/927), [#911](https://github.com/pecotcraft/pecot/issues/911))
  雛形 `pecot-github-ops.yml` は版 3 で、secret `PECOT_ATTACH_TOKEN` に fine-grained PAT を置いて使う。

- **`github-ops` の `markdown-render`** を足し、w-pr は端末とクラウドのどちらの Markdown もこれで描く。 ([#937](https://github.com/pecotcraft/pecot/pull/937), [#915](https://github.com/pecotcraft/pecot/issues/915))
  雛形 `pecot-github-ops.yml` は版 4 になったので、`workflow_install` で置き直す。

- 自動処理が作った PR の CI が落ちると、雛形 `pecot-auto.yml` が `workflow_run` で起動するようにした。 ([#945](https://github.com/pecotcraft/pecot/pull/945), [#715](https://github.com/pecotcraft/pecot/issues/715))
  スキル w-auto の `ci-fix` が、同じブランチで直して push する。
  CI を直す回数が上限に達したときの結果のコメントに、落ちている CI の名前と実行の記録の URL を書くようにした。

- ボード・ブランチ・PR・ボードの設定・リリースを、公式の GitHub MCP と github-ops で書く形にした。 ([#913](https://github.com/pecotcraft/pecot/pull/913), [#798](https://github.com/pecotcraft/pecot/issues/798))
  チェックのツールを 5 つ足し、GitHub に読み書きしていた 11 のツールをなくした。


### 🩹 Fixes

- 書き込む MCP ツールが、定義書どおりに `destructiveHint` と `idempotentHint` を明示するようにした。 ([#920](https://github.com/pecotcraft/pecot/pull/920), [#806](https://github.com/pecotcraft/pecot/issues/806))
  読むだけのツールは `readOnlyHint: true` だけを返す。ツールの動きは変わらない。

- workflow-core のテストに名前の付いた **Allure の step** を書き、 ([#910](https://github.com/pecotcraft/pecot/pull/910), [#834](https://github.com/pecotcraft/pecot/issues/834))
  step の無いテストを `test-unit` で止めるようにした。プラグインの動作は変わらない。

- CHANGELOG の版の節から作るリリースノートに、ファイル末尾の版のリンク定義が入らないようにした。 ([#924](https://github.com/pecotcraft/pecot/pull/924), [#916](https://github.com/pecotcraft/pecot/issues/916))
  本文が使うリンクと脚注の定義だけを残し、節の外にある定義は本文の末尾に加える。
  `release_check` の返すリリースノートと、release-check の action の出すリリースノートに当たる。

- `link-branch` がブランチを作れなかったとき、同じ名前のブランチの有無を読み、エラーの文で理由と直し方を示すようにした。 ([#925](https://github.com/pecotcraft/pecot/pull/925), [#917](https://github.com/pecotcraft/pecot/issues/917))
  同じ名前のブランチが Issue につながっていれば、`gh issue develop` と同じく作らずに返す。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.3.0 (2026-11-27)

### 🚀 Features

- MCP のサーバを npm の `@pecot/workflow-mcp` から npx で起動するようにし、`bin/` と `pecot` の CLI をなくした。 ([#862](https://github.com/pecotcraft/pecot/pull/862), [#794](https://github.com/pecotcraft/pecot/issues/794))
  release check の判定を workflow-core に移し、同じ判定の `release-check` の action を足した。

- Issue とコメントを公式の GitHub MCP で書く形にし、pecot-workflow は書く前に通すチェックのツールだけを持つ。 ([#891](https://github.com/pecotcraft/pecot/pull/891), [#797](https://github.com/pecotcraft/pecot/issues/797))
  Issue を読み書きする 8 つのツールをなくし、テンプレートの frontmatter を公式のツールの引数の名前にした。
  自動処理の雛形は公式の MCP サーバを Docker で起動するので、`workflow_install` で入れ直す。

- 公式の GitHub の MCP に手の無い操作を 1 つずつ行う `github-ops` の action と、雛形 `pecot-github-ops.yml` を足した。 ([#861](https://github.com/pecotcraft/pecot/pull/861), [#793](https://github.com/pecotcraft/pecot/issues/793))
  `workflow_install` と `workflow_doctor` が、この雛形も扱う。


### 🩹 Fixes

- 開発用のテストの **Allure の結果** に、重大度（severity）を付けた。プラグインとライブラリの動作は変わらない。 ([#869](https://github.com/pecotcraft/pecot/pull/869), [#812](https://github.com/pecotcraft/pecot/issues/812))
- 開発用のテストの **Allure の結果** に、テストの層（unit・integration・e2e）を付けた。プラグインとライブラリの動作は変わらない。 ([#870](https://github.com/pecotcraft/pecot/pull/870), [#813](https://github.com/pecotcraft/pecot/issues/813))
- 開発用の依存（**nx 24.0.7・typescript-eslint 8.74.0・vitest 5.1.2** など）を更新した。プラグインとライブラリの動作は変わらない。 ([#856](https://github.com/pecotcraft/pecot/pull/856), [#854](https://github.com/pecotcraft/pecot/issues/854))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.2.0 (2026-11-27)

### 🚀 Features

- Actions だけで動く処理を、ワークフローが `uses:` で呼ぶ pecot の action（`actions/`）に移した。 ([#845](https://github.com/pecotcraft/pecot/pull/845), [#792](https://github.com/pecotcraft/pecot/issues/792))
  MCP から `board_sync` など 6 つのツールを消し、雛形は npx の代わりに action を SHA で固定して呼ぶ。


### 🩹 Fixes

- 開発用のテストの **Allure の結果** に、機能の階層（epic・feature・story）を付けた。プラグインとライブラリの動作は変わらない。 ([#848](https://github.com/pecotcraft/pecot/pull/848), [#811](https://github.com/pecotcraft/pecot/issues/811))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.1.0 (2026-11-27)

### 🚀 Features

- pecot-workflow と GitHub Actions の処理が共有するコードを、`libs/workflow-core` に移した。プラグインの動作は変わらない。 ([#819](https://github.com/pecotcraft/pecot/pull/819), [#791](https://github.com/pecotcraft/pecot/issues/791))

### 🩹 Fixes

- 開発用のテストが、テストレポートに **何を確認したかの説明** を残す。プラグインの動作は変わらない。 ([#842](https://github.com/pecotcraft/pecot/pull/842), [#815](https://github.com/pecotcraft/pecot/issues/815))
- 開発用のテストが、判定で使った **CLI・MCP・hook の出力** を Allure の添付として残す。プラグインの動作は変わらない。 ([#831](https://github.com/pecotcraft/pecot/pull/831), [#816](https://github.com/pecotcraft/pecot/issues/816))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

<!-- この行は初回リリース前に必要。nx release は先頭へ追記する -->
