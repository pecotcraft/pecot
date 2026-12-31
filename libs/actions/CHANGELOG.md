## 4.0.2 (2026-12-31)

### 🩹 Fixes

- 設定ファイルに、ボードの URL（`board_url`）を記録しない。既存の `board_url` は無視する。 ([#1874](https://github.com/pecotcraft/pecot/pull/1874), [#1325](https://github.com/pecotcraft/pecot/issues/1325))
  `project_activate` の次の実行で削除するので、利用者の作業は不要になる。

- GHE.com のリポジトリで、GitHub の API の URL を修正する。 ([#1740](https://github.com/pecotcraft/pecot/pull/1740), [#1406](https://github.com/pecotcraft/pecot/issues/1406))
  review-finish の action は、ワークフローが動作している GitHub の PR にコメントを投稿する。

- `lint-dist` は、コミットした dist とビルドした結果が異なるとき、異なるファイルのパスをすべて表示する。 ([#1745](https://github.com/pecotcraft/pecot/pull/1745), [#1411](https://github.com/pecotcraft/pecot/issues/1411))
  action とワークフローの動作は変わらない。

- MCP サーバのツールの定義を、ツールごとに 1 つのファイルに分割する。別々のツールを変更する PR は、ソースでコンフリクトしなくなる。 ([#1729](https://github.com/pecotcraft/pecot/pull/1729), [#1610](https://github.com/pecotcraft/pecot/issues/1610))
  ツールの名前・入力・出力と、ワークフローと action の動作は変わらない。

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

- テスト環境用の自動レビューと引き継ぎのモデルの設定を、**テスト環境のリポジトリだけに登録**する。プラグインと action の動作は変わらない。 ([#1870](https://github.com/pecotcraft/pecot/pull/1870), [#1862](https://github.com/pecotcraft/pecot/issues/1862))
- システム統合テストで使用する**ファイルの一覧だけを変更**する。action とワークフローの動作は変わらない。 ([#1869](https://github.com/pecotcraft/pecot/pull/1869), [#1868](https://github.com/pecotcraft/pecot/issues/1868))
- ドキュメントサイトのツール・action・ワークフローのページに、何をするものかといつ使用するかの説明を表示する。 ([#1744](https://github.com/pecotcraft/pecot/pull/1744), [#1220](https://github.com/pecotcraft/pecot/issues/1220))
  配布物の動作は変わらない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 4.0.1 (2026-12-28)

### 🩹 Fixes

- 開発用の設定が読む、テストの規則とレポーターのパスを変更する。配布物の動作は変わらない。 ([#1714](https://github.com/pecotcraft/pecot/pull/1714), [#1688](https://github.com/pecotcraft/pecot/issues/1688))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 4.0.0 (2026-12-27)

### 🩹 Fixes

- 開発者向けのコマンドの Rule とシナリオを追加する。`sync-templates --write` は、写しにだけあるワークフローを削除する。 ([#1685](https://github.com/pecotcraft/pecot/pull/1685), [#1644](https://github.com/pecotcraft/pecot/issues/1644))
  写しと定義書の確認を、`lint-workflows`・`lint-interface` の target にする。ワークフローと action の動作は変わらない。

### ⚠️  Breaking Changes

- board-sync の action から、入力 `dry-run` を削除する。 ([#1695](https://github.com/pecotcraft/pecot/pull/1695), [#1338](https://github.com/pecotcraft/pecot/issues/1338))
  `dry-run: true` を指定したワークフローは、ボードを変更し、Archived の 20 件を超えるカードも削除する。
  board-sync を呼び出すワークフローの `with` から、`dry-run` を削除する。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 3.0.1 (2026-12-26)

### 🩹 Fixes

- `engines.node` と、ワークフローが導入する Node.js のバージョンを更新する。 ([#1664](https://github.com/pecotcraft/pecot/pull/1664), [#1647](https://github.com/pecotcraft/pecot/issues/1647))
  脆弱性を修正した 24.24.0 以降の 24 系か、26.15.1 以降にする。

- 共通機能要件と非機能要件の Rule のシナリオを追加し、テストの入力に board-sync の action を追加する。ワークフローと action の動作は変わらない。 ([#1674](https://github.com/pecotcraft/pecot/pull/1674), [#1652](https://github.com/pecotcraft/pecot/issues/1652))
- `session_start` の呼び出し方の案内から、削除した引数 `reads` を削除する。 ([#1598](https://github.com/pecotcraft/pecot/pull/1598), [#1590](https://github.com/pecotcraft/pecot/issues/1590))
- 使用しなくなった、Issue の属性の値を確認する処理を削除する。 ([#1607](https://github.com/pecotcraft/pecot/pull/1607), [#1320](https://github.com/pecotcraft/pecot/issues/1320))
- `pecot-review.yml` と `pecot-handoff.yml` で許可するツールの一覧から、削除したツール `issue_comment_check` を外す。 ([#1595](https://github.com/pecotcraft/pecot/pull/1595), [#1321](https://github.com/pecotcraft/pecot/issues/1321))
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

- action の dist のコミット漏れを検出する検査のテストを、合意した要件のシナリオに変更する。 ([#1552](https://github.com/pecotcraft/pecot/pull/1552), [#1364](https://github.com/pecotcraft/pecot/issues/1364))
  action とワークフローの動作は変わらない。

- 4 つのワークフローを、GitHub へ接続せずに実行するシステムテストを追加する。ワークフローと action の動作は変わらない。 ([#1555](https://github.com/pecotcraft/pecot/pull/1555), [#1401](https://github.com/pecotcraft/pecot/issues/1401))
- action とワークフローのシナリオを pecot-actions の project に移動し、開発用の設定を修正する。 ([#1499](https://github.com/pecotcraft/pecot/pull/1499), [#1484](https://github.com/pecotcraft/pecot/issues/1484))
  プラグインと action の動作は変わらない。

- 列と `Status` を変更する方法の案内から、削除したツール `board_check` の名前を削除する。 ([#1586](https://github.com/pecotcraft/pecot/pull/1586), [#1317](https://github.com/pecotcraft/pecot/issues/1317))
- MCP ツール `board_show` の名前を `issue_judge` に変更し、入力 `json` と `repo` を削除する。 ([#1580](https://github.com/pecotcraft/pecot/pull/1580), [#1318](https://github.com/pecotcraft/pecot/issues/1318))
  旧名は呼び出せず、`json` と `repo` の指定は `invalid-input` で失敗する。
  許可の一覧の `board_show` は `issue_judge` に変更する。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 3.0.0 (2026-12-24)

### 🚀 Features

- github-ops の `workflow-doctor` は、名前の一覧を読むトークンを自分で発行し、実行に入力の警告が表示されなくなる。 ([#1472](https://github.com/pecotcraft/pecot/pull/1472), [#1462](https://github.com/pecotcraft/pecot/issues/1462))
  `pecot-github-ops.yml` の雛形の版は 9 になるので、`workflow_install` で更新する。

- `workflow_doctor` は、GitHub App の権限の不足と、前の名前の鍵の登録を、対処の手順と合わせて報告する。 ([#1447](https://github.com/pecotcraft/pecot/pull/1447), [#1106](https://github.com/pecotcraft/pecot/issues/1106))
  github-ops の `workflow-doctor` は、App のインストールの権限と、鍵の登録の有無を返す。
  `pecot-github-ops.yml` の雛形の版は 8 になるので、`workflow_install` で更新する。


### 🩹 Fixes

- action の入口のファイルを `dist/index.js` から `dist/index.mjs` に変更する。`uses:` のパスと action の動作は変わらない。 ([#1446](https://github.com/pecotcraft/pecot/pull/1446), [#1430](https://github.com/pecotcraft/pecot/issues/1430))
- w-pr のスクリプト 4 つを、MCP のツール `pr_wait`・`pr_attachment_render`・`pr_attachment_create` に置き換える。 ([#1441](https://github.com/pecotcraft/pecot/pull/1441), [#1434](https://github.com/pecotcraft/pecot/issues/1434))
  `app_create` は gh を実行せず、REST API で鍵を登録する。Playwright MCP は `file://` の URL を開ける。

- 開発用の設定で、**テスト環境のワークフローの写し** を自動で更新する。プラグインと action の動作は変わらない。 ([#1466](https://github.com/pecotcraft/pecot/pull/1466), [#1445](https://github.com/pecotcraft/pecot/issues/1445))
- 開発用の設定で、**テストの target の名前** を `test-<分類>` の形にそろえる。 ([#1468](https://github.com/pecotcraft/pecot/pull/1468), [#1458](https://github.com/pecotcraft/pecot/issues/1458))
  分類は `mcp`・`skills`・`hooks`・`release`・`features`・`assets`・`docs`・`lib` の 8 つにする。
  プラグインの動作は変わらない。

### ⚠️  Breaking Changes

- github-ops とボードの同期は、GitHub App の鍵を `PECOT_WORKFLOW_APP_*` の 1 組から読む。 ([#1438](https://github.com/pecotcraft/pecot/pull/1438), [#1105](https://github.com/pecotcraft/pecot/issues/1105))
  `PECOT_AGENT_APP_*`・`PECOT_BOARD_SYNC_APP_*` は読まないので、ワークフローの更新の前に新しい名前で登録する。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 2.2.0 (2026-12-22)

### 🚀 Features

- PR の CI で、システムテストとシステム統合テストの Scenario を実行する。 ([#1415](https://github.com/pecotcraft/pecot/pull/1415), [#1402](https://github.com/pecotcraft/pecot/issues/1402))
  pecot-tools は、ECR・RDS・EC2 の存在しない資源のエラーを、対象が無いことを示すエラーとして返す。
  pecot-handoff.yml は、変数 PECOT_HANDOFF_ALLOWED_BOTS に名前を並べた bot の PR も引き継ぐ。


### 🩹 Fixes

- pecot-actions のワークフローを、actions/workflows/ と pecot-workflow の cli/workflows/ に置く。 ([#1423](https://github.com/pecotcraft/pecot/pull/1423), [#1418](https://github.com/pecotcraft/pecot/issues/1418))
  workflow_install・workflow_doctor の説明も、ワークフローとして書き直す。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 2.1.2 (2026-12-21)

### 🩹 Fixes

- w-handoff は、前提の設定や specs/ のパスの有無にかかわらず、PR の変更の影響を受けるサブタスクにマージを知らせる。 ([#1391](https://github.com/pecotcraft/pecot/pull/1391), [#1355](https://github.com/pecotcraft/pecot/issues/1355))
  引き継ぎの雛形の版を handoff 7 にし、使わなくなった前提の読み取りのツールの許可を外す。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 2.1.1 (2026-12-18)

### 🩹 Fixes

- エージェントが読む文書とテストの題・コメントの用語を、**ISTQB の語**（コンポーネントテスト・リグレッション・カバレッジなど）にそろえる。 ([#1375](https://github.com/pecotcraft/pecot/pull/1375), [#1374](https://github.com/pecotcraft/pecot/issues/1374))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 2.1.0 (2026-12-16)

### 🚀 Features

- `issue_check`・`issue_comment_check`・`pr_check` は本文を雛形と照合しなくなった。 ([#1262](https://github.com/pecotcraft/pecot/pull/1262), [#1172](https://github.com/pecotcraft/pecot/issues/1172))
  引数 `template`・`template_text`・`screenshot` を削除し、指定するとエラーになる。
  review-finish の action も作成したコメントを照合しなくなった。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 2.0.0 (2026-12-14)

### 🩹 Fixes

- README と npm のパッケージの README を、公開サイトの各プラグインのページへの案内だけにした。 ([#996](https://github.com/pecotcraft/pecot/pull/996), [#992](https://github.com/pecotcraft/pecot/issues/992))
  ツールの仕様は、公開サイトの定義書にある。

- テーマの宣言（`pecot-theme.json`）の誤りの文言が、同梱の `THEME.md` の絶対パスを案内するようにした。 ([#1007](https://github.com/pecotcraft/pecot/pull/1007), [#998](https://github.com/pecotcraft/pecot/issues/998))
  npm の配布物にも `assets/slidev/THEME.md` を入れた。
  コードのコメントとテストの説明が、消えた設計文書を指さないようにした。

- 同梱するコードのコメントが、actions の定義書の review-finish を指すようにした。 ([#1004](https://github.com/pecotcraft/pecot/pull/1004), [#999](https://github.com/pecotcraft/pecot/issues/999))
- 自動レビューの後始末（review-finish）の判定から、action が渡さない入力の形と、その形だけが生む値を消した。PR に書くコメントと判定は変わらない。 ([#1018](https://github.com/pecotcraft/pecot/pull/1018), [#1008](https://github.com/pecotcraft/pecot/issues/1008))
- 配る雛形の claude-code-action を v1.0.290 に、create-github-app-token を v3.4.0 に上げた。 ([#1019](https://github.com/pecotcraft/pecot/pull/1019), [#1009](https://github.com/pecotcraft/pecot/issues/1009))
  雛形の 1 行目の版は変えていない。

- 依存パッケージを 3 件更新。 ([#1083](https://github.com/pecotcraft/pecot/pull/1083))
  `actions/setup-node` を 7.1.0 から 7.2.0 に更新。
  `anthropics/claude-code-action` を 1.0.290 から 1.0.296 に更新、ほか 1 件。

- テストを Given・When・Then の step に分け、テストスイートと lint で書式を確かめるようにした。配布物の動作は変わらない。 ([#1119](https://github.com/pecotcraft/pecot/pull/1119), [#1093](https://github.com/pecotcraft/pecot/issues/1093))
- MCP ツール `app_create` を追加した。GitHub App を作成し、鍵を組織かリポの Actions に登録する。 ([#1124](https://github.com/pecotcraft/pecot/pull/1124), [#1103](https://github.com/pecotcraft/pecot/issues/1103))
  秘密鍵は会話と結果に含めない。ツールの打ち切りを 15 分にした。

- 計画のコメントを Story・Rules・Questions の h2 にし、シナリオごとに Given・When・Then の語の後ろに文を続けて書く形にした。 ([#1147](https://github.com/pecotcraft/pecot/pull/1147), [#1140](https://github.com/pecotcraft/pecot/issues/1140))
  計画の見出しと折りたたみのチェックと、CUJ の「流す先」の項目を削除した。
  Questions には、決定のカードの問いと選ばれた案をそのまま写す形にした。

- 雛形 board-sync と handoff の契機を `pull_request` に変更し、公開リポでの `startup_failure` を解消した。 ([#1176](https://github.com/pecotcraft/pecot/pull/1176), [#1165](https://github.com/pecotcraft/pecot/issues/1165))
  雛形の版は board-sync が 3、handoff が 6 になる。

- 依存パッケージを 3 件更新。 ([#1198](https://github.com/pecotcraft/pecot/pull/1198))
  `github/codeql-action/init` を 4.39.5 から 4.39.6 に更新。
  `github/codeql-action/analyze` を 4.39.5 から 4.39.6 に更新、ほか 1 件。

- 本文の検証と `Closes #N` の探索が、インラインコードを GitHub と同じ形（CommonMark と GFM）で見つけるようにした。 ([#1003](https://github.com/pecotcraft/pecot/pull/1003), [#981](https://github.com/pecotcraft/pecot/issues/981))
  改行をまたぐコードスパンの中身を検証にかけず、コードスパンの中の改行を段落の改行に数えない。
  インラインコードで始まる行の前の改行は、段落の改行として止める。

### ⚠️  Breaking Changes

- **ラベル起動の自動処理を消した**。w-auto・auto の 3 つの action・`name: "auto"` が無くなる。 ([#993](https://github.com/pecotcraft/pecot/pull/993), [#990](https://github.com/pecotcraft/pecot/issues/990))
  入れているリポは、`.github/workflows/pecot-auto.yml`・起動ラベル・`PECOT_AUTO_` で始まる変数を消す。
  消すまでは、起動ラベルを付けると `pecot-auto.yml` が失敗する。

- w-release の取り残しを消した。 ([#1012](https://github.com/pecotcraft/pecot/pull/1012), [#997](https://github.com/pecotcraft/pecot/issues/997))
  `project_link` の `changelog_file`・`package`・`clear_packages`・`release_type` が無くなる。
  `pr_check` の `pr/release`・`title-scope` と、release-check の入力 `version`・`package` も無くなる。

- 独自の worktree の機能（スキル・MCP ツール・設定・フック・wtN の扱い）を廃止した。 ([#994](https://github.com/pecotcraft/pecot/pull/994), [#991](https://github.com/pecotcraft/pecot/issues/991))
  スキル w-repo-add・w-release と、`release_check`・github-ops の `release-create` も廃止した。
  リポの登録は w-onboarding が行う。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 1.3.1 (2026-11-30)

### 🩹 Fixes

- ブランチ名を読み取る処理のコメントと w-help の参照を、今のブランチ名の組み方とカードの動かし方に合わせた。 ([#975](https://github.com/pecotcraft/pecot/pull/975), [#952](https://github.com/pecotcraft/pecot/issues/952))
- 本文の検証と `Closes #N` の探索が、コードブロックを GitHub と同じ形（CommonMark と GFM）で見つけるようにした。 ([#979](https://github.com/pecotcraft/pecot/pull/979), [#956](https://github.com/pecotcraft/pecot/issues/956))
  4 個以上の空白かタブで字下げした ```` ``` ```` の行を、フェンスとして読まない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 1.3.0 (2026-11-30)

### 🚀 Features

- `workflow_doctor` の `auto` が、起動ラベル・Status の Needs Attention・ボードの既定の自動化・CI の名前を確かめるようにした。 ([#961](https://github.com/pecotcraft/pecot/pull/961), [#716](https://github.com/pecotcraft/pecot/issues/716))
  w-onboarding に、自動処理を入れる Step を足した。


### 🩹 Fixes

- 自動処理の結果のファイルの本文がテンプレートに合わないときも、`auto-finish` が本文をコードブロックに入れて結果のコメントを書くようにした。 ([#954](https://github.com/pecotcraft/pecot/pull/954), [#948](https://github.com/pecotcraft/pecot/issues/948))
  スキル w-auto に、結果のファイルの本文の書き方を書いた。

- pecot-workflow のすべての MCP ツールが入力 `directory` を受け、渡した Git リポジトリのルートで動くようになった。 ([#966](https://github.com/pecotcraft/pecot/pull/966), [#959](https://github.com/pecotcraft/pecot/issues/959))
  Git の外のセッションで `directory` を省くと、直下の Git リポジトリを候補に挙げて失敗を返す。instructions にも候補を並べる。

- 自動レビューと引き継ぎの雛形が `PECOT_AGENT_APP_*` を読まなくなり、自動処理の鍵を置いても投稿者が替わらない。 ([#953](https://github.com/pecotcraft/pecot/pull/953), [#941](https://github.com/pecotcraft/pecot/issues/941))
  Claude の GitHub App を入れられないリポでは、自動レビューが動かない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 1.2.0 (2026-11-29)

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

- auto-gate・auto-finish の action が、プロジェクトの設定を選べないときに止まらず、Issue に結果のコメントを書くようにした。 ([#935](https://github.com/pecotcraft/pecot/pull/935), [#850](https://github.com/pecotcraft/pecot/issues/850))
  コメントは `setup-missing` で、原因と直し方を書き、起動ラベルを外す。

- `pecot-github-ops.yml` の雛形に、`workflow-doctor` の run で出る `permission-actions-variables` の警告の理由を書いた。 ([#894](https://github.com/pecotcraft/pecot/pull/894), [#887](https://github.com/pecotcraft/pecot/issues/887))
  入力が `create-github-app-token` に宣言されていないだけで、権限は付く。雛形の版は 2 に上げた。

- nx の project 名・リリースのグループ名・定義書の名前を、タグと同じ **pecot-actions** にそろえた。action の動作は変わらない。 ([#899](https://github.com/pecotcraft/pecot/pull/899), [#892](https://github.com/pecotcraft/pecot/issues/892))
- `lint-dist` が、commit した `<処理>/dist` の中のファイルを比べるようにした。 ([#912](https://github.com/pecotcraft/pecot/pull/912), [#906](https://github.com/pecotcraft/pecot/issues/906))
  build は `<処理>/dist` を消してから作るので、source の無くなった古い dist も見つかる。action の動作は変わらない。

- CHANGELOG の版の節から作るリリースノートに、ファイル末尾の版のリンク定義が入らないようにした。 ([#924](https://github.com/pecotcraft/pecot/pull/924), [#916](https://github.com/pecotcraft/pecot/issues/916))
  本文が使うリンクと脚注の定義だけを残し、節の外にある定義は本文の末尾に加える。
  `release_check` の返すリリースノートと、release-check の action の出すリリースノートに当たる。

- `link-branch` がブランチを作れなかったとき、同じ名前のブランチの有無を読み、エラーの文で理由と直し方を示すようにした。 ([#925](https://github.com/pecotcraft/pecot/pull/925), [#917](https://github.com/pecotcraft/pecot/issues/917))
  同じ名前のブランチが Issue につながっていれば、`gh issue develop` と同じく作らずに返す。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 1.1.0 (2026-11-27)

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
- `pecot-review.yml` の雛形のコメントに残っていた CLI のコマンドを、`workflow_install` の案内に直した。 ([#888](https://github.com/pecotcraft/pecot/pull/888), [#866](https://github.com/pecotcraft/pecot/issues/866))
  あわせて、#794 で中身を変えた auto・board-sync の雛形も版を上げた。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 1.0.0 (2026-11-27)

### ⚠️  Breaking Changes

- Actions だけで動く処理を、ワークフローが `uses:` で呼ぶ pecot の action（`actions/`）に移した。 ([#845](https://github.com/pecotcraft/pecot/pull/845), [#792](https://github.com/pecotcraft/pecot/issues/792))
  MCP から `board_sync` など 6 つのツールを消し、雛形は npx の代わりに action を SHA で固定して呼ぶ。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

<!-- この行は初回リリース前に必要。nx release は先頭へ追記する -->
