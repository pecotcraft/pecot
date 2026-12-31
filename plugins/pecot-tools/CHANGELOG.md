## 6.0.3 (2026-12-31)

### 🩹 Fixes

- npm パッケージを作成する処理のテストを、**git と npm の実物を起動しないテスト**に変更する。プラグインの動作は変わらない。 ([#1743](https://github.com/pecotcraft/pecot/pull/1743), [#1409](https://github.com/pecotcraft/pecot/issues/1409))
- MCP サーバのツールの定義を、ツールごとに 1 つのファイルに分割する。別々のツールを変更する PR は、ソースでコンフリクトしなくなる。 ([#1729](https://github.com/pecotcraft/pecot/pull/1729), [#1610](https://github.com/pecotcraft/pecot/issues/1610))
  ツールの名前・入力・出力と、ワークフローと action の動作は変わらない。

- 外部のシステムの実物を使用するテストを、**main へのマージの後に実行**する。プラグインの動作は変わらない。 ([#1804](https://github.com/pecotcraft/pecot/pull/1804), [#1794](https://github.com/pecotcraft/pecot/issues/1794))
- ドキュメントサイトのツール・action・ワークフローのページに、何をするものかといつ使用するかの説明を表示する。 ([#1744](https://github.com/pecotcraft/pecot/pull/1744), [#1220](https://github.com/pecotcraft/pecot/issues/1220))
  配布物の動作は変わらない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 6.0.2 (2026-12-28)

### 🩹 Fixes

- 開発用の設定が読む、テストの規則とレポーターのパスを変更する。配布物の動作は変わらない。 ([#1714](https://github.com/pecotcraft/pecot/pull/1714), [#1688](https://github.com/pecotcraft/pecot/issues/1688))
- npm のパッケージの README で、仕様を掲載するサイトの呼び方を「ドキュメントサイト」に変更する。動作は変わらない。 ([#1721](https://github.com/pecotcraft/pecot/pull/1721), [#1688](https://github.com/pecotcraft/pecot/issues/1688))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 6.0.1 (2026-12-27)

### 🩹 Fixes

- エラーの形式（`cli_error_format`）が `json`・`yaml`・`text`・`table` の環境の分類を修正する。 ([#1680](https://github.com/pecotcraft/pecot/pull/1680), [#1602](https://github.com/pecotcraft/pecot/issues/1602))
  無効なアクセスキーの失敗を `auth-invalid` に分類し、アクセスキーの確認を案内する。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 6.0.0 (2026-12-26)

### 🚀 Features

- リージョンの未設定・呼び出し回数の制限・接続の失敗・Athena のクエリの未完了を、失敗の種別に追加する。 ([#1645](https://github.com/pecotcraft/pecot/pull/1645), [#1633](https://github.com/pecotcraft/pecot/issues/1633))
  出力が 256 KiB を超えたときは、そのツールにある入力だけを案内する。


### 🩹 Fixes

- MCP サーバの npm パッケージに依存のパッケージを同梱し、公開した時点のバージョンの依存をインストールする。 ([#1675](https://github.com/pecotcraft/pecot/pull/1675), [#1629](https://github.com/pecotcraft/pecot/issues/1629))
  pecot-tools と pecot-workflow のリリースも、依存に high 以上の脆弱性があると中止する。

- CloudWatch・ECR・CloudWatch Logs・SQS・SSO の 7 つのツールの説明を、AWS の動作に合わせて修正する。 ([#1649](https://github.com/pecotcraft/pecot/pull/1649), [#1635](https://github.com/pecotcraft/pecot/issues/1635))
  指定できる値、返す範囲、続きが無いことの判定の方法などを案内する。ツールの動作は変わらない。

- MCP サーバは、24.24.0 以降の 24 系か、26.15.1 以降の Node.js でだけ起動する。 ([#1664](https://github.com/pecotcraft/pecot/pull/1664), [#1647](https://github.com/pecotcraft/pecot/issues/1647))
  古いバージョンでは起動しないので、Node.js を更新する（nvm では `nvm install 24.24.0`）。

- 公開サイトの pecot-tools の要件から、AWS と awscli が決める動作とツールの説明文の要件を削除し、 ([#1669](https://github.com/pecotcraft/pecot/pull/1669), [#1663](https://github.com/pecotcraft/pecot/issues/1663))
  複数のツールに共通する要件を 1 件に統合する。プラグインの動作は変わらない。

- `aws_sqs_list_queues` が、1,001 件目以降のキューの URL も返すようにする。 ([#1576](https://github.com/pecotcraft/pecot/pull/1576), [#1562](https://github.com/pecotcraft/pecot/issues/1562))
  これまでは、先頭の 1,000 件だけを返し、続きがあるときも `nextToken` を返さなかった。
  出力が 256 KiB を超えるときは、`max_items` と `starting_token` を指定して分割する。

- `aws_s3_ls` は、プレフィックスに一致するオブジェクトがバケットに無いとき、空の `lines` を返す。 ([#1575](https://github.com/pecotcraft/pecot/pull/1575), [#1563](https://github.com/pecotcraft/pecot/issues/1563))
  これまでは、`kind` が `other` の失敗を返していた。

- `aws_logs_get_log_events` の説明に、ログの続きを取得する入力の指定方法を追加する。 ([#1574](https://github.com/pecotcraft/pecot/pull/1574), [#1564](https://github.com/pecotcraft/pecot/issues/1564))
  新しいイベントを取得するときは、`next_token` に `nextForwardToken` を指定し、`start_from_head` を `true` にする。
  古いイベントを取得するときは、`next_token` に `nextBackwardToken` を指定する。

- Athena に存在しないクエリの ID を指定した失敗の `kind` を、`other` から `resource-not-found` に変更する。 ([#1573](https://github.com/pecotcraft/pecot/pull/1573), [#1565](https://github.com/pecotcraft/pecot/issues/1565))
  対象は `aws_athena_get_query_execution` と `aws_athena_get_query_results`。

- 公開サイトの `aws_lambda_list_functions` と `aws_athena_get_query_results` の説明を、実際の動作に合わせて修正する。 ([#1605](https://github.com/pecotcraft/pecot/pull/1605), [#1601](https://github.com/pecotcraft/pecot/issues/1601))
  `max_items` を省略すると全件を返し、`max_items` で件数を制限したときだけ `nextToken` を返す。
  プラグインの動作は変わらない。

- 配布物のテストが、MCP サーバのツール名を、インタフェース定義書と比べるように変更する。プラグインの動作は変わらない。 ([#1612](https://github.com/pecotcraft/pecot/pull/1612), [#1603](https://github.com/pecotcraft/pecot/issues/1603))
- `aws_athena_start_query_execution` の `output_location` に、`=` を含む S3 の出力先を指定できるようにする。 ([#1515](https://github.com/pecotcraft/pecot/pull/1515), [#1505](https://github.com/pecotcraft/pecot/issues/1505))
  `s3://bucket/dt=2026-01/` のような日付別の出力先で、クエリを開始できる。

- `aws_athena_start_query_execution` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1504](https://github.com/pecotcraft/pecot/pull/1504), [#1278](https://github.com/pecotcraft/pecot/issues/1278))
- `aws_cloudwatch_get_metric_statistics` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1548](https://github.com/pecotcraft/pecot/pull/1548), [#1279](https://github.com/pecotcraft/pecot/issues/1279))
- `aws_ec2_describe_instances` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1547](https://github.com/pecotcraft/pecot/pull/1547), [#1280](https://github.com/pecotcraft/pecot/issues/1280))
- `aws_ecr_describe_images` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1551](https://github.com/pecotcraft/pecot/pull/1551), [#1281](https://github.com/pecotcraft/pecot/issues/1281))
- `aws_lambda_get_function_configuration` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1550](https://github.com/pecotcraft/pecot/pull/1550), [#1282](https://github.com/pecotcraft/pecot/issues/1282))
- `aws_lambda_list_event_source_mappings` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1549](https://github.com/pecotcraft/pecot/pull/1549), [#1283](https://github.com/pecotcraft/pecot/issues/1283))
- `aws_lambda_list_functions` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1559](https://github.com/pecotcraft/pecot/pull/1559), [#1284](https://github.com/pecotcraft/pecot/issues/1284))
- `aws_logs_describe_log_groups` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1546](https://github.com/pecotcraft/pecot/pull/1546), [#1285](https://github.com/pecotcraft/pecot/issues/1285))
- `aws_logs_describe_log_streams` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1535](https://github.com/pecotcraft/pecot/pull/1535), [#1286](https://github.com/pecotcraft/pecot/issues/1286))
- `aws_logs_filter_log_events` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1525](https://github.com/pecotcraft/pecot/pull/1525), [#1287](https://github.com/pecotcraft/pecot/issues/1287))
- `aws_logs_get_log_events` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1531](https://github.com/pecotcraft/pecot/pull/1531), [#1288](https://github.com/pecotcraft/pecot/issues/1288))
- `aws_rds_describe_db_clusters` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1526](https://github.com/pecotcraft/pecot/pull/1526), [#1289](https://github.com/pecotcraft/pecot/issues/1289))
- `aws_rds_describe_db_instances` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1524](https://github.com/pecotcraft/pecot/pull/1524), [#1290](https://github.com/pecotcraft/pecot/issues/1290))
- `aws_rds_describe_events` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1523](https://github.com/pecotcraft/pecot/pull/1523), [#1291](https://github.com/pecotcraft/pecot/issues/1291))
- `aws_s3_ls` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1522](https://github.com/pecotcraft/pecot/pull/1522), [#1292](https://github.com/pecotcraft/pecot/issues/1292))
- `aws_scheduler_get_schedule` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1517](https://github.com/pecotcraft/pecot/pull/1517), [#1293](https://github.com/pecotcraft/pecot/issues/1293))
- `aws_scheduler_list_schedules` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1511](https://github.com/pecotcraft/pecot/pull/1511), [#1294](https://github.com/pecotcraft/pecot/issues/1294))
- `aws_sqs_get_queue_attributes` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1503](https://github.com/pecotcraft/pecot/pull/1503), [#1295](https://github.com/pecotcraft/pecot/issues/1295))
- `aws_sqs_list_queues` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1514](https://github.com/pecotcraft/pecot/pull/1514), [#1296](https://github.com/pecotcraft/pecot/issues/1296))
- `aws_sso_login` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1513](https://github.com/pecotcraft/pecot/pull/1513), [#1297](https://github.com/pecotcraft/pecot/issues/1297))
- `aws_sso_login_status` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1502](https://github.com/pecotcraft/pecot/pull/1502), [#1298](https://github.com/pecotcraft/pecot/issues/1298))
- `aws_sts_get_caller_identity` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1501](https://github.com/pecotcraft/pecot/pull/1501), [#1299](https://github.com/pecotcraft/pecot/issues/1299))
- `aws_athena_get_query_results` と、`nextToken` を返す共通の振る舞いを、公開サイトの要件として記載する。 ([#1508](https://github.com/pecotcraft/pecot/pull/1508), [#1277](https://github.com/pecotcraft/pecot/issues/1277))
  プラグインの動作は変わらない。

### ⚠️  Breaking Changes

- Lambda の 2 つのツールは、環境変数の値をすべて `[redacted]` に置き換え、名前だけを返す。 ([#1681](https://github.com/pecotcraft/pecot/pull/1681), [#1632](https://github.com/pecotcraft/pecot/issues/1632))
  値は、AWS のコンソールか awscli で確認する。
  ログのイベントを返す 2 つのツールの説明に、ログの本文は秘密の値を含む場合があると記載する。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 5.1.2 (2026-12-24)

### 🩹 Fixes

- `aws_athena_get_query_execution` の振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1497](https://github.com/pecotcraft/pecot/pull/1497), [#1276](https://github.com/pecotcraft/pecot/issues/1276))
- 全ツールに共通する振る舞いを、公開サイトの要件として記載する。プラグインの動作は変わらない。 ([#1489](https://github.com/pecotcraft/pecot/pull/1489), [#1300](https://github.com/pecotcraft/pecot/issues/1300))
- 結果を 1 件も出力しないテストスイート `test-features-records` を、開発用の設定から削除する。プラグインの動作は変わらない。 ([#1429](https://github.com/pecotcraft/pecot/pull/1429), [#1428](https://github.com/pecotcraft/pecot/issues/1428))
- プラグインとライブラリの中の **スクリプトの場所** の変更に合わせて、build とリリースの設定を修正する。動作は変わらない。 ([#1449](https://github.com/pecotcraft/pecot/pull/1449), [#1430](https://github.com/pecotcraft/pecot/issues/1430))
- リポの中の **CI とリリースのスクリプトの場所** の変更に合わせて、build とリリースの設定を修正する。動作は変わらない。 ([#1446](https://github.com/pecotcraft/pecot/pull/1446), [#1430](https://github.com/pecotcraft/pecot/issues/1430))
- 開発用: テスト環境につなぐテストが、CI では PR が変更した Scenario だけを実行する（配布物の動作は変わらない） ([#1470](https://github.com/pecotcraft/pecot/pull/1470), [#1453](https://github.com/pecotcraft/pecot/issues/1453))
- 開発用の設定で、**`.feature` と step 定義の置き場所** を、project の直下の `features/` に変更する。 ([#1473](https://github.com/pecotcraft/pecot/pull/1473), [#1453](https://github.com/pecotcraft/pecot/issues/1453))
  pecot-workflow の PR のテンプレートの例は、`.feature` のパスを `features/` に変更する。
  プラグインの動作は変わらない。

- 開発用の設定で、**テスト環境につなぐテストの target** を変更する。 ([#1460](https://github.com/pecotcraft/pecot/pull/1460), [#1453](https://github.com/pecotcraft/pecot/issues/1453))
  pecot-workflow の target の名前を `test-features-github` にし、入力が同じときは前の結果を使用する。
  プラグインの動作は変わらない。

- 開発用の設定で、**テストの target の名前** を `test-<分類>` の形にそろえる。 ([#1468](https://github.com/pecotcraft/pecot/pull/1468), [#1458](https://github.com/pecotcraft/pecot/issues/1458))
  分類は `mcp`・`skills`・`hooks`・`release`・`features`・`assets`・`docs`・`lib` の 8 つにする。
  プラグインの動作は変わらない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 5.1.1 (2026-12-22)

### 🩹 Fixes

- 計画のシナリオのテストを、テストレベルの役割で選ぶ。外部のシステムとのやり取りを足す・変える Rule には、システムテストとシステム統合テストの両方を選ぶ。 ([#1404](https://github.com/pecotcraft/pecot/pull/1404), [#1400](https://github.com/pecotcraft/pecot/issues/1400))
  `test-features` は、システム統合テストの Scenario を実行しない。

- PR の CI で、システムテストとシステム統合テストの Scenario を実行する。 ([#1415](https://github.com/pecotcraft/pecot/pull/1415), [#1402](https://github.com/pecotcraft/pecot/issues/1402))
  pecot-tools は、ECR・RDS・EC2 の存在しない資源のエラーを、対象が無いことを示すエラーとして返す。
  pecot-handoff.yml は、変数 PECOT_HANDOFF_ALLOWED_BOTS に名前を並べた bot の PR も引き継ぐ。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 5.1.0 (2026-12-18)

### 🚀 Features

- AWS が無効と判定したアクセスキーの失敗を、新しい失敗の種別 `auth-invalid` で返すようにした。 ([#1275](https://github.com/pecotcraft/pecot/pull/1275), [#1142](https://github.com/pecotcraft/pecot/issues/1142))
  案内は、アクセスキー・プロファイル・リージョンの確認を推奨する。


### 🩹 Fixes

- エージェントが読む文書とテストの題・コメントの用語を、**ISTQB の語**（コンポーネントテスト・リグレッション・カバレッジなど）にそろえる。 ([#1375](https://github.com/pecotcraft/pecot/pull/1375), [#1374](https://github.com/pecotcraft/pecot/issues/1374))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 5.0.0 (2026-12-14)

### 🩹 Fixes

- README と npm のパッケージの README を、公開サイトの各プラグインのページへの案内だけにした。 ([#996](https://github.com/pecotcraft/pecot/pull/996), [#992](https://github.com/pecotcraft/pecot/issues/992))
  ツールの仕様は、公開サイトの定義書にある。

- テーマの宣言（`pecot-theme.json`）の誤りの文言が、同梱の `THEME.md` の絶対パスを案内するようにした。 ([#1007](https://github.com/pecotcraft/pecot/pull/1007), [#998](https://github.com/pecotcraft/pecot/issues/998))
  npm の配布物にも `assets/slidev/THEME.md` を入れた。
  コードのコメントとテストの説明が、消えた設計文書を指さないようにした。

- テストの lint が、Given・When・Then の書式の規則（`scenario-steps.ts`）の変更でも動くようにした。 ([#1113](https://github.com/pecotcraft/pecot/pull/1113), [#1092](https://github.com/pecotcraft/pecot/issues/1092))
- 開発用の nx のターゲット `test-cuj` を追加した。CUJ のテストを Cucumber.js で実行し、実行の記録を残す。 ([#1117](https://github.com/pecotcraft/pecot/pull/1117), [#1096](https://github.com/pecotcraft/pecot/issues/1096))
  配布物の動作は変わらない。

- 開発用のシナリオのステップ定義を knip の入口に加えた。配布物の動作は変わらない。 ([#1151](https://github.com/pecotcraft/pecot/pull/1151), [#1097](https://github.com/pecotcraft/pecot/issues/1097))
- 開発用のシナリオの実行の記録を、テストレポートに載せるテストスイートを加えた。配布物の動作は変わらない。 ([#1205](https://github.com/pecotcraft/pecot/pull/1205), [#1099](https://github.com/pecotcraft/pecot/issues/1099))
- 配布の処理の共通関数のテストが、`bash -c` を使わずに関数を実行するようにした。配布物の動作は変わらない。 ([#1177](https://github.com/pecotcraft/pecot/pull/1177), [#1130](https://github.com/pecotcraft/pecot/issues/1130))
- シナリオの実行の target の名前を、`test-cuj` から **`test-features-system`** に改めた。 ([#1146](https://github.com/pecotcraft/pecot/pull/1146), [#1139](https://github.com/pecotcraft/pecot/issues/1139))
- 開発用の `test-features-eval` は、変わったスキルの `@eval` を 1 度だけ実行し、計画と PR の雛形から eval の記述を外した。 ([#1212](https://github.com/pecotcraft/pecot/pull/1212), [#1209](https://github.com/pecotcraft/pecot/issues/1209))
  c-start は Ready でなくなった Issue にスレッドを立てず、v-evidence はカードのターンの返信に xlsx の情報を記載する。

### ⚠️  Breaking Changes

- 対応するクライアントを Claude Code だけにした。 ([#1141](https://github.com/pecotcraft/pecot/pull/1141), [#1135](https://github.com/pecotcraft/pecot/issues/1135))
  GitHub Copilot CLI 向けの manifest・hooks・エージェントの定義と、マーケットプレイスの登録を削除した。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 4.0.3 (2026-11-29)

### 🩹 Fixes

- 書き込む MCP ツールが、定義書どおりに `destructiveHint` と `idempotentHint` を明示するようにした。 ([#920](https://github.com/pecotcraft/pecot/pull/920), [#806](https://github.com/pecotcraft/pecot/issues/806))
  読むだけのツールは `readOnlyHint: true` だけを返す。ツールの動きは変わらない。

- pecot-tools の CLI のテストに名前の付いた **Allure の step** を書き、 ([#933](https://github.com/pecotcraft/pecot/pull/933), [#838](https://github.com/pecotcraft/pecot/issues/838))
  step の無いテストを `test-cli` で止めるようにした。プラグインの動作は変わらない。

- 開発用の、自分自身と比べていた `node-runtime.ts` の一致のテストを外した。 ([#903](https://github.com/pecotcraft/pecot/pull/903), [#843](https://github.com/pecotcraft/pecot/issues/843))
  コメントを縮め、一致を確かめる場所を書いた。プラグインの動作は変わらない。

- 開発用の、MCP 単体配布のリリースのテストを bats で書き、**Allure の結果** に説明を付けた。プラグインの動作は変わらない。 ([#898](https://github.com/pecotcraft/pecot/pull/898), [#875](https://github.com/pecotcraft/pecot/issues/875))
- 開発用の、bash のテストを bats だけで動かすようにし、`bt_*` の確かめの仕組みを外した。プラグインの動作は変わらない。 ([#919](https://github.com/pecotcraft/pecot/pull/919), [#878](https://github.com/pecotcraft/pecot/issues/878))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 4.0.2 (2026-11-27)

### 🩹 Fixes

- 開発用のテストの **Allure の結果** に、重大度（severity）を付けた。プラグインとライブラリの動作は変わらない。 ([#869](https://github.com/pecotcraft/pecot/pull/869), [#812](https://github.com/pecotcraft/pecot/issues/812))
- 開発用のテストの **Allure の結果** に、テストの層（unit・integration・e2e）を付けた。プラグインとライブラリの動作は変わらない。 ([#870](https://github.com/pecotcraft/pecot/pull/870), [#813](https://github.com/pecotcraft/pecot/issues/813))
- 開発用の bash のテストの一部を bats で書き、**Allure の結果** に説明を付けた。プラグインの動作は変わらない。 ([#881](https://github.com/pecotcraft/pecot/pull/881), [#844](https://github.com/pecotcraft/pecot/issues/844))
- 開発用の依存（**nx 24.0.7・typescript-eslint 8.74.0・vitest 5.1.2** など）を更新した。プラグインとライブラリの動作は変わらない。 ([#856](https://github.com/pecotcraft/pecot/pull/856), [#854](https://github.com/pecotcraft/pecot/issues/854))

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
- `aws_sso_login` の MCP の `destructiveHint` を `true` にした。トークンのキャッシュを上書きするため。 ([#805](https://github.com/pecotcraft/pecot/pull/805), [#785](https://github.com/pecotcraft/pecot/issues/785))
- `node-runtime.ts` のコメントから、無くなった CLI の記述を外した。動作は変わらない。 ([#841](https://github.com/pecotcraft/pecot/pull/841), [#795](https://github.com/pecotcraft/pecot/issues/795))
- 開発用の bash のテストが、確かめ 1 つずつ **Allure の結果** を残すようにした。プラグインの動作は変わらない。 ([#829](https://github.com/pecotcraft/pecot/pull/829), [#810](https://github.com/pecotcraft/pecot/issues/810))
- 開発用のテストが、テストレポートに **何を確認したかの説明** を残す。プラグインの動作は変わらない。 ([#842](https://github.com/pecotcraft/pecot/pull/842), [#815](https://github.com/pecotcraft/pecot/issues/815))
- 開発用のテストが、判定で使った **CLI・MCP・hook の出力** を Allure の添付として残す。プラグインの動作は変わらない。 ([#831](https://github.com/pecotcraft/pecot/pull/831), [#816](https://github.com/pecotcraft/pecot/issues/816))

### ⚠️  Breaking Changes

- MCP は npm の `@pecot/tools-mcp` を npx で起動するようにし、`bin/` と `setup.sh` をなくした。 ([#827](https://github.com/pecotcraft/pecot/pull/827), [#796](https://github.com/pecotcraft/pecot/issues/796))
  `pecot-tools-mcp` は引数を読まずにサーバを起動し、`--version` はなくなった。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 3.1.0 (2026-11-26)

### 🚀 Features

- MCP のすべてのツールが、`tools/list` で表示名（`title`）を返します。 ([#674](https://github.com/pecotcraft/pecot/pull/674), [#643](https://github.com/pecotcraft/pecot/issues/643))

### 🩹 Fixes

- 開発用の vitest の設定が、nx のレーンから動いたときに **Allure の結果** も残すようにした。プラグインの動作は変わらない。 ([#719](https://github.com/pecotcraft/pecot/pull/719), [#693](https://github.com/pecotcraft/pecot/issues/693))
- 開発用のテストの `verifies` が、振る舞いの項目の ID を **Allure のリンクと tag** でも残すようにした。プラグインの動作は変わらない。 ([#727](https://github.com/pecotcraft/pecot/pull/727), [#695](https://github.com/pecotcraft/pecot/issues/695))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 3.0.2 (2026-11-18)

### 🩹 Fixes

- 表を回すテストの題の **`$キー` が読めない形**だと lint が止め、**同じファイルで題が重なる**とテストが止める。 ([#626](https://github.com/pecotcraft/pecot/pull/626), [#606](https://github.com/pecotcraft/pecot/issues/606))
- MCP ツールの出力の型を、ツールごとの**閉じた型**にした。 ([#654](https://github.com/pecotcraft/pecot/pull/654), [#644](https://github.com/pecotcraft/pecot/issues/644))
  pecot-tools は、宣言に無い AWS のキーを外して `warnings` で知らせる。
  `runtime_setup` は、失敗のときに `reason` を返さない。

- S3 のオブジェクトをファイルに書き出す `aws_s3_cp` と `aws_s3api_get_object` を除いた。 ([#665](https://github.com/pecotcraft/pecot/pull/665), [#663](https://github.com/pecotcraft/pecot/issues/663))
  S3 は、`aws_s3_ls` でバケットとオブジェクトの一覧だけを引ける。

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

- MCP ツールの結果を、MCP の仕様の形にした。`ok`・`exitCode`・`data`・`artifacts`・`message` が無くなった。 ([#441](https://github.com/pecotcraft/pecot/pull/441), [#436](https://github.com/pecotcraft/pecot/issues/436))
  ツールごとの項目は `structuredContent` の最上位、成否は `isError`、失敗は `kind` と `detail` で読む。

- MCP ツールの結果から `stderr` が無くなった。失敗のときの秘匿化した awscli の出力は `log` に入る。 ([#435](https://github.com/pecotcraft/pecot/pull/435), [#433](https://github.com/pecotcraft/pecot/issues/433))
  失敗の結果は、失敗の文を `detail` に持つ。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 2.0.0 (2026-11-15)

### 🩹 Fixes

- ツール名の語彙（`aws`・サービスの一覧）を定義書に書き出し、名前の決まりを検証で確かめる。 ([#431](https://github.com/pecotcraft/pecot/pull/431), [#428](https://github.com/pecotcraft/pecot/issues/428))
  ツールの名前と動きは変わらない。

### ⚠️  Breaking Changes

- MCP ツールの結果で、失敗の原因の名前を `category` ではなく `kind` で返す。`category` は無くなった。 ([#429](https://github.com/pecotcraft/pecot/pull/429), [#422](https://github.com/pecotcraft/pecot/issues/422))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 1.1.1 (2026-11-13)

### 🩹 Fixes

- 公開面のテストのいちばん外の `describe` の題が定義書の `name` に無いと、lint が止める。 ([#331](https://github.com/pecotcraft/pecot/pull/331), [#279](https://github.com/pecotcraft/pecot/issues/279))
- MCP 単体配布の組み立て手順を 3 プラグインで共通にし、pecot-visual の依存解決にも取得のタイムアウトと再試行の上限を設ける。 ([#393](https://github.com/pecotcraft/pecot/pull/393), [#352](https://github.com/pecotcraft/pecot/issues/352))
- MCP の単体配布の登録例が、pnpm の `devEngines` を持つリポを cwd にしても起動する。 ([#398](https://github.com/pecotcraft/pecot/pull/398), [#391](https://github.com/pecotcraft/pecot/issues/391))
  登録例はパッケージを位置引数で渡し、`npm_config_package` をサーバの子の npx に残さない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 1.1.0 (2026-11-11)

### 🚀 Features

- pecot-tools の診断行の前置きを `error:` にそろえ、MCP ツールの文言と進捗通知を英語にした。 ([#276](https://github.com/pecotcraft/pecot/pull/276), [#215](https://github.com/pecotcraft/pecot/issues/215))
  3 プラグインの launcher（`bin/`・`setup.sh`）が出す文言も英語にした。


### 🩹 Fixes

- lock の作り直しで推移依存が変わった。 ([#270](https://github.com/pecotcraft/pecot/pull/270), [#247](https://github.com/pecotcraft/pecot/issues/247))
  `@babel/parser` を 7.29.9 から 7.29.13 に更新し、重複した `@typescript-eslint/*` と `parse5` を 1 つの版にまとめた。

- 26 の MCP ツールのインタフェース定義書を `interface/` に置いた。ツールの入力・出力・注釈を変えて書き出し直さないと、CI が止める。 ([#285](https://github.com/pecotcraft/pecot/pull/285), [#249](https://github.com/pecotcraft/pecot/issues/249))
- テストが、確かめる振る舞いの項目の ID を JUnit に書き出す。定義書に無い ID を書いたテストは、CI が止める。 ([#314](https://github.com/pecotcraft/pecot/pull/314), [#256](https://github.com/pecotcraft/pecot/issues/256))
- 古い Node.js で起動した CLI の案内の 2 行目以降が、ほかの診断行と同じ空白 2 つで始まるようにした。 ([#278](https://github.com/pecotcraft/pecot/pull/278), [#275](https://github.com/pecotcraft/pecot/issues/275))
- pecot-visual の MCP ツールの説明文・結果・エラー、slide_lint の規則の文言、CLI の行を英語にする。 ([#269](https://github.com/pecotcraft/pecot/pull/269), [#214](https://github.com/pecotcraft/pecot/issues/214))
  `slide sync` が書く talk-dir の設定のコメントも英語になり、PPTX の変換が 1 回やり直しになる。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 1.0.2 (2026-11-10)

### 🩹 Fixes

- vite の catalog の範囲の確認を、@slidev/cli の宣言との一致ではなく、その範囲に入るかで見るようにした。入る vite の版と配布物の挙動は変わらない。 ([#240](https://github.com/pecotcraft/pecot/pull/240), [#236](https://github.com/pecotcraft/pecot/issues/236))
- nx が undici の修正版を宣言したので、`runtime-workspace.yaml` から **undici の override** を外した。 ([#169](https://github.com/pecotcraft/pecot/pull/169), [#168](https://github.com/pecotcraft/pecot/issues/168))
  lock の作り直しで、推移依存の patch 更新も入った。

- vite の版を、pnpm の catalog の 1 か所で決めるようにした。実行用の依存の lock は catalog の項目を持つ。入る vite の版は変わらない。 ([#196](https://github.com/pecotcraft/pecot/pull/196), [#170](https://github.com/pecotcraft/pecot/issues/170))
  単体配布の `setup` は、配布物の実行時依存の manifest に `catalog:` が残っていると、npm を起動せずに配布物の破損として止まる。

- `commander` を 15.0.0 から 15.1.0 に更新。(#172) ([#224](https://github.com/pecotcraft/pecot/pull/224), [#220](https://github.com/pecotcraft/pecot/issues/220))
- jsdom を 31 に上げた（テスト用の devDependency）。 ([#203](https://github.com/pecotcraft/pecot/pull/203), [#198](https://github.com/pecotcraft/pecot/issues/198))
  lock の作り直しで、推移依存も変わった。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 1.0.1 (2026-11-09)

### 🩹 Fixes

- リリースのブランドの語の確認を外した。 ([#144](https://github.com/pecotcraft/pecot/pull/144), [#66](https://github.com/pecotcraft/pecot/issues/66))
- リポジトリを root の 1 つの pnpm workspace にまとめ、lock を root の 1 つにした。libs/text-rules は workspace: で参照する。 ([#115](https://github.com/pecotcraft/pecot/pull/115), [#113](https://github.com/pecotcraft/pecot/issues/113))
- hook のスクリプトの置き場を変えた参照を直した。 ([#107](https://github.com/pecotcraft/pecot/pull/107), [#64](https://github.com/pecotcraft/pecot/issues/64))
- 違うパッケージマネージャの install を、各 package.json の devEngines.packageManager で止めるようにした。 ([#81](https://github.com/pecotcraft/pecot/pull/81), [#52](https://github.com/pecotcraft/pecot/issues/52))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 1.0.0 (2026-11-04)

pecotcraft/pecot で公開した最初の版。
