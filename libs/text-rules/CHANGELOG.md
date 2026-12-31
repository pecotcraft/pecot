## 0.3.2 (2026-12-31)

### 🩹 Fixes

- commit と push の hook の要件を .githooks に移動し、text-rules のテストの設定から hook のファイルを削除する。配布物の動作は変わらない。 ([#1730](https://github.com/pecotcraft/pecot/pull/1730), [#1626](https://github.com/pecotcraft/pecot/issues/1626))
- 文章の検査に使用する textlint を 16 系に、preset-ai-writing を 1.7.3 に更新する。 ([#1778](https://github.com/pecotcraft/pecot/pull/1778), [#1736](https://github.com/pecotcraft/pecot/issues/1736))
  見出しのインラインコードは太字の違反にならない。
  `1石2鳥` と、箇条書きの項目の直後に空行なしで続く「です・ます」の文は、違反になる。

- インラインコード・コードブロック・HTML のタグの属性の中の文字列を、文章の違反として報告しない。 ([#1831](https://github.com/pecotcraft/pecot/pull/1831), [#1783](https://github.com/pecotcraft/pecot/issues/1783))
  コードの文字数は、今までと同じく文の長さに数える。

- 外部のシステムの実物を使用するテストを、**main へのマージの後に実行**する。プラグインの動作は変わらない。 ([#1804](https://github.com/pecotcraft/pecot/pull/1804), [#1794](https://github.com/pecotcraft/pecot/issues/1794))
- `js-yaml` を 5.5.0 から 5.6.2 に更新。 ([#1801](https://github.com/pecotcraft/pecot/pull/1801))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.3.1 (2026-12-28)

### 🩹 Fixes

- 開発用の設定が読む、テストの規則とレポーターのパスを変更する。配布物の動作は変わらない。 ([#1714](https://github.com/pecotcraft/pecot/pull/1714), [#1688](https://github.com/pecotcraft/pecot/issues/1688))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.3.0 (2026-12-26)

### 🚀 Features

- 文章の検査で、textlint-disable のコメントの範囲の違反を報告しないようにする。 ([#1599](https://github.com/pecotcraft/pecot/pull/1599), [#1367](https://github.com/pecotcraft/pecot/issues/1367))
  コメントは、Markdown とコードのコメントに HTML コメントの形で記載する。
  規則の名前を記載すると、その規則だけを無効にする。


### 🩹 Fixes

- `engines.node` と、ワークフローが導入する Node.js のバージョンを更新する。 ([#1664](https://github.com/pecotcraft/pecot/pull/1664), [#1647](https://github.com/pecotcraft/pecot/issues/1647))
  脆弱性を修正した 24.24.0 以降の 24 系か、26.15.1 以降にする。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.2.18 (2026-12-24)

### 🩹 Fixes

- プラグインとライブラリの中の **スクリプトの場所** の変更に合わせて、build とリリースの設定を修正する。動作は変わらない。 ([#1449](https://github.com/pecotcraft/pecot/pull/1449), [#1430](https://github.com/pecotcraft/pecot/issues/1430))
- リポの中の **CI とリリースのスクリプトの場所** の変更に合わせて、build とリリースの設定を修正する。動作は変わらない。 ([#1446](https://github.com/pecotcraft/pecot/pull/1446), [#1430](https://github.com/pecotcraft/pecot/issues/1430))
- 開発用の設定で、**`.feature` と step 定義の置き場所** を、project の直下の `features/` に変更する。 ([#1473](https://github.com/pecotcraft/pecot/pull/1473), [#1453](https://github.com/pecotcraft/pecot/issues/1453))
  pecot-workflow の PR のテンプレートの例は、`.feature` のパスを `features/` に変更する。
  プラグインの動作は変わらない。

- 開発用の設定で、**テストの target の名前** を `test-<分類>` の形にそろえる。 ([#1468](https://github.com/pecotcraft/pecot/pull/1468), [#1458](https://github.com/pecotcraft/pecot/issues/1458))
  分類は `mcp`・`skills`・`hooks`・`release`・`features`・`assets`・`docs`・`lib` の 8 つにする。
  プラグインの動作は変わらない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.2.17 (2026-12-22)

### 🩹 Fixes

- 計画のシナリオのテストを、テストレベルの役割で選ぶ。外部のシステムとのやり取りを足す・変える Rule には、システムテストとシステム統合テストの両方を選ぶ。 ([#1404](https://github.com/pecotcraft/pecot/pull/1404), [#1400](https://github.com/pecotcraft/pecot/issues/1400))
  `test-features` は、システム統合テストの Scenario を実行しない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.2.16 (2026-12-18)

### 🩹 Fixes

- エージェントが読む文書とテストの題・コメントの用語を、**ISTQB の語**（コンポーネントテスト・リグレッション・カバレッジなど）にそろえる。 ([#1375](https://github.com/pecotcraft/pecot/pull/1375), [#1374](https://github.com/pecotcraft/pecot/issues/1374))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.2.15 (2026-12-14)

### 🩹 Fixes

- `glob` を 13.0.6 から 13.0.7 に更新。 ([#1010](https://github.com/pecotcraft/pecot/pull/1010))
- 文章の規則の確認から `textlint-rule-preset-ai-words-ja` を外した。規則 `no-ai-words` が違反を報告しなくなった。 ([#1072](https://github.com/pecotcraft/pecot/pull/1072), [#1067](https://github.com/pecotcraft/pecot/issues/1067))
- テストを Given・When・Then の step に分け、テストスイートと lint で書式を確かめるようにした。配布物の動作は変わらない。 ([#1119](https://github.com/pecotcraft/pecot/pull/1119), [#1093](https://github.com/pecotcraft/pecot/issues/1093))
- 文の規則の確認が `.feature` のファイルを読むようにした。 ([#1182](https://github.com/pecotcraft/pecot/pull/1182), [#1127](https://github.com/pecotcraft/pecot/issues/1127))
  名前・説明・step の文・コメントに規則をかけ、doc string と表のセルは対象外にした。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.2.14 (2026-11-29)

### 🩹 Fixes

- workflow-core のテストに名前の付いた **Allure の step** を書き、 ([#910](https://github.com/pecotcraft/pecot/pull/910), [#834](https://github.com/pecotcraft/pecot/issues/834))
  step の無いテストを `test-unit` で止めるようにした。プラグインの動作は変わらない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.2.13 (2026-11-27)

### 🩹 Fixes

- pecot-workflow の `bin/` だけが使っていた `runtime-lock.yaml`・`runtime-workspace.yaml` を消した。 ([#862](https://github.com/pecotcraft/pecot/pull/862), [#794](https://github.com/pecotcraft/pecot/issues/794))
- 開発用のテストの **Allure の結果** に、重大度（severity）を付けた。プラグインとライブラリの動作は変わらない。 ([#869](https://github.com/pecotcraft/pecot/pull/869), [#812](https://github.com/pecotcraft/pecot/issues/812))
- 開発用のテストの **Allure の結果** に、テストの層（unit・integration・e2e）を付けた。プラグインとライブラリの動作は変わらない。 ([#870](https://github.com/pecotcraft/pecot/pull/870), [#813](https://github.com/pecotcraft/pecot/issues/813))
- 文章の規則の確認が、bats のテストのファイル（`*.bats`）の文字列とコメントも読むようにした。 ([#881](https://github.com/pecotcraft/pecot/pull/881), [#844](https://github.com/pecotcraft/pecot/issues/844))
- 依存パッケージを 2 件更新。 ([#856](https://github.com/pecotcraft/pecot/pull/856), [#854](https://github.com/pecotcraft/pecot/issues/854))
  `@textlint-ja/textlint-rule-preset-ai-writing` を 1.7.0 から 1.7.2 に更新。
  `textlint-rule-preset-ja-technical-writing` を 12.0.2 から 12.1.0 に更新。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.2.12 (2026-11-27)

### 🩹 Fixes

- 開発用のテストの **Allure の結果** に、機能の階層（epic・feature・story）を付けた。プラグインとライブラリの動作は変わらない。 ([#848](https://github.com/pecotcraft/pecot/pull/848), [#811](https://github.com/pecotcraft/pecot/issues/811))
- 配布する依存の解決を、root の lock の今の版（typescript-eslint 8.72.2 など）にそろえた。 ([#845](https://github.com/pecotcraft/pecot/pull/845), [#792](https://github.com/pecotcraft/pecot/issues/792))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.2.11 (2026-11-27)

### 🩹 Fixes

- runtime-lock.yaml から、使われなくなった @typescript-eslint の古い版を外した。動作は変わらない。 ([#828](https://github.com/pecotcraft/pecot/pull/828), [#809](https://github.com/pecotcraft/pecot/issues/809))
- テストに **名前の付いた Allure の step** を書き、step の無いテストがあるとテストのレーンが止まるようにした。ライブラリの動作は変わらない。 ([#833](https://github.com/pecotcraft/pecot/pull/833), [#814](https://github.com/pecotcraft/pecot/issues/814))
- 開発用のテストが、テストレポートに **何を確認したかの説明** を残す。プラグインの動作は変わらない。 ([#842](https://github.com/pecotcraft/pecot/pull/842), [#815](https://github.com/pecotcraft/pecot/issues/815))
- 開発用のテストが、判定で使った **CLI・MCP・hook の出力** を Allure の添付として残す。プラグインの動作は変わらない。 ([#831](https://github.com/pecotcraft/pecot/pull/831), [#816](https://github.com/pecotcraft/pecot/issues/816))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.2.10 (2026-11-26)

### 🩹 Fixes

- 開発用の vitest の設定が、nx のレーンから動いたときに **Allure の結果** も残すようにした。プラグインの動作は変わらない。 ([#719](https://github.com/pecotcraft/pecot/pull/719), [#693](https://github.com/pecotcraft/pecot/issues/693))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.2.9 (2026-11-18)

### 🩹 Fixes

- `.textlintignore`（textlint の標準の除外ファイル）で外したファイルを、`pecot-text-lint` が飛ばすようになった。 ([#566](https://github.com/pecotcraft/pecot/pull/566), [#555](https://github.com/pecotcraft/pecot/issues/555))
  pecot-visual の書くたびの text lint も、リポのルートの `.textlintignore` に従う。

- 表を回すテストの題の **`$キー` が読めない形**だと lint が止め、**同じファイルで題が重なる**とテストが止める。 ([#626](https://github.com/pecotcraft/pecot/pull/626), [#606](https://github.com/pecotcraft/pecot/issues/606))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.2.8 (2026-11-16)

### 🩹 Fixes

- `eslint` を 10.14.0 から 10.15.0 に更新。 ([#448](https://github.com/pecotcraft/pecot/pull/448), [#446](https://github.com/pecotcraft/pecot/issues/446))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.2.7 (2026-11-13)

### 🩹 Fixes

- 公開面のテストのいちばん外の `describe` の題が定義書の `name` に無いと、lint が止める。 ([#331](https://github.com/pecotcraft/pecot/pull/331), [#279](https://github.com/pecotcraft/pecot/issues/279))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.2.6 (2026-11-11)

### 🩹 Fixes

- lock の作り直しで推移依存が変わった。 ([#270](https://github.com/pecotcraft/pecot/pull/270), [#247](https://github.com/pecotcraft/pecot/issues/247))
  `@babel/parser` を 7.29.9 から 7.29.13 に更新し、重複した `@typescript-eslint/*` と `parse5` を 1 つの版にまとめた。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.2.5 (2026-11-10)

### 🩹 Fixes

- vite の catalog の範囲の確認を、@slidev/cli の宣言との一致ではなく、その範囲に入るかで見るようにした。入る vite の版と配布物の挙動は変わらない。 ([#240](https://github.com/pecotcraft/pecot/pull/240), [#236](https://github.com/pecotcraft/pecot/issues/236))
- nx が undici の修正版を宣言したので、`runtime-workspace.yaml` から **undici の override** を外した。 ([#169](https://github.com/pecotcraft/pecot/pull/169), [#168](https://github.com/pecotcraft/pecot/issues/168))
  lock の作り直しで、推移依存の patch 更新も入った。

- vite の版を、pnpm の catalog の 1 か所で決めるようにした。実行用の依存の lock は catalog の項目を持つ。入る vite の版は変わらない。 ([#196](https://github.com/pecotcraft/pecot/pull/196), [#170](https://github.com/pecotcraft/pecot/issues/170))
  単体配布の `setup` は、配布物の実行時依存の manifest に `catalog:` が残っていると、npm を起動せずに配布物の破損として止まる。

- jsdom を 31 に上げた（テスト用の devDependency）。 ([#203](https://github.com/pecotcraft/pecot/pull/203), [#198](https://github.com/pecotcraft/pecot/issues/198))
  lock の作り直しで、推移依存も変わった。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.2.4 (2026-11-09)

### 🩹 Fixes

- テストの target の説明文を、CI がテストを動かす前提に直した。動きは変わらない。 ([#144](https://github.com/pecotcraft/pecot/pull/144), [#66](https://github.com/pecotcraft/pecot/issues/66))
- リポジトリを root の 1 つの pnpm workspace にまとめ、lock を root の 1 つにした。libs/text-rules は workspace: で参照する。 ([#115](https://github.com/pecotcraft/pecot/pull/115), [#113](https://github.com/pecotcraft/pecot/issues/113))
- テストの上限を 30 秒に延ばす。配布物の動作は変わらない。 ([#132](https://github.com/pecotcraft/pecot/pull/132), [#131](https://github.com/pecotcraft/pecot/issues/131))
- 違うパッケージマネージャの install を、各 package.json の devEngines.packageManager で止めるようにした。 ([#81](https://github.com/pecotcraft/pecot/pull/81), [#52](https://github.com/pecotcraft/pecot/issues/52))
- `scripts/ready.mjs` は、root フックが dist を使えるかを判定する。CodeQL が構文エラーとして解析から外していたので、読める書き方へ改めた。判定の結果は変わらない。 ([#73](https://github.com/pecotcraft/pecot/pull/73), [#58](https://github.com/pecotcraft/pecot/issues/58))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.2.3 (2026-11-04)

pecotcraft/pecot で公開した最初の版。
