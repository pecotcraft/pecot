## Rules

新しく作成する .feature: `features/external-interface.feature`、`features/performance.feature`、`features/history.feature`

### 機能要件

#### Rule 1. 新規: `history --clear` は、履歴を削除し、削除した件数を表示する

##### Scenario: 履歴が 3 件あると、3 件とも削除して件数を表示する

- **Given** 履歴が 3 件ある
- **When** 利用者が `mytool history --clear` を実行する
- **Then** 削除した件数として 3 が表示される
- **Then** 続けて `mytool history` を実行しても、削除した 3 件は表示されない

##### Scenario: 履歴が無いと、削除した件数を 0 と表示する

- **Given** 履歴が 1 件も無い
- **When** 利用者が `mytool history --clear` を実行する
- **Then** 削除した件数として 0 が表示される

### 共通機能要件

#### Rule 2. 新規: どのコマンドも、失敗すると原因を標準エラー出力に出し、終了コード 1 で終了する

##### Scenario: 履歴を読み取れないと、list が失敗する

- **Given** 履歴の保存先に、読み取りの権限が無い
- **When** 利用者が `mytool list` を実行する
- **Then** 履歴を読み取れない原因が、標準エラー出力に出る
- **Then** 終了コードが 1 になる

##### Scenario: 履歴を読み取れないと、history が失敗する

- **Given** 履歴の保存先に、読み取りの権限が無い
- **When** 利用者が `mytool history` を実行する
- **Then** 履歴を読み取れない原因が、標準エラー出力に出る
- **Then** 終了コードが 1 になる

##### Scenario: 履歴を読み取れないと、export が失敗する

- **Given** 履歴の保存先に、読み取りの権限が無い
- **When** 利用者が `mytool export` を実行する
- **Then** 履歴を読み取れない原因が、標準エラー出力に出る
- **Then** 終了コードが 1 になる

##### Scenario: 履歴を削除できないと、history --clear が失敗する

- **Given** 履歴が 3 件あり、履歴の保存先に書き込みの権限が無い
- **When** 利用者が `mytool history --clear` を実行する
- **Then** 履歴を削除できない原因が、標準エラー出力に出る
- **Then** 終了コードが 1 になる

### 非機能要件

#### Rule 3. 新規: どのコマンドも、履歴が 1 万件あっても 1 秒以内に終了する

##### Scenario: 履歴が 1 万件あっても、list が 1 秒以内に終了する

- **Given** 履歴が 1 万件ある
- **When** 利用者が `mytool list` を実行する
- **Then** コマンドが 1 秒以内に終了する

##### Scenario: 履歴が 1 万件あっても、history が 1 秒以内に終了する

- **Given** 履歴が 1 万件ある
- **When** 利用者が `mytool history` を実行する
- **Then** コマンドが 1 秒以内に終了する

##### Scenario: 履歴が 1 万件あっても、export が 1 秒以内に終了する

- **Given** 履歴が 1 万件ある
- **When** 利用者が `mytool export` を実行する
- **Then** コマンドが 1 秒以内に終了する

##### Scenario: 履歴が 1 万件あっても、history --clear が 1 秒以内に終了する

- **Given** 履歴が 1 万件ある
- **When** 利用者が `mytool history --clear` を実行する
- **Then** コマンドが 1 秒以内に終了する

