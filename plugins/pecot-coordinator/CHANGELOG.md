## 0.7.0 (2026-12-31)

### 🚀 Features

- c-patrol は、PR のマージの後に、Issue の番号が無い作業中のスレッドの名前を変更する。 ([#1727](https://github.com/pecotcraft/pecot/pull/1727), [#1651](https://github.com/pecotcraft/pecot/issues/1651))
  変更後の名前は、`#24 ログインの修正` のように Issue の番号で始まる。

- c-start は、作業中のスレッドがある Issue の作業を依頼されると、新しいスレッドを立てる代わりに、作業中のスレッドに依頼を送る。 ([#1864](https://github.com/pecotcraft/pecot/pull/1864), [#1661](https://github.com/pecotcraft/pecot/issues/1661))
  Issue の無い作業の依頼と、スレッドの報告・質問が届いたときにも、c-start が動作する。
  ドキュメントサイトに、すべてのスキルに共通する要件のページを追加する。


### 🩹 Fixes

- ドキュメントサイトに、スキルのページを追加する。ページには、何をするスキルかといつ使用するかの説明、要件、eval の結果へのリンクを表示する。 ([#1765](https://github.com/pecotcraft/pecot/pull/1765), [#1221](https://github.com/pecotcraft/pecot/issues/1221))
  配布物の動作は変わらない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.6.1 (2026-12-28)

### 🩹 Fixes

- 開発用の設定が読む、テストの規則とレポーターのパスを変更する。配布物の動作は変わらない。 ([#1714](https://github.com/pecotcraft/pecot/pull/1714), [#1688](https://github.com/pecotcraft/pecot/issues/1688))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.6.0 (2026-12-26)

### 🚀 Features

- 計画の承認の依頼で、スレッドの返信に計画の本文を書かず、2〜3 文の説明と計画のコメントへのリンクを書く。 ([#1598](https://github.com/pecotcraft/pecot/pull/1598), [#1590](https://github.com/pecotcraft/pecot/issues/1590))
  プロジェクトのチャットの「プランが届いています」のリンク先も、計画のコメントに変更する。


### 🩹 Fixes

- `engines.node` と、ワークフローが導入する Node.js のバージョンを更新する。 ([#1664](https://github.com/pecotcraft/pecot/pull/1664), [#1647](https://github.com/pecotcraft/pecot/issues/1647))
  脆弱性を修正した 24.24.0 以降の 24 系か、26.15.1 以降にする。

- w-ready と w-backlog は、起票したスレッドの名前を Issue の番号で始まる名前に変更する。 ([#1591](https://github.com/pecotcraft/pecot/pull/1591), [#1583](https://github.com/pecotcraft/pecot/issues/1583))
  c-start と c-patrol は、起票だけを行ったスレッドを、Issue の作業をしているスレッドとして扱わない。

- `/pecot-w:w-quick` を削除する。Issue の無い作業は、大小を問わず `/pecot-w:w-ready` に依頼する。 ([#1598](https://github.com/pecotcraft/pecot/pull/1598), [#1590](https://github.com/pecotcraft/pecot/issues/1590))
  「直して」の依頼では計画の承認の依頼まで進み、「起票して」の依頼では起票で終了する。
  親の Epic はエージェントが判断し、該当が無ければ親の無い Issue を作成する。

- 開発用の target `eval-records` が読む、eval の実行の記録のパスを変更する。配布物の動作は変わらない。 ([#1613](https://github.com/pecotcraft/pecot/pull/1613), [#1604](https://github.com/pecotcraft/pecot/issues/1604))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.5.1 (2026-12-24)

### 🩹 Fixes

- プラグインとライブラリの中の **スクリプトの場所** の変更に合わせて、build とリリースの設定を修正する。動作は変わらない。 ([#1449](https://github.com/pecotcraft/pecot/pull/1449), [#1430](https://github.com/pecotcraft/pecot/issues/1430))
- リポの中の **CI とリリースのスクリプトの場所** の変更に合わせて、build とリリースの設定を修正する。動作は変わらない。 ([#1446](https://github.com/pecotcraft/pecot/pull/1446), [#1430](https://github.com/pecotcraft/pecot/issues/1430))
- 計画のコメントに見出し `Implementation` を追加し、実装方法の内容をその下にだけ記載する。 ([#1439](https://github.com/pecotcraft/pecot/pull/1439), [#1436](https://github.com/pecotcraft/pecot/issues/1436))
  決定のカードは振る舞いの判断だけを聞く。
  w-plan-reviewer は、シナリオを BDD の定義と、実装方法を標準と最新の方法と比べる。

- 開発用の設定で、**`.feature` と step 定義の置き場所** を、project の直下の `features/` に変更する。 ([#1473](https://github.com/pecotcraft/pecot/pull/1473), [#1453](https://github.com/pecotcraft/pecot/issues/1453))
  pecot-workflow の PR のテンプレートの例は、`.feature` のパスを `features/` に変更する。
  プラグインの動作は変わらない。

- 開発用の設定で、**テストの target の名前** を `test-<分類>` の形にそろえる。 ([#1468](https://github.com/pecotcraft/pecot/pull/1468), [#1458](https://github.com/pecotcraft/pecot/issues/1458))
  分類は `mcp`・`skills`・`hooks`・`release`・`features`・`assets`・`docs`・`lib` の 8 つにする。
  プラグインの動作は変わらない。

- スキルの SKILL.md と references の形をそろえる。手順は変更しない。 ([#1490](https://github.com/pecotcraft/pecot/pull/1490), [#1480](https://github.com/pecotcraft/pecot/issues/1480))
  特定の場面でだけ使う手順を references に移し、100 行を超える references に目次を追加する。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.5.0 (2026-12-22)

### 🚀 Features

- c-start は、利用者が Epic 以外の Issue の起票を頼むと、`/pecot-w:w-ready` を実行するスレッドを立てる。 ([#1393](https://github.com/pecotcraft/pecot/pull/1393), [#1345](https://github.com/pecotcraft/pecot/issues/1345))
  利用者の答えをスレッドへ送る決まりを、c-start から削除する。


### 🩹 Fixes

- 計画のシナリオのテストを、テストレベルの役割で選ぶ。外部のシステムとのやり取りを足す・変える Rule には、システムテストとシステム統合テストの両方を選ぶ。 ([#1404](https://github.com/pecotcraft/pecot/pull/1404), [#1400](https://github.com/pecotcraft/pecot/issues/1400))
  `test-features` は、システム統合テストの Scenario を実行しない。

- PR の CI で、システムテストとシステム統合テストの Scenario を実行する。 ([#1415](https://github.com/pecotcraft/pecot/pull/1415), [#1402](https://github.com/pecotcraft/pecot/issues/1402))
  pecot-tools は、ECR・RDS・EC2 の存在しない資源のエラーを、対象が無いことを示すエラーとして返す。
  pecot-handoff.yml は、変数 PECOT_HANDOFF_ALLOWED_BOTS に名前を並べた bot の PR も引き継ぐ。

- pecot-actions のワークフローを、actions/workflows/ と pecot-workflow の cli/workflows/ に置く。 ([#1423](https://github.com/pecotcraft/pecot/pull/1423), [#1418](https://github.com/pecotcraft/pecot/issues/1418))
  workflow_install・workflow_doctor の説明も、ワークフローとして書き直す。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.4.1 (2026-12-18)

### 🩹 Fixes

- スキル w-onboarding を削除した。`/pecot-w:w-onboarding` は使えなくなる。 ([#1268](https://github.com/pecotcraft/pecot/pull/1268), [#1211](https://github.com/pecotcraft/pecot/issues/1211))
  w-backlog は、集約リポジトリが未設定のときに、`project_set`（`key: "aggregation_repo"`）で設定するよう案内する。
  c-start は、設定ファイルのないリポジトリについて、直し方を案内しない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.4.0 (2026-12-16)

### 🚀 Features

- w-quick・w-active は、シナリオの合意のカードを出さず、clarify の後に計画を書く。 ([#1241](https://github.com/pecotcraft/pecot/pull/1241), [#1239](https://github.com/pecotcraft/pecot/issues/1239))
  計画の全文をスレッドの返信にも書いてから、承認のカードを出す。
  c-start の「プランが届いています」の行は、計画を書いたスレッドへリンクする。


### 🩹 Fixes

- エージェントが指示として読む文書で変わるシナリオは、実装の後に、変更した文書を読み込んだ子の Claude Code を 1 度起動して確かめる。 ([#1248](https://github.com/pecotcraft/pecot/pull/1248), [#1242](https://github.com/pecotcraft/pecot/issues/1242))
  PR の Verified のそのシナリオの節には、起動のコマンドと出力の返信とツールの呼び出しを載せる。
  SKILL.md の語や見出しの順だけを照合するテストを削除した。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.3.0 (2026-12-16)

### 🚀 Features

- c-start は、スレッドの題を `#<Issue の番号> <作業の目的>` の形で付け、スレッドのカードに判断の背景を添える。 ([#1233](https://github.com/pecotcraft/pecot/pull/1233), [#1229](https://github.com/pecotcraft/pecot/issues/1229))
  c-patrol は、PR のマージを知ったときにも残りの PR を確かめさせ、スレッドを resolve し、Risks の作業を案内する。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.2.0 (2026-12-14)

### 🚀 Features

- `c-coordinate` を、作業を始めさせる `c-start` と、巡回でスレッドを点検する `c-patrol` に分ける。 ([#1032](https://github.com/pecotcraft/pecot/pull/1032), [#1027](https://github.com/pecotcraft/pecot/issues/1027))
  もう出したかはチャットで判断し、チャットには返事・着手のカード・計画の承認だけを出す。

- c-start が、利用者が名指しした Epic の分解のスレッドを立て、マージの後に w-issueize で各フェーズを Issue として登録させる。 ([#1074](https://github.com/pecotcraft/pecot/pull/1074), [#1073](https://github.com/pecotcraft/pecot/issues/1073))
- c-start は、スレッドが発見の Step で出したシナリオの合意のカードを、「シナリオが届いています」の定型の 1 行と一緒にプロジェクトのチャットに出す。 ([#1123](https://github.com/pecotcraft/pecot/pull/1123), [#1112](https://github.com/pecotcraft/pecot/issues/1112))
  w-active と w-quick の合意のカードの問いは、`#<Issue の番号> をこのシナリオの案で計画してよいですか` の定型にする。

- 計画のコメントを Story・Rules・Questions の h2 にし、シナリオごとに Given・When・Then の語の後ろに文を続けて書く形にした。 ([#1147](https://github.com/pecotcraft/pecot/pull/1147), [#1140](https://github.com/pecotcraft/pecot/issues/1140))
  計画の見出しと折りたたみのチェックと、CUJ の「流す先」の項目を削除した。
  Questions には、決定のカードの問いと選ばれた案をそのまま写す形にした。

- Epic の本文には目的と利用者にとっての変化だけを記載し、依頼から範囲が読み取れないときは本文を書く前に聞く。w-backlog は、題と本文を示して決定のカードで確かめてから起票する。 ([#1169](https://github.com/pecotcraft/pecot/pull/1169), [#1159](https://github.com/pecotcraft/pecot/issues/1159))
  c-start は、利用者の発言を引用してスレッドに w-backlog での Epic の起票を依頼する。

- c-coordinate は、頼まれると**定期の巡回**の予定タスクを置く。 ([#993](https://github.com/pecotcraft/pecot/pull/993), [#990](https://github.com/pecotcraft/pecot/issues/990))
  割り振り済みでない Ready の Issue は、起動するかを Issue ごとに**決定のカード**で聞き、承認されたものだけスレッドを起こす。

- c-coordinate は、スレッドを起こす場所（RC とクラウド）を選ばず、承認された Issue ごとに新しいスレッドを起こす。 ([#1001](https://github.com/pecotcraft/pecot/pull/1001), [#1000](https://github.com/pecotcraft/pecot/issues/1000))
  計画の承認は、Issue と計画のコメントへのリンクを持つ定型の投稿で、1 件ずつ頼む。


### 🩹 Fixes

- README と npm のパッケージの README を、公開サイトの各プラグインのページへの案内だけにした。 ([#996](https://github.com/pecotcraft/pecot/pull/996), [#992](https://github.com/pecotcraft/pecot/issues/992))
  ツールの仕様は、公開サイトの定義書にある。

- c-start・c-patrol の文を、することを書く肯定の文にそろえ、frontmatter に `when_to_use` を足した。手順の中身は変えていない。 ([#1055](https://github.com/pecotcraft/pecot/pull/1055), [#1035](https://github.com/pecotcraft/pecot/issues/1035))
- c-start・c-patrol で、読み手が異なる操作を推測しうる多義の動詞を置き換え、省いた項を追記した。手順の中身は変えていない。 ([#1065](https://github.com/pecotcraft/pecot/pull/1065), [#1054](https://github.com/pecotcraft/pecot/issues/1054))
- c-start と c-patrol は、スキルを使うターンのたびに Step 1 からボード・チャット・PR・スレッドを読み直して判断する。 ([#1109](https://github.com/pecotcraft/pecot/pull/1109), [#1081](https://github.com/pecotcraft/pecot/issues/1081))
  c-start はカードを出す前にブランチ・開いた PR・スレッドを読み、c-patrol はスレッドの状態にかかわらず開いた PR の `mergeable_state` を読む。

- テストの lint が、Given・When・Then の書式の規則（`scenario-steps.ts`）の変更でも動くようにした。 ([#1113](https://github.com/pecotcraft/pecot/pull/1113), [#1092](https://github.com/pecotcraft/pecot/issues/1092))
- 開発用の nx のターゲット `test-cuj` を追加した。CUJ のテストを Cucumber.js で実行し、実行の記録を残す。 ([#1117](https://github.com/pecotcraft/pecot/pull/1117), [#1096](https://github.com/pecotcraft/pecot/issues/1096))
  配布物の動作は変わらない。

- 開発用のシナリオの実行の記録を、テストレポートに載せるテストスイートを加えた。配布物の動作は変わらない。 ([#1205](https://github.com/pecotcraft/pecot/pull/1205), [#1099](https://github.com/pecotcraft/pecot/issues/1099))
- 対応するクライアントを Claude Code だけにした。 ([#1141](https://github.com/pecotcraft/pecot/pull/1141), [#1135](https://github.com/pecotcraft/pecot/issues/1135))
  GitHub Copilot CLI 向けの manifest・hooks・エージェントの定義と、マーケットプレイスの登録を削除した。

- c-patrol は、利用者が巡回を始める・止める・時刻を変えるよう頼んだとき、スレッドと PR を読まずに、巡回の予定タスクを設定・変更・停止する。 ([#1185](https://github.com/pecotcraft/pecot/pull/1185), [#1138](https://github.com/pecotcraft/pecot/issues/1138))
- シナリオの実行の target の名前を、`test-cuj` から **`test-features-system`** に改めた。 ([#1146](https://github.com/pecotcraft/pecot/pull/1146), [#1139](https://github.com/pecotcraft/pecot/issues/1139))
- 開発用の `test-features-eval` は、変わったスキルの `@eval` を 1 度だけ実行し、計画と PR の雛形から eval の記述を外した。 ([#1212](https://github.com/pecotcraft/pecot/pull/1212), [#1209](https://github.com/pecotcraft/pecot/issues/1209))
  c-start は Ready でなくなった Issue にスレッドを立てず、v-evidence はカードのターンの返信に xlsx の情報を記載する。

- スキルが利用者に聞く・承認を頼む手を、AskUserQuestion と地の文から、決定のカードだけにした。 ([#1005](https://github.com/pecotcraft/pecot/pull/1005), [#980](https://github.com/pecotcraft/pecot/issues/980))
  出し方は w-help の「利用者に聞く」にまとめた。c-coordinate は、カードで待つスレッドを再開させない。

- c-coordinate の**定期の巡回**は、coordinator が起こすスレッドに予定タスクを置かせ、coordinator の会話に届ける。 ([#1020](https://github.com/pecotcraft/pecot/pull/1020), [#1006](https://github.com/pecotcraft/pecot/issues/1006))
  coordinator の会話には予定タスクを作るツールが無く、巡回を置けなかった。間隔を変える・止めるときも、スレッドに予定タスクを直させる・消させる。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.1.2 (2026-11-30)

### 🩹 Fixes

- w-active・w-quick の計画の前の clarify は、AskUserQuestion をやめ、決定のカードで 1 問ずつ聞き、答えを受けてから次へ進む。 ([#978](https://github.com/pecotcraft/pecot/pull/978), [#971](https://github.com/pecotcraft/pecot/issues/971))
  答えは利用者自身の答えだけを受け、c-coordinate は clarify の質問で待つスレッドを推奨どおりに再開させない。

- GitHub 公式の MCP を、全部の toolset を開く `/x/all` に features を付けた URL 1 本でつなぐ。 ([#984](https://github.com/pecotcraft/pecot/pull/984), [#983](https://github.com/pecotcraft/pecot/issues/983))
  pecot-c の README の入れ方に、コネクタの名前 `GitHub-projects` と URL を書いた。

- `c-coordinate` が、リポ・ボード・RC の作業場所をプロジェクト指示の表から読まず、つないだリポ・リポの pecot の設定・端末の一覧から読む。 ([#989](https://github.com/pecotcraft/pecot/pull/989), [#987](https://github.com/pecotcraft/pecot/issues/987))
  利用者にプロジェクト指示へ値を書くよう頼む手順と、「pecot の値」の表をなくした。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.1.1 (2026-11-30)

### 🩹 Fixes

- w-active・w-quick は、計画の承認をプランモードで取らず、Issue に投稿した計画への利用者の答えで取る。 ([#965](https://github.com/pecotcraft/pecot/pull/965), [#963](https://github.com/pecotcraft/pecot/issues/963))
  承認を待つ間はカードを `Needs Attention` にして実装に触れない。ExitPlanMode の後のフックを外した。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.1.0 (2026-11-29)

### 🚀 Features

- claude.ai のプロジェクトの coordinator 向けのプラグイン pecot-c を出した。 ([#947](https://github.com/pecotcraft/pecot/pull/947), [#800](https://github.com/pecotcraft/pecot/issues/800))
  スキル `c-coordinate` が、Ready の Issue を RC の作業場所とクラウドのスレッドに割り振り、利用者に上げる判断を決める。
  プロジェクトに固有の値は、プロジェクト指示の「pecot の値」の表から読む。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

<!-- この行は初回リリース前に必要。nx release は先頭へ追記する -->
