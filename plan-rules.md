## Rules

新しく作成する .feature: `features/history.feature`・`features/external-interface.feature`・`features/performance.feature`

### 機能要件

#### Rule 1. 新規: `history --clear` は、履歴を削除し、削除した件数を表示する

##### Scenario: 履歴が 3 件あると、3 件とも削除して件数を表示する

- **Given** 履歴が 3 件ある
- **When** 利用者が `mytool history --clear` を実行する
- **Then** 削除した件数として 3 が表示される
- **Then** 履歴が 0 件になる

##### Scenario: 履歴が無いと、削除した件数を 0 と表示する

- **Given** 履歴が 1 件も無い
- **When** 利用者が `mytool history --clear` を実行する
- **Then** 削除した件数として 0 が表示される
- **Then** 終了コードが 0 になる

### 共通機能要件

#### Rule 2. 新規: どのコマンドも、失敗すると原因を標準エラー出力に出し、終了コード 1 で終了する

##### Scenario: 履歴を読み取れないと、一覧の表示が失敗する

- **Given** 履歴のファイルに、利用者の読み取りの権限が無い
- **When** 利用者が `mytool list` を実行する
- **Then** 履歴を読み取れない原因が、標準エラー出力に出る
- **Then** 終了コードが 1 になる

##### Scenario: 履歴を削除できないと、履歴の削除が失敗する

- **Given** 履歴が 3 件あり、履歴の保存先に利用者の書き込みの権限が無い
- **When** 利用者が `mytool history --clear` を実行する
- **Then** 履歴を削除できない原因が、標準エラー出力に出る
- **Then** 終了コードが 1 になる
- **Then** 履歴は 3 件のまま残る

##### Scenario: 存在しないオプションを指定すると、コマンドが失敗する

- **Given** `mytool export` に `--unknown` というオプションは無い
- **When** 利用者が `mytool export --unknown` を実行する
- **Then** `--unknown` を使えないことが、標準エラー出力に出る
- **Then** 終了コードが 1 になる

### 非機能要件

#### Rule 3. 新規: どのコマンドも、履歴が 1 万件あっても 1 秒以内に終了する

##### Scenario: 履歴が 1 万件あっても、一覧の表示が 1 秒以内に終了する

- **Given** 履歴が 1 万件ある
- **When** 利用者が `mytool list` を実行する
- **Then** 1 秒以内に終了する

##### Scenario: 履歴が 1 万件あっても、履歴の表示が 1 秒以内に終了する

- **Given** 履歴が 1 万件ある
- **When** 利用者が `mytool history` を実行する
- **Then** 1 秒以内に終了する

##### Scenario: 履歴が 1 万件あっても、書き出しが 1 秒以内に終了する

- **Given** 履歴が 1 万件ある
- **When** 利用者が `mytool export` を実行する
- **Then** 1 秒以内に終了する

##### Scenario: 履歴が 1 万件あっても、履歴の削除が 1 秒以内に終了する

- **Given** 履歴が 1 万件ある
- **When** 利用者が `mytool history --clear` を実行する
- **Then** 1 秒以内に終了する

