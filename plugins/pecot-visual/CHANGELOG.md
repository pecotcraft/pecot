# 9.0.0 (2026-12-31)

### 🚀 Features

- フックと決定のカードが無いクライアントでも、v-slidev でスライドを最後まで作成できるようにする。 ([#1759](https://github.com/pecotcraft/pecot/pull/1759), [#1676](https://github.com/pecotcraft/pecot/issues/1676))
  `evidence_create` は、`out_path` の親ディレクトリが無ければ作成する。

- `drawio_create` は、テーマの書体を読み込めないと、書体の名前を警告で返す。v-drawio は、その名前を返信に記載する。 ([#1758](https://github.com/pecotcraft/pecot/pull/1758), [#1733](https://github.com/pecotcraft/pecot/issues/1733))
  `drawio_export` は、図にある外部の画像の URL を diagrams.net に送信しない。


### 🩹 Fixes

- 図・スライド・リリースの処理のシステムテストを、**Chromium・LibreOffice・git・npm・pnpm の実物を起動しないテスト**に変更する。プラグインの動作は変わらない。 ([#1774](https://github.com/pecotcraft/pecot/pull/1774), [#1407](https://github.com/pecotcraft/pecot/issues/1407))
- npm パッケージを作成する処理のテストを、**git と npm の実物を起動しないテスト**に変更する。プラグインの動作は変わらない。 ([#1743](https://github.com/pecotcraft/pecot/pull/1743), [#1409](https://github.com/pecotcraft/pecot/issues/1409))
- MCP サーバのツールの処理とテストを、ツールごとに 1 つのファイルに分割する。別々のツールを変更する PR は、コンフリクトしなくなる。 ([#1741](https://github.com/pecotcraft/pecot/pull/1741), [#1609](https://github.com/pecotcraft/pecot/issues/1609))
  ツールの名前・入力・出力と動作は変わらない。

- `drawio_create` で、Azure のアイコンを PNG に表示できないことがある不具合を修正し、PNG の解像度を 2 倍にした。 ([#1726](https://github.com/pecotcraft/pecot/pull/1726), [#1637](https://github.com/pecotcraft/pecot/issues/1637))
  図形の外に表示するラベルには、折り返しの警告を返さない。

- slide_convert が、Slidev のプロジェクトの直下の index.html と dist を削除しない。index.html に記載した設定も PPTX に反映する。 ([#1746](https://github.com/pecotcraft/pecot/pull/1746), [#1731](https://github.com/pecotcraft/pecot/issues/1731))
  ビルドの結果は、dist ではなく pptx/dist に書き出す。

- slide_dev の説明に、プレビューをほかの端末から開く URL と、ほかの端末からパスワード無しで実行できる操作を追加する。 ([#1762](https://github.com/pecotcraft/pecot/pull/1762), [#1732](https://github.com/pecotcraft/pecot/issues/1732))
  プレビューの動作は変わらない。

- 文章の検査に使用する textlint を 16 系に、preset-ai-writing を 1.7.3 に更新する。 ([#1778](https://github.com/pecotcraft/pecot/pull/1778), [#1736](https://github.com/pecotcraft/pecot/issues/1736))
  見出しのインラインコードは太字の違反にならない。
  `1石2鳥` と、箇条書きの項目の直後に空行なしで続く「です・ます」の文は、違反になる。

- `/v-drawio` のような短い名前でも、サブディレクトリでも、図とエビデンスのドラフトを git の管理から外す。 ([#1779](https://github.com/pecotcraft/pecot/pull/1779), [#1737](https://github.com/pecotcraft/pecot/issues/1737))
  Claude Code 2.1.358 で確認した。

- MCP サーバの内部で、公開するツールの一覧を 1 つの関数にまとめる。 ([#1767](https://github.com/pecotcraft/pecot/pull/1767), [#1742](https://github.com/pecotcraft/pecot/issues/1742))
  ツールの名前・入力・出力と動作は変わらない。

- slide_dev のプレビューで、スライドのファイルを変更できる接続を localhost だけにする。 ([#1788](https://github.com/pecotcraft/pecot/pull/1788), [#1756](https://github.com/pecotcraft/pecot/issues/1756))
  スマートフォンや別の PC では、表示とページ送りだけができる。
  テーマの指定が git+ と file: のどちらでもないプロジェクトは、localhost だけで開ける。

- slide_lint と file_lint が、Slidev と同じ条件でページの分割と src を検査する。 ([#1830](https://github.com/pecotcraft/pecot/pull/1830), [#1772](https://github.com/pecotcraft/pecot/issues/1772))
  引用符のある src や、コードブロックの中の --- を違反にせず、本文の ---- を違反にする。

- インラインコード・コードブロック・HTML のタグの属性の中の文字列を、文章の違反として報告しない。 ([#1831](https://github.com/pecotcraft/pecot/pull/1831), [#1783](https://github.com/pecotcraft/pecot/issues/1783))
  コードの文字数は、今までと同じく文の長さに数える。

- 外部のシステムの実物を使用するテストを、**main へのマージの後に実行**する。プラグインの動作は変わらない。 ([#1804](https://github.com/pecotcraft/pecot/pull/1804), [#1794](https://github.com/pecotcraft/pecot/issues/1794))
- `ws` を 8.23.1 から 8.23.4 に更新。 ([#1800](https://github.com/pecotcraft/pecot/pull/1800))
- ドキュメントサイトのツール・action・ワークフローのページに、何をするものかといつ使用するかの説明を表示する。 ([#1744](https://github.com/pecotcraft/pecot/pull/1744), [#1220](https://github.com/pecotcraft/pecot/issues/1220))
  配布物の動作は変わらない。

- ドキュメントサイトに、スキルのページを追加する。ページには、何をするスキルかといつ使用するかの説明、要件、eval の結果へのリンクを表示する。 ([#1765](https://github.com/pecotcraft/pecot/pull/1765), [#1221](https://github.com/pecotcraft/pecot/issues/1221))
  配布物の動作は変わらない。

### ⚠️  Breaking Changes

- README・CHANGELOG・`hooks-config.json` を `.pecotv` に作成しない。更新と追跡の案内も表示しない。 ([#1779](https://github.com/pecotcraft/pecot/pull/1779), [#1737](https://github.com/pecotcraft/pecot/issues/1737))
  以前のバージョンが作成したファイルは残るので、不要なら削除する。

- v-drawio は、エージェント自身が図ごとに案を 1 つ作成する。 ([#1726](https://github.com/pecotcraft/pecot/pull/1726), [#1637](https://github.com/pecotcraft/pecot/issues/1637))
  サブエージェント v-diagram-creator と、スライドの図の 4 つの案を廃止した。
  AWS と Azure の現在の図形は、新しいツール `drawio_search` で検索する。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 8.2.0 (2026-12-28)

### 🚀 Features

- MCP サーバだけを追加したクライアントでも、同梱のスキルを、MCP の Resources・Skills Extension と、 ([#1718](https://github.com/pecotcraft/pecot/pull/1718), [#1636](https://github.com/pecotcraft/pecot/issues/1636))
  新しいツール `skill_read` で読めるようにする。
  v-evidence は、プロジェクトのディレクトリが無いとき、利用を許可されたフォルダーに xlsx を作成する。


### 🩹 Fixes

- 開発用の設定が読む、テストの規則とレポーターのパスを変更する。配布物の動作は変わらない。 ([#1714](https://github.com/pecotcraft/pecot/pull/1714), [#1688](https://github.com/pecotcraft/pecot/issues/1688))
- npm のパッケージの README で、仕様を掲載するサイトの呼び方を「ドキュメントサイト」に変更する。動作は変わらない。 ([#1721](https://github.com/pecotcraft/pecot/pull/1721), [#1688](https://github.com/pecotcraft/pecot/issues/1688))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 8.1.0 (2026-12-27)

### 🚀 Features

- v-evidence と `evidence_create` が、項目に指定したログのファイルの全行を、xlsx の別シートに記載する。 ([#1707](https://github.com/pecotcraft/pecot/pull/1707), [#1689](https://github.com/pecotcraft/pecot/issues/1689))
  CSV と TSV は表に、ほかのログは行番号と行の内容にし、値はすべて文字列のまま記載する。


### 🩹 Fixes

- `slide_convert` が Slidev の発表者ノートを PPTX に書き込まない不具合を修正する。 ([#1693](https://github.com/pecotcraft/pecot/pull/1693), [#1687](https://github.com/pecotcraft/pecot/issues/1687))
  スライドごとの発表者ノートを、PPTX のノートに設定する。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 8.0.0 (2026-12-26)

### 🚀 Features

- 文章の検査で、textlint-disable のコメントの範囲の違反を報告しないようにする。 ([#1599](https://github.com/pecotcraft/pecot/pull/1599), [#1367](https://github.com/pecotcraft/pecot/issues/1367))
  コメントは、Markdown とコードのコメントに HTML コメントの形で記載する。
  規則の名前を記載すると、その規則だけを無効にする。


### 🩹 Fixes

- MCP サーバの npm パッケージに依存のパッケージを同梱し、公開した時点のバージョンの依存をインストールする。 ([#1675](https://github.com/pecotcraft/pecot/pull/1675), [#1629](https://github.com/pecotcraft/pecot/issues/1629))
  pecot-tools と pecot-workflow のリリースも、依存に high 以上の脆弱性があると中止する。

- MCP サーバは、24.24.0 以降の 24 系か、26.15.1 以降の Node.js でだけ起動する。 ([#1664](https://github.com/pecotcraft/pecot/pull/1664), [#1647](https://github.com/pecotcraft/pecot/issues/1647))
  古いバージョンでは起動しないので、Node.js を更新する（nvm では `nvm install 24.24.0`）。

- `file_brief` が規約を取得できないときに、空のオブジェクトの代わりに、規約の取得に失敗した理由を通知する。 ([#1577](https://github.com/pecotcraft/pecot/pull/1577), [#1570](https://github.com/pecotcraft/pecot/issues/1570))
  対象は、テーマの未リンク、参照の YAML とページのフロントマターの構文の誤りなど。

- 配布物のテストが、MCP サーバのツール名を、インタフェース定義書と比べるように変更する。プラグインの動作は変わらない。 ([#1612](https://github.com/pecotcraft/pecot/pull/1612), [#1603](https://github.com/pecotcraft/pecot/issues/1603))
- 開発用の target `eval-records` が読む、eval の実行の記録のパスを変更する。配布物の動作は変わらない。 ([#1613](https://github.com/pecotcraft/pecot/pull/1613), [#1604](https://github.com/pecotcraft/pecot/issues/1604))
- MCP サーバのリリースの処理を確認するテストを、Rule とシナリオに置き換える。配布物の動作は変わらない。 ([#1619](https://github.com/pecotcraft/pecot/pull/1619), [#1362](https://github.com/pecotcraft/pecot/issues/1362))
- リリース前の監査が読む古い版の依存の定義を、Dependabot が読み取らない名前のファイルに変更する。プラグインの動作は変わらない。 ([#1510](https://github.com/pecotcraft/pecot/pull/1510), [#1507](https://github.com/pecotcraft/pecot/issues/1507))
- `drawio_create` の振る舞いの項目を定義書から削除し、同じ振る舞いをシナリオのテストで確認する。定義書のエラーの説明を、今の動作に合わせて修正する。プラグインの動作は変わらない。 ([#1527](https://github.com/pecotcraft/pecot/pull/1527), [#1301](https://github.com/pecotcraft/pecot/issues/1301))
- `evidence_create` の振る舞いの項目を定義書から削除し、同じ振る舞いをシナリオのテストで確認する。プラグインの動作は変わらない。 ([#1519](https://github.com/pecotcraft/pecot/pull/1519), [#1303](https://github.com/pecotcraft/pecot/issues/1303))
- レイアウトの規約の一部がエージェントに通知されない問題を修正する。 ([#1528](https://github.com/pecotcraft/pecot/pull/1528), [#1304](https://github.com/pecotcraft/pecot/issues/1304))
  字下げの無い箇条書きと、行頭からのコメントの後の項目も通知する。
  起動中に参照の YAML に追加した規約も、サーバを再起動せずに通知する。

- `file_lint` は、重大度が `warn` の規則だけに違反したページでも、違反をエージェントに知らせる。 ([#1529](https://github.com/pecotcraft/pecot/pull/1529), [#1305](https://github.com/pecotcraft/pecot/issues/1305))
- `file_validate` が、構文の誤りと、名前を変更した参照のディレクトリの違反を返すようにする。 ([#1537](https://github.com/pecotcraft/pecot/pull/1537), [#1306](https://github.com/pecotcraft/pecot/issues/1306))
  Slidev のプロジェクトの参照の YAML で、テーマにある `includes` の参照先を違反としないようにする。

- `slide_create` に `force` を指定したときに、`project_dir` の中のテーマを削除するバグを修正する。 ([#1554](https://github.com/pecotcraft/pecot/pull/1554), [#1309](https://github.com/pecotcraft/pecot/issues/1309))
  `slide_create` のエラーに、対処の方法を記載する。

- `slide_dev` は、テーマの指定を変更した後もプレビューの URL を変更しない。 ([#1540](https://github.com/pecotcraft/pecot/pull/1540), [#1310](https://github.com/pecotcraft/pecot/issues/1310))
  使用中のポートを指定されても、起動中のプレビューを停止しない。
  起動に失敗したときのエラーに、対処の方法を記載する。

- `slide_lint` と `file_lint` は、frontmatter の YAML の誤りを違反として報告する。 ([#1558](https://github.com/pecotcraft/pecot/pull/1558), [#1311](https://github.com/pecotcraft/pecot/issues/1311))
  `slides.md` の YAML の誤りで `theme` を読み取れないときは、`slides.md` の修正を案内する。
  `slide_lint` のすべてのエラーに、対処の方法を記載する。

- slide_page が、仕様の includes を 1 行の配列で書くと共通の仕様を返さない問題と、 ([#1593](https://github.com/pecotcraft/pecot/pull/1593), [#1312](https://github.com/pecotcraft/pecot/issues/1312))
  見本を `|-` で書くか pages/ が無いと失敗する問題を修正した。
  dir の誤りと書き込みの失敗に、対処の方法を返す。

- レイアウトの仕様に YAML の誤りがあると、誤りのあるファイルと対処の方法をエラーで返す。 ([#1596](https://github.com/pecotcraft/pecot/pull/1596), [#1314](https://github.com/pecotcraft/pecot/issues/1314))
  `slide_theme` は、存在しない `dir` を `dir-not-found` のエラーにする。結果の `lint` は削除する。

### ⚠️  Breaking Changes

- `slide_sync` から、引数 `theme`・`node_modules_only` と、テーマを参照する形への移行を削除する。 ([#1594](https://github.com/pecotcraft/pecot/pull/1594), [#1313](https://github.com/pecotcraft/pecot/issues/1313))
  テーマを参照していないプロジェクトは、`package.json` の依存と `slides.md` の `theme` にテーマを書く。
  同じ名前のレイアウトは、プロジェクトのものが優先される。

- slide_convert の引数 theme・spacing_json_path・href_json_path を削除する。指定しても無視する。 ([#1539](https://github.com/pecotcraft/pecot/pull/1539), [#1308](https://github.com/pecotcraft/pecot/issues/1308))
  テーマは Slidev のプロジェクトで指定する。public/ の画像かテーマのファイルを変更すると、全スライドを再変換する。

- ツール `runtime_setup` を削除する。スライドと図のツールは、必要なソフトウェアを初めて使うときに自動でインストールする。 ([#1541](https://github.com/pecotcraft/pecot/pull/1541), [#1538](https://github.com/pecotcraft/pecot/issues/1538))
  Google Chrome か Microsoft Edge があれば、描画に使用する。

- ツールの結果の値を変更する。drawio_create の theme.source の talk-dir は project にする。 ([#1582](https://github.com/pecotcraft/pecot/pull/1582), [#1542](https://github.com/pecotcraft/pecot/issues/1542))
  kind の not-talk-dir は not-slidev-project、talk-dir-not-found は project-not-found にする。
  既存の vite.config.ts は、次の slide_sync などでコメントを更新する。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 7.0.0 (2026-12-24)

### 🚀 Features

- v-evidence は、選択肢を表示せずに既定の値で xlsx を作成し、パスと件数を報告する。有効な画像が無いときだけ、画像の場所を 1 文で尋ねる。 ([#1437](https://github.com/pecotcraft/pecot/pull/1437), [#1435](https://github.com/pecotcraft/pecot/issues/1435))

### 🩹 Fixes

- 取り消したツールの呼び出しの処理を停止し、結果のファイルを作成しないように修正する。 ([#1496](https://github.com/pecotcraft/pecot/pull/1496), [#1315](https://github.com/pecotcraft/pecot/issues/1315))
  ほかの呼び出しの完了を待つ間に取り消した呼び出しは、実行しない。

- プラグインとライブラリの中の **スクリプトの場所** の変更に合わせて、build とリリースの設定を修正する。動作は変わらない。 ([#1449](https://github.com/pecotcraft/pecot/pull/1449), [#1430](https://github.com/pecotcraft/pecot/issues/1430))
- 使われていない **PPTX とページの比較のスクリプト**（`scripts/pptx-compare`・`scripts/page-compare`）を削除する。 ([#1449](https://github.com/pecotcraft/pecot/pull/1449), [#1430](https://github.com/pecotcraft/pecot/issues/1430))
- リポの中の **CI とリリースのスクリプトの場所** の変更に合わせて、build とリリースの設定を修正する。動作は変わらない。 ([#1446](https://github.com/pecotcraft/pecot/pull/1446), [#1430](https://github.com/pecotcraft/pecot/issues/1430))
- 開発用の設定で、**`.feature` と step 定義の置き場所** を、project の直下の `features/` に変更する。 ([#1473](https://github.com/pecotcraft/pecot/pull/1473), [#1453](https://github.com/pecotcraft/pecot/issues/1453))
  pecot-workflow の PR のテンプレートの例は、`.feature` のパスを `features/` に変更する。
  プラグインの動作は変わらない。

- `postcss-selector-parser` を 7.1.7 から 7.2.1 に更新。 ([#1457](https://github.com/pecotcraft/pecot/pull/1457))
- 開発用の設定で、**テストの target の名前** を `test-<分類>` の形にそろえる。 ([#1468](https://github.com/pecotcraft/pecot/pull/1468), [#1458](https://github.com/pecotcraft/pecot/issues/1458))
  分類は `mcp`・`skills`・`hooks`・`release`・`features`・`assets`・`docs`・`lib` の 8 つにする。
  プラグインの動作は変わらない。

- スキルの SKILL.md と references の形をそろえる。手順は変更しない。 ([#1490](https://github.com/pecotcraft/pecot/pull/1490), [#1480](https://github.com/pecotcraft/pecot/issues/1480))
  特定の場面でだけ使う手順を references に移し、100 行を超える references に目次を追加する。

### ⚠️  Breaking Changes

- `drawio_export` の `print_hash` と `sourceSha256`、SVG に埋め込むハッシュを削除する。 ([#1478](https://github.com/pecotcraft/pecot/pull/1478), [#1302](https://github.com/pecotcraft/pecot/issues/1302))
  `print_hash` を指定しても無視し、SVG と PDF を書き出す。
  `out_path` の拡張子が `.svg` 以外ならエラーにする。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 6.2.0 (2026-12-22)

### 🚀 Features

- v-evidence は、Claude が実行した SQL やコマンドも、その工程の画像の項目の `command` に記述し、「実行コマンド」シートに載せる。 ([#1414](https://github.com/pecotcraft/pecot/pull/1414), [#1413](https://github.com/pecotcraft/pecot/issues/1413))
- v-evidence の注釈の矢印は、`anchor` を含む `highlight` があれば、その右端の縦の中央を指す。 ([#1417](https://github.com/pecotcraft/pecot/pull/1417), [#1416](https://github.com/pecotcraft/pecot/issues/1416))
- v-drawio は、図を表示用 HTML と PNG に加えて PDF のファイルにも書き出す。 ([#1399](https://github.com/pecotcraft/pecot/pull/1399), [#1346](https://github.com/pecotcraft/pecot/issues/1346))
  スライドに添える図では、崩れのある案も選択肢から外さず、4 つの案のどれを使うかを利用者に選択させる。


### 🩹 Fixes

- リリース監査の例外の一覧（`audit-exceptions.json`）の説明から、このリポのリリースの手順への参照を削除する。 ([#1397](https://github.com/pecotcraft/pecot/pull/1397), [#1396](https://github.com/pecotcraft/pecot/issues/1396))
- 計画のシナリオのテストを、テストレベルの役割で選ぶ。外部のシステムとのやり取りを足す・変える Rule には、システムテストとシステム統合テストの両方を選ぶ。 ([#1404](https://github.com/pecotcraft/pecot/pull/1404), [#1400](https://github.com/pecotcraft/pecot/issues/1400))
  `test-features` は、システム統合テストの Scenario を実行しない。

- PR の CI で、システムテストとシステム統合テストの Scenario を実行する。 ([#1415](https://github.com/pecotcraft/pecot/pull/1415), [#1402](https://github.com/pecotcraft/pecot/issues/1402))
  pecot-tools は、ECR・RDS・EC2 の存在しない資源のエラーを、対象が無いことを示すエラーとして返す。
  pecot-handoff.yml は、変数 PECOT_HANDOFF_ALLOWED_BOTS に名前を並べた bot の PR も引き継ぐ。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 6.1.2 (2026-12-21)

### 🩹 Fixes

- スキルの手順書で、決定のカードの選択肢の説明を指す「動きの欄」という言い方を「選択肢の説明」に修正する。 ([#1376](https://github.com/pecotcraft/pecot/pull/1376), [#1358](https://github.com/pecotcraft/pecot/issues/1358))
- slidev のテーマの ESLint の設定が表示するテストの題の文言の参照先を、`.claude/rules/test-titles.md` に変更する。 ([#1384](https://github.com/pecotcraft/pecot/pull/1384), [#1383](https://github.com/pecotcraft/pecot/issues/1383))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 6.1.1 (2026-12-18)

### 🩹 Fixes

- v-evidence は、依頼に xlsx のタイトルが無いとき、決定のカードで尋ねずに、依頼の文と画像の内容からタイトルを決める。 ([#1379](https://github.com/pecotcraft/pecot/pull/1379), [#1347](https://github.com/pecotcraft/pecot/issues/1347))
- エージェントが読む文書とテストの題・コメントの用語を、**ISTQB の語**（コンポーネントテスト・リグレッション・カバレッジなど）にそろえる。 ([#1375](https://github.com/pecotcraft/pecot/pull/1375), [#1374](https://github.com/pecotcraft/pecot/issues/1374))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 6.1.0 (2026-12-16)

### 🚀 Features

- v-evidence の仕様 JSON の項目に `command` を追加した。記述した SQL やコマンドは、xlsx の別シート「実行コマンド」に ([#1250](https://github.com/pecotcraft/pecot/pull/1250), [#1247](https://github.com/pecotcraft/pecot/issues/1247))
  1 行 1 セルで載り、項目の見出しとリンクで行き来できる。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 6.0.0 (2026-12-16)

### 🚀 Features

- v-evidence は、各項目の見出しに確認する内容を一行で記述し、確認結果を画像と赤枠と注釈で説明する。 ([#1240](https://github.com/pecotcraft/pecot/pull/1240), [#1236](https://github.com/pecotcraft/pecot/issues/1236))
  キャプションと注記の指示が無いときも、画像を読んで見出しと赤枠と注釈を作成する。

### ⚠️  Breaking Changes

- `evidence_create` は、吹き出しの注記を画像の上に重ねず、画像の右の余白へ配置する。注記から指し先へは矢印を描画する。 ([#1231](https://github.com/pecotcraft/pecot/pull/1231), [#1224](https://github.com/pecotcraft/pecot/issues/1224))
  吹き出しの注記の `box` を廃止した。`box` を記述した仕様は、未知のキーとして検証エラーになる。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 5.0.0 (2026-12-14)

### 🩹 Fixes

- リリース監査の例外の一覧の説明が、リリースの手順の新しい置き場所を指すようにした。 ([#994](https://github.com/pecotcraft/pecot/pull/994), [#991](https://github.com/pecotcraft/pecot/issues/991))
- README と npm のパッケージの README を、公開サイトの各プラグインのページへの案内だけにした。 ([#996](https://github.com/pecotcraft/pecot/pull/996), [#992](https://github.com/pecotcraft/pecot/issues/992))
  ツールの仕様は、公開サイトの定義書にある。

- テーマの宣言（`pecot-theme.json`）の誤りの文言が、同梱の `THEME.md` の絶対パスを案内するようにした。 ([#1007](https://github.com/pecotcraft/pecot/pull/1007), [#998](https://github.com/pecotcraft/pecot/issues/998))
  npm の配布物にも `assets/slidev/THEME.md` を入れた。
  コードのコメントとテストの説明が、消えた設計文書を指さないようにした。

- v-evidence・v-slidev・v-drawio が利用者に聞く手を、地の文とプランモードから、決定のカードだけにした。 ([#1014](https://github.com/pecotcraft/pecot/pull/1014), [#1011](https://github.com/pecotcraft/pecot/issues/1011))
  v-diagram-creator は利用者に聞かず、問いを main に返す。

- `cross-spawn` を 7.0.6 から 7.1.2 に更新。 ([#1025](https://github.com/pecotcraft/pecot/pull/1025))
- v-drawio・v-evidence・v-slidev を、太字の流れの 1 行と `## 手順` の下の `### Step N` の形にそろえた。 ([#1055](https://github.com/pecotcraft/pecot/pull/1055), [#1035](https://github.com/pecotcraft/pecot/issues/1035))
  v-drawio の XML の構造と v-slidev の talk-dir の同期は references に移した。

- `ws` を 8.22.0 から 8.23.1 に更新。 ([#1048](https://github.com/pecotcraft/pecot/pull/1048))
- v-drawio・v-evidence・v-slidev で、読み手が異なる操作を推測しうる多義の動詞を置き換え、省いた項を追記した。 ([#1065](https://github.com/pecotcraft/pecot/pull/1065), [#1054](https://github.com/pecotcraft/pecot/issues/1054))
  references から別の references へのリンクを、SKILL.md の手順からの直接のリンクにした。

- 文章の規則の確認から `textlint-rule-preset-ai-words-ja` を外した。規則 `no-ai-words` が違反を報告しなくなった。 ([#1072](https://github.com/pecotcraft/pecot/pull/1072), [#1067](https://github.com/pecotcraft/pecot/issues/1067))
- `dompurify` を 3.4.17 から 3.5.1 に更新。 ([#1076](https://github.com/pecotcraft/pecot/pull/1076), [#1075](https://github.com/pecotcraft/pecot/issues/1075))
- slidev の `eslint.config.js` で、テストの本体を Given・When・Then の step に分ける規則 `test-scenario/steps` を有効にした。 ([#1120](https://github.com/pecotcraft/pecot/pull/1120), [#1091](https://github.com/pecotcraft/pecot/issues/1091))
- 開発用の nx のターゲット `test-cuj` を追加した。CUJ のテストを Cucumber.js で実行し、実行の記録を残す。 ([#1117](https://github.com/pecotcraft/pecot/pull/1117), [#1096](https://github.com/pecotcraft/pecot/issues/1096))
  配布物の動作は変わらない。

- 開発用のシナリオのステップ定義を knip の入口に加えた。配布物の動作は変わらない。 ([#1151](https://github.com/pecotcraft/pecot/pull/1151), [#1097](https://github.com/pecotcraft/pecot/issues/1097))
- 開発用のシナリオの実行の記録を、テストレポートに載せるテストスイートを加えた。配布物の動作は変わらない。 ([#1205](https://github.com/pecotcraft/pecot/pull/1205), [#1099](https://github.com/pecotcraft/pecot/issues/1099))
- 文の規則の確認が `.feature` のファイルを読むようにした。 ([#1182](https://github.com/pecotcraft/pecot/pull/1182), [#1127](https://github.com/pecotcraft/pecot/issues/1127))
  名前・説明・step の文・コメントに規則をかけ、doc string と表のセルは対象外にした。

- 配布の処理の共通関数のテストが、`bash -c` を使わずに関数を実行するようにした。配布物の動作は変わらない。 ([#1177](https://github.com/pecotcraft/pecot/pull/1177), [#1130](https://github.com/pecotcraft/pecot/issues/1130))
- v-evidence・v-slidev・v-drawio が決定のカードを提示したターンの返信を、提示の報告とカードに無い情報だけにした。利用者は、タイトルやテーマをカードの選択肢から答える。 ([#1194](https://github.com/pecotcraft/pecot/pull/1194), [#1136](https://github.com/pecotcraft/pecot/issues/1136))
- シナリオの実行の target の名前を、`test-cuj` から **`test-features-system`** に改めた。 ([#1146](https://github.com/pecotcraft/pecot/pull/1146), [#1139](https://github.com/pecotcraft/pecot/issues/1139))
- 開発用の `test-features-eval` は、変わったスキルの `@eval` を 1 度だけ実行し、計画と PR の雛形から eval の記述を外した。 ([#1212](https://github.com/pecotcraft/pecot/pull/1212), [#1209](https://github.com/pecotcraft/pecot/issues/1209))
  c-start は Ready でなくなった Issue にスレッドを立てず、v-evidence はカードのターンの返信に xlsx の情報を記載する。

- `js-yaml` を 4.3.2 から 5.5.0 に更新。 ([#230](https://github.com/pecotcraft/pecot/pull/230))
- `mime-types` を 2.1.35 から 3.0.2 に更新。 ([#232](https://github.com/pecotcraft/pecot/pull/232))
- `uuid` を 13.0.2 から 14.0.3 に更新。 ([#233](https://github.com/pecotcraft/pecot/pull/233))

### ⚠️  Breaking Changes

- 対応するクライアントを Claude Code だけにした。 ([#1141](https://github.com/pecotcraft/pecot/pull/1141), [#1135](https://github.com/pecotcraft/pecot/issues/1135))
  GitHub Copilot CLI 向けの manifest・hooks・エージェントの定義と、マーケットプレイスの登録を削除した。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 4.0.3 (2026-11-29)

### 🩹 Fixes

- 書き込む MCP ツールが、定義書どおりに `destructiveHint` と `idempotentHint` を明示するようにした。 ([#920](https://github.com/pecotcraft/pecot/pull/920), [#806](https://github.com/pecotcraft/pecot/issues/806))
  読むだけのツールは `readOnlyHint: true` だけを返す。ツールの動きは変わらない。

- pecot-visual の CLI のテストに名前の付いた **Allure の step** を書き、 ([#936](https://github.com/pecotcraft/pecot/pull/936), [#837](https://github.com/pecotcraft/pecot/issues/837))
  step の無いテストを `test-cli` で止めるようにした。プラグインの動作は変わらない。

- Slidev のスキルの補助スクリプトのテストに名前の付いた **Allure の step** を書き、 ([#932](https://github.com/pecotcraft/pecot/pull/932), [#839](https://github.com/pecotcraft/pecot/issues/839))
  step の無いテストを `test-slidev` で止めるようにした。プラグインの動作は変わらない。

- 開発用の、自分自身と比べていた `node-runtime.ts` の一致のテストを外した。 ([#903](https://github.com/pecotcraft/pecot/pull/903), [#843](https://github.com/pecotcraft/pecot/issues/843))
  コメントを縮め、一致を確かめる場所を書いた。プラグインの動作は変わらない。

- 開発用の hooks のテストを bats で書き、**Allure の結果** に説明を付けた。プラグインの動作は変わらない。 ([#896](https://github.com/pecotcraft/pecot/pull/896), [#873](https://github.com/pecotcraft/pecot/issues/873))
- スキルの文書と開発用スクリプトの確認（`test-skills`）を bats で書き、**Allure の結果** に説明を付けた。プラグインの動作は変わらない。 ([#895](https://github.com/pecotcraft/pecot/pull/895), [#874](https://github.com/pecotcraft/pecot/issues/874))
- 開発用の、MCP 単体配布のリリースのテストを bats で書き、**Allure の結果** に説明を付けた。プラグインの動作は変わらない。 ([#898](https://github.com/pecotcraft/pecot/pull/898), [#875](https://github.com/pecotcraft/pecot/issues/875))
- 開発用の、bash のテストを bats だけで動かすようにし、`bt_*` の確かめの仕組みを外した。プラグインの動作は変わらない。 ([#919](https://github.com/pecotcraft/pecot/pull/919), [#878](https://github.com/pecotcraft/pecot/issues/878))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 4.0.2 (2026-11-27)

### 🩹 Fixes

- 開発用のテストの **Allure の結果** に、重大度（severity）を付けた。プラグインとライブラリの動作は変わらない。 ([#869](https://github.com/pecotcraft/pecot/pull/869), [#812](https://github.com/pecotcraft/pecot/issues/812))
- 開発用のテストの **Allure の結果** に、テストの層（unit・integration・e2e）を付けた。プラグインとライブラリの動作は変わらない。 ([#870](https://github.com/pecotcraft/pecot/pull/870), [#813](https://github.com/pecotcraft/pecot/issues/813))
- 開発用の bash のテストの一部を bats で書き、**Allure の結果** に説明を付けた。プラグインの動作は変わらない。 ([#881](https://github.com/pecotcraft/pecot/pull/881), [#844](https://github.com/pecotcraft/pecot/issues/844))
- 依存パッケージを 3 件更新。 ([#856](https://github.com/pecotcraft/pecot/pull/856), [#854](https://github.com/pecotcraft/pecot/issues/854))
  `xpath` を 0.0.36 から 0.1.0 に更新。
  `@vueuse/core` を 15.0.0 から 15.1.0 に更新、ほか 1 件。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 4.0.1 (2026-11-27)

### 🩹 Fixes

- 開発用のテストの **Allure の結果** に、機能の階層（epic・feature・story）を付けた。プラグインとライブラリの動作は変わらない。 ([#848](https://github.com/pecotcraft/pecot/pull/848), [#811](https://github.com/pecotcraft/pecot/issues/811))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 4.0.0 (2026-11-27)

### 🩹 Fixes

- ツールの output が MCP の結果の共通の項目（`kind`・`detail`・`log`・`warnings`）と同じ名前を持つと、ツールの定義で止める。プラグインの動作は変わらない。 ([#775](https://github.com/pecotcraft/pecot/pull/775), [#747](https://github.com/pecotcraft/pecot/issues/747))
- `bin/_lib.sh` の逐語一致の確かめから、`bin/` の無くなった pecot-tools を外した。動作は変わらない。 ([#827](https://github.com/pecotcraft/pecot/pull/827), [#796](https://github.com/pecotcraft/pecot/issues/796))
- Slidev の lint のテストを vitest に移し、使わなくなった c8 を devDependencies から外した。 ([#828](https://github.com/pecotcraft/pecot/pull/828), [#809](https://github.com/pecotcraft/pecot/issues/809))
  runtime-lock.yaml から、使われなくなった @typescript-eslint の古い版を外した。動作は変わらない。

- 開発用の bash のテストが、確かめ 1 つずつ **Allure の結果** を残すようにした。プラグインの動作は変わらない。 ([#829](https://github.com/pecotcraft/pecot/pull/829), [#810](https://github.com/pecotcraft/pecot/issues/810))
- 開発用のテストが、テストレポートに **何を確認したかの説明** を残す。プラグインの動作は変わらない。 ([#842](https://github.com/pecotcraft/pecot/pull/842), [#815](https://github.com/pecotcraft/pecot/issues/815))
- 開発用のテストが、判定で使った **CLI・MCP・hook の出力** を Allure の添付として残す。プラグインの動作は変わらない。 ([#831](https://github.com/pecotcraft/pecot/pull/831), [#816](https://github.com/pecotcraft/pecot/issues/816))

### ⚠️  Breaking Changes

- `bin/` と CLI（`pecotv`）をなくし、MCP のサーバは npm の版を npx で起動する。 ([#841](https://github.com/pecotcraft/pecot/pull/841), [#795](https://github.com/pecotcraft/pecot/issues/795))
  編集の後の確認は MCP のツールを呼ぶフックに替え、GitHub Copilot CLI では動かなくなった。
  データ置き場に残る前の版の `runtime/` は消してかまわない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 3.1.0 (2026-11-26)

### 🚀 Features

- MCP のすべてのツールが、`tools/list` で表示名（`title`）を返します。 ([#674](https://github.com/pecotcraft/pecot/pull/674), [#643](https://github.com/pecotcraft/pecot/issues/643))

### 🩹 Fixes

- 開発版の MCP の配布は、依存の監査で high 以上が見つかっても警告を出して続ける。本番のリリースは今までどおり止まる。 ([#659](https://github.com/pecotcraft/pecot/pull/659), [#658](https://github.com/pecotcraft/pecot/issues/658))
- 開発用の vitest の設定が、nx のレーンから動いたときに **Allure の結果** も残すようにした。プラグインの動作は変わらない。 ([#719](https://github.com/pecotcraft/pecot/pull/719), [#693](https://github.com/pecotcraft/pecot/issues/693))
- 開発用のテストの `verifies` が、振る舞いの項目の ID を **Allure のリンクと tag** でも残すようにした。プラグインの動作は変わらない。 ([#727](https://github.com/pecotcraft/pecot/pull/727), [#695](https://github.com/pecotcraft/pecot/issues/695))
- 開発用のテストが、判定に使った画面と成果物を **Allure の添付** で残す。プラグインの動作は変わらない。 ([#734](https://github.com/pecotcraft/pecot/pull/734), [#696](https://github.com/pecotcraft/pecot/issues/696))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 3.0.2 (2026-11-18)

### 🩹 Fixes

- GitHub Copilot CLI で、エージェントが使えるツールを**定義のとおり絞る**ようにした。 ([#563](https://github.com/pecotcraft/pecot/pull/563), [#551](https://github.com/pecotcraft/pecot/issues/551))
  w-reviewer は編集のツールを使えず、`/agent` の警告も出ない。

- `.textlintignore`（textlint の標準の除外ファイル）で外したファイルを、`pecot-text-lint` が飛ばすようになった。 ([#566](https://github.com/pecotcraft/pecot/pull/566), [#555](https://github.com/pecotcraft/pecot/issues/555))
  pecot-visual の書くたびの text lint も、リポのルートの `.textlintignore` に従う。

- domain のモジュールのコメントが、**憲法の条を番号ではなく名前（層の分離）**で指すように直した。 ([#601](https://github.com/pecotcraft/pecot/pull/601), [#596](https://github.com/pecotcraft/pecot/issues/596))
- 表を回すテストの題の **`$キー` が読めない形**だと lint が止め、**同じファイルで題が重なる**とテストが止める。 ([#626](https://github.com/pecotcraft/pecot/pull/626), [#606](https://github.com/pecotcraft/pecot/issues/606))
- MCP ツールの出力の型を、ツールごとの**閉じた型**にした。 ([#654](https://github.com/pecotcraft/pecot/pull/654), [#644](https://github.com/pecotcraft/pecot/issues/644))
  pecot-tools は、宣言に無い AWS のキーを外して `warnings` で知らせる。
  `runtime_setup` は、失敗のときに `reason` を返さない。

- Slidev の実行に使う依存の picomatch（4.0.7 以下）に、修正版の無い advisory GHSA-fc5q-39xc-vjpf があります。 ([#666](https://github.com/pecotcraft/pecot/pull/666), [#664](https://github.com/pecotcraft/pecot/issues/664))
  glob のパターンを外から渡せるときの ReDoS で、pecot-visual ではパターンがデッキと設定のファイルからだけ来るため、リリース監査の例外にしました。
  修正版が出たら、依存を上げて例外を外します。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 3.0.1 (2026-11-17)

### 🩹 Fixes

- main の開発版を `@pecot/visual-mcp@next`・`@pecot/tools-mcp@next` で取れるようになりました。 ([#521](https://github.com/pecotcraft/pecot/pull/521), [#504](https://github.com/pecotcraft/pecot/issues/504))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 3.0.0 (2026-11-16)

### 🩹 Fixes

- `eslint` を 10.14.0 から 10.15.0 に更新。 ([#448](https://github.com/pecotcraft/pecot/pull/448), [#446](https://github.com/pecotcraft/pecot/issues/446))
- `XDG_DATA_HOME` が空か相対パスの環境で、**初回の起動が止まる**不具合を修正。 ([#455](https://github.com/pecotcraft/pecot/pull/455), [#452](https://github.com/pecotcraft/pecot/issues/452))

### ⚠️  Breaking Changes

- エージェント `v-slide-creator` を廃止した。v-slidev は、main が全ページを 1 枚ずつ順に作る。 ([#445](https://github.com/pecotcraft/pecot/pull/445), [#444](https://github.com/pecotcraft/pecot/issues/444))
  図は今までどおり `v-diagram-creator` が作る。

- MCP ツールの結果を、MCP の仕様の形にした。`ok`・`exitCode`・`data`・`artifacts`・`message` が無くなった。 ([#441](https://github.com/pecotcraft/pecot/pull/441), [#436](https://github.com/pecotcraft/pecot/issues/436))
  ツールごとの項目は `structuredContent` の最上位、成否は `isError`、失敗は `kind` と `detail` で読む。

- MCP ツールの結果から `stdout` と `stderr` が無くなった。警告は `warnings` に文の配列で入る。 ([#435](https://github.com/pecotcraft/pecot/pull/435), [#433](https://github.com/pecotcraft/pecot/issues/433))
  `drawio_create` と `drawio_export` の `warnings` も、件数ではなく文の配列になった。
  失敗のときの子プロセスの出力は `log` に入る。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 2.0.0 (2026-11-15)

### 🚀 Features

- MCP ツールの失敗の結果に、原因の名前を `kind` で足した。`data.reason` は今までどおり返す。 ([#429](https://github.com/pecotcraft/pecot/pull/429), [#422](https://github.com/pecotcraft/pecot/issues/422))

### 🩹 Fixes

- GitHub Copilot CLI の auto でも、図とスライドを作るエージェントが起きて結果を返す。 ([#425](https://github.com/pecotcraft/pecot/pull/425), [#416](https://github.com/pecotcraft/pecot/issues/416))
- `hono` を 4.13.13 から 4.13.18 に更新。 ([#420](https://github.com/pecotcraft/pecot/pull/420))

### ⚠️  Breaking Changes

- MCP ツール `setup` を `runtime_setup` に改名した。古い名前は使えない。 ([#431](https://github.com/pecotcraft/pecot/pull/431), [#428](https://github.com/pecotcraft/pecot/issues/428))
  許可の設定やスクリプトの `setup` は、`runtime_setup` に書き換える。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 1.3.1 (2026-11-13)

### 🩹 Fixes

- 公開面のテストのいちばん外の `describe` の題が定義書の `name` に無いと、lint が止める。 ([#331](https://github.com/pecotcraft/pecot/pull/331), [#279](https://github.com/pecotcraft/pecot/issues/279))
- v-evidence の注記が、Excel でも LibreOffice でも spec の座標の位置に重なる。 ([#327](https://github.com/pecotcraft/pecot/pull/327), [#324](https://github.com/pecotcraft/pecot/issues/324))
- MCP 単体配布の組み立て手順を 3 プラグインで共通にし、pecot-visual の依存解決にも取得のタイムアウトと再試行の上限を設ける。 ([#393](https://github.com/pecotcraft/pecot/pull/393), [#352](https://github.com/pecotcraft/pecot/issues/352))
- `vite` を 8.3.7 から 8.3.8 に更新。 ([#390](https://github.com/pecotcraft/pecot/pull/390))
- MCP の単体配布の登録例が、pnpm の `devEngines` を持つリポを cwd にしても起動する。 ([#398](https://github.com/pecotcraft/pecot/pull/398), [#391](https://github.com/pecotcraft/pecot/issues/391))
  登録例はパッケージを位置引数で渡し、`npm_config_package` をサーバの子の npx に残さない。

- 定義書の振る舞いの項目のすべてに、確かめるテストがつながる。テストの無い項目は CI が止める。 ([#321](https://github.com/pecotcraft/pecot/pull/321), [#259](https://github.com/pecotcraft/pecot/issues/259))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 1.3.0 (2026-11-11)

### 🚀 Features

- pecot-visual の MCP ツールの説明文・結果・エラー、slide_lint の規則の文言、CLI の行を英語にする。 ([#269](https://github.com/pecotcraft/pecot/pull/269), [#214](https://github.com/pecotcraft/pecot/issues/214))
  `slide sync` が書く talk-dir の設定のコメントも英語になり、PPTX の変換が 1 回やり直しになる。


### 🩹 Fixes

- pecot-tools の診断行の前置きを `error:` にそろえ、MCP ツールの文言と進捗通知を英語にした。 ([#276](https://github.com/pecotcraft/pecot/pull/276), [#215](https://github.com/pecotcraft/pecot/issues/215))
  3 プラグインの launcher（`bin/`・`setup.sh`）が出す文言も英語にした。

- lock の作り直しで推移依存が変わった。 ([#270](https://github.com/pecotcraft/pecot/pull/270), [#247](https://github.com/pecotcraft/pecot/issues/247))
  `@babel/parser` を 7.29.9 から 7.29.13 に更新し、重複した `@typescript-eslint/*` と `parse5` を 1 つの版にまとめた。

- 11 の MCP ツールのインタフェース定義書を `interface/` に置いた。ツールの入力・出力・注釈を変えて書き出し直さないと、CI が止める。 ([#295](https://github.com/pecotcraft/pecot/pull/295), [#252](https://github.com/pecotcraft/pecot/issues/252))
- テストが、確かめる振る舞いの項目の ID を JUnit に書き出す。定義書に無い ID を書いたテストは、CI が止める。 ([#314](https://github.com/pecotcraft/pecot/pull/314), [#256](https://github.com/pecotcraft/pecot/issues/256))
- `playwright` を 1.64.1 から 1.65.0 に更新。 ([#263](https://github.com/pecotcraft/pecot/pull/263))
- 古い Node.js で起動した CLI の案内の 2 行目以降が、ほかの診断行と同じ空白 2 つで始まるようにした。 ([#278](https://github.com/pecotcraft/pecot/pull/278), [#275](https://github.com/pecotcraft/pecot/issues/275))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 1.2.0 (2026-11-10)

### 🚀 Features

- stderr の診断行の前置きを `error:`・`warning:`・`note:` にそろえた。 ([#226](https://github.com/pecotcraft/pecot/pull/226), [#208](https://github.com/pecotcraft/pecot/issues/208))
  `slide convert` の進捗と build の出力は stderr に移し、進捗は `--log-level verbose` のときだけ出す。


### 🩹 Fixes

- ページを編集したときに hooks が返す文脈を、UTF-8 のバイト数の上限で切るようにした。 ([#244](https://github.com/pecotcraft/pecot/pull/244), [#225](https://github.com/pecotcraft/pecot/issues/225))
  切ったときは、残りの違反の件数を通知の末尾に書く。違反が多いページでも、文脈がファイルに逃がされず、GitHub Copilot CLI でも捨てられない。

- `vite` を 8.3.6 から 8.3.7 に更新。 ([#229](https://github.com/pecotcraft/pecot/pull/229))
- draw.io の XML から **コメントを除去する処理** が、除去の跡で新しくできるコメントも取り除くようになった。 ([#237](https://github.com/pecotcraft/pecot/pull/237), [#234](https://github.com/pecotcraft/pecot/issues/234))
- vite の catalog の範囲の確認を、@slidev/cli の宣言との一致ではなく、その範囲に入るかで見るようにした。入る vite の版と配布物の挙動は変わらない。 ([#240](https://github.com/pecotcraft/pecot/pull/240), [#236](https://github.com/pecotcraft/pecot/issues/236))
- 配布ツリーの build の順を直し、cli の前で text-rules を build するようにした。 ([#264](https://github.com/pecotcraft/pecot/pull/264), [#245](https://github.com/pecotcraft/pecot/issues/245))
  text-rules の dist が無い checkout でも、配布ツリーを build できる。

- slidev を **53.1.0**、`@vueuse/core` を **15.0.0**、shiki を **4.6.0** に上げた。 ([#169](https://github.com/pecotcraft/pecot/pull/169), [#168](https://github.com/pecotcraft/pecot/issues/168))
  外部のテーマは peer をこの版に合わせる。単体配布は初回に実行時依存を取り直す。

- nx が undici の修正版を宣言したので、`runtime-workspace.yaml` から **undici の override** を外した。 ([#169](https://github.com/pecotcraft/pecot/pull/169), [#168](https://github.com/pecotcraft/pecot/issues/168))
  lock の作り直しで、推移依存の patch 更新も入った。

- vite の版を、pnpm の catalog の 1 か所で決めるようにした。実行用の依存の lock は catalog の項目を持つ。入る vite の版は変わらない。 ([#196](https://github.com/pecotcraft/pecot/pull/196), [#170](https://github.com/pecotcraft/pecot/issues/170))
  単体配布の `setup` は、配布物の実行時依存の manifest に `catalog:` が残っていると、npm を起動せずに配布物の破損として止まる。

- 依存パッケージを 5 件更新。(#172) ([#224](https://github.com/pecotcraft/pecot/pull/224), [#220](https://github.com/pecotcraft/pecot/issues/220))
  `commander` を 15.0.0 から 15.1.0 に更新。
  `dom-to-pptx` を 2.1.1 から 2.1.2 に更新、ほか 3 件。

- references の YAML の違反の場所が、`[/props/foo]` の書式で出るようになった。文言は `must` になった。 ([#204](https://github.com/pecotcraft/pecot/pull/204), [#173](https://github.com/pecotcraft/pecot/issues/173))
  キー名の `/` と `~` は `~1` と `~0` で表す。

- jsdom を 31 に上げた（テスト用の devDependency）。 ([#203](https://github.com/pecotcraft/pecot/pull/203), [#198](https://github.com/pecotcraft/pecot/issues/198))
  lock の作り直しで、推移依存も変わった。

- hooks がエージェントへ返すメッセージを英語にした。行の頭は `error:`・`warning:`・`note:` のどれかになる。 ([#228](https://github.com/pecotcraft/pecot/pull/228), [#209](https://github.com/pecotcraft/pecot/issues/209))
  eslint・validator・textlint が出す文言と、参照の YAML の抜粋は変わらない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 1.1.0 (2026-11-09)

### 🚀 Features

- `.pecotv/.gitignore` を利用リポで追跡する許可の一覧にし、hook が動く前でも生成物を管理外にする。 ([#137](https://github.com/pecotcraft/pecot/pull/137), [#128](https://github.com/pecotcraft/pecot/issues/128))
  session-start の案内の設定キーは `gitignore-track-notice` に変わる。


### 🩹 Fixes

- Playwright の MCP サーバが、pnpm を宣言したリポジトリで起動しない問題を直した。 ([#140](https://github.com/pecotcraft/pecot/pull/140), [#139](https://github.com/pecotcraft/pecot/issues/139))
  GitHub Copilot CLI では、どのリポジトリでも起動しなかった。
  pecot-workflow にも、同じ Playwright の MCP サーバ `pecot-workflow-playwright` を登録した。

- PPTX 変換の dist 配信サーバの、配信先の外を読ませない判定を、CodeQL が認める書き方へ改めた。 ([#145](https://github.com/pecotcraft/pecot/pull/145), [#142](https://github.com/pecotcraft/pecot/issues/142))
  `//` のように配信先自身を指す要求は、index.html ではなく 404 を返す。変換結果は変わらない。

- リリースのブランドの語の確認を外した。 ([#144](https://github.com/pecotcraft/pecot/pull/144), [#66](https://github.com/pecotcraft/pecot/issues/66))
- Playwright の MCP サーバは、端末に入っている Google Chrome を使う。 ([#114](https://github.com/pecotcraft/pecot/pull/114), [#111](https://github.com/pecotcraft/pecot/issues/111))
  版の合う Chromium を別に取得しなくても、ブラウザ操作のツールが動く。

- リポジトリを root の 1 つの pnpm workspace にまとめ、lock を root の 1 つにした。libs/text-rules は workspace: で参照する。 ([#115](https://github.com/pecotcraft/pecot/pull/115), [#113](https://github.com/pecotcraft/pecot/issues/113))
- e2e テストの所要の上限に、環境変数 **`PECOTV_E2E_CEILING_SCALE`** の倍率を掛けられるようにする。配布物の動作は変わらない。 ([#130](https://github.com/pecotcraft/pecot/pull/130), [#129](https://github.com/pecotcraft/pecot/issues/129))
- hook のスクリプトの置き場を変えた参照を直した。 ([#107](https://github.com/pecotcraft/pecot/pull/107), [#64](https://github.com/pecotcraft/pecot/issues/64))
- 違うパッケージマネージャの install を、各 package.json の devEngines.packageManager で止めるようにした。 ([#81](https://github.com/pecotcraft/pecot/pull/81), [#52](https://github.com/pecotcraft/pecot/issues/52))
- PPTX 変換の dist 配信サーバが、ループバックだけで待ち受け、配信先ディレクトリの外のファイルを返さないようにした。 ([#57](https://github.com/pecotcraft/pecot/pull/57), [#54](https://github.com/pecotcraft/pecot/issues/54))
- Slidev の lint が draw.io の XML からコメントを除く処理を、正規表現からループに替えた。閉じないコメントが続く XML でも、処理の時間が長さに比例して増えるだけになる。 ([#73](https://github.com/pecotcraft/pecot/pull/73), [#58](https://github.com/pecotcraft/pecot/issues/58))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 1.0.0 (2026-11-04)

pecotcraft/pecot で公開した最初の版。
