Feature: action の共通ルール

  @PA-ACTION-COMMON-001
  Rule: pecot の action は、利用者の設定か入力の誤りによって失敗すると、step を失敗にし、原因を `error:` から始まる行としてログに出力する

    @component-integration @PA-ACTION-COMMON-001-001
    Scenario: 入力の値が誤っていると、処理を実行せずに step を失敗にし、誤りのある項目の名前をログに出力する
      Given 利用者のワークフローは、session-finish に、誤った値の入力を指定している
      When そのワークフローが、session-finish を実行する
      Then session-finish の step は失敗する
      And ログに、`error: invalid input:` から始まる行が出力される
      And ログに、誤りのある項目の名前 `dry_run` が出力される
      And GitHub は、要求を受信しない

    @component-integration @PA-ACTION-COMMON-001-002
    Scenario: 操作の引数が JSON でないと、エラーの行をログに出力し、step を失敗にする
      Given 利用者のリポに、GitHub の操作のワークフローがある
      When スキルが、JSON でない引数で、Issue のブランチを作成する
      Then 操作の結果は、失敗になる
      And ログに `error: params is not JSON` が出力される
      And github-ops の step は失敗する

  @PA-ACTION-COMMON-002
  Rule: pecot の action は、ワークフローを実行している GitHub への要求を、環境変数 `GITHUB_API_URL` と `GITHUB_GRAPHQL_URL` の URL に送信する

    @system @PA-ACTION-COMMON-002-001
    Scenario: GHE.com のリポで Issue のブランチを作成すると、`https://api.octocorp.ghe.com` に要求を送信し、ブランチを作成する
      Given GHE.com のリポに、GitHub の操作のワークフローがある
      And そのリポに、紐づくブランチの無い Issue がある
      And 環境変数 `GITHUB_API_URL` に、`https://api.octocorp.ghe.com` が設定されている
      And 環境変数 `GITHUB_GRAPHQL_URL` に、`https://api.octocorp.ghe.com/graphql` が設定されている
      When スキルが、Issue のブランチを作成する
      Then 指定した名前のブランチが作成される
      And 作成されたブランチが、Issue に紐づく
      And REST API の要求が、すべて `https://api.octocorp.ghe.com` に届く
      And GraphQL API の要求が、すべて `https://api.octocorp.ghe.com/graphql` に届く

    @system @PA-ACTION-COMMON-002-002
    Scenario: GHE.com のリポで自動レビューが失敗すると、GHE.com の PR に `Review stopped` のコメントを投稿する
      Given GHE.com のリポのワークフローが、自動レビューの後に review-finish を実行する
      And 環境変数 `GITHUB_API_URL` に、`https://api.octocorp.ghe.com` が設定されている
      And モデルの認証の設定が登録されていない
      When 利用者が、PR を作成する
      Then 見出しが `Review stopped` で始まるコメントが、PR に投稿される
      And すべての要求が、`https://api.octocorp.ghe.com` に届く

    @system @PA-ACTION-COMMON-002-003
    Scenario: GHE.com のリポでボードを同期すると、`https://api.octocorp.ghe.com` に要求を送信する
      Given GHE.com のリポに、ボードの同期のワークフローがある
      And そのリポのプロジェクトの設定が、GHE.com のボードを指定している
      And 環境変数 `GITHUB_API_URL` に、`https://api.octocorp.ghe.com` が設定されている
      And 環境変数 `GITHUB_GRAPHQL_URL` に、`https://api.octocorp.ghe.com/graphql` が設定されている
      When 利用者が、ボードの同期を手動で開始する
      Then REST API の要求が、すべて `https://api.octocorp.ghe.com` に届く
      And GraphQL API の要求が、すべて `https://api.octocorp.ghe.com/graphql` に届く

  @PA-ACTION-COMMON-003
  Rule: pecot の action は、PR への画像の添付の要求を除き、GitHub への変更の要求の間隔を、1 秒以上にする

    @system @PA-ACTION-COMMON-003-001
    Scenario: 1 件の Issue の列と Status を変更すると、GitHub が受信する 2 件の変更の要求の間隔が、1 秒以上になる
      Given ボードの Ready の列に、Issue #1 がある
      And #1 は、#5 を前提としている
      And #5 は、マージされた PR の無いまま閉じられている
      And #1 に、ブランチと PR は無い
      When 利用者が、ボードの同期を手動で開始する
      Then GitHub が、#1 の列と Status を変更する 2 件の要求を受信する
      And 2 件の要求の間隔が、1 秒以上になる

    @system @PA-ACTION-COMMON-003-002
    Scenario: Archived のカードが 22 件あると、GitHub が受信する 2 件の削除の要求の間隔が、1 秒以上になる
      Given ボードの Archived の列に、カードが 22 件ある
      When 利用者が、ボードの同期を手動で開始する
      Then GitHub が、カードの削除の要求を 2 件受信する
      And 2 件の要求の間隔が、1 秒以上になる

    @system @PA-ACTION-COMMON-003-003
    Scenario: Issue #12 と #14 を閉じる PR をマージすると、GitHub が受信する 2 件の Issue を閉じる要求の間隔が、1 秒以上になる
      Given 利用者のリポに、ボードの同期のワークフローがある
      And 既定のブランチでないブランチへの PR がある
      And その PR の本文に、#12 と #14 を閉じるキーワードがある
      And Issue #12 と #14 が開いている
      When 利用者が、その PR をマージする
      Then GitHub が、#12 と #14 を閉じる要求を受信する
      And 2 件の要求の間隔が、1 秒以上になる

    @system @PA-ACTION-COMMON-003-004
    Scenario: 判断が必要な Dependabot の PR があると、GitHub が受信する、Tracker の作成とボードの変更の 3 件の要求の間隔が、1 秒以上になる
      Given リポに、判断が必要な Dependabot の PR がある
      And そのリポに、Dependabot の PR の Tracker は無い
      When 利用者のワークフローが、Dependabot の PR の一覧を Tracker に反映する
      Then GitHub が、Tracker の作成・ボードへの追加・ボードの列の変更の要求を受信する
      And 3 件の要求の間隔が、どれも 1 秒以上になる

    @system @PA-ACTION-COMMON-003-005
    Scenario: ボードに 2 つの欄を作成すると、GitHub が受信する 2 件の作成の要求の間隔が、1 秒以上になる
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And ボードに、作成する 2 つの欄が無い
      When スキルが、ボードに 2 つの欄を作成する
      Then GitHub が、欄の作成の要求を 2 件受信する
      And 2 件の要求の間隔が、1 秒以上になる

    @system @PA-ACTION-COMMON-003-006
    Scenario: 導入の設定を診断すると、GitHub が受信する、トークンの発行と失効の要求の間隔が、1 秒以上になる
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      When スキルが、導入の設定を診断する
      Then GitHub が、トークンの発行と失効の要求を受信する
      And 2 件の要求の間隔が、1 秒以上になる

    @system @PA-ACTION-COMMON-003-007
    Scenario: Markdown のファイルを 2 件描画すると、GitHub が受信する描画の要求の間隔が、1 秒以上になる
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、2 件の Markdown のファイルを含む一時ブランチがある
      When スキルが、Markdown を描画する
      Then GitHub が、描画の要求を 2 件受信する
      And 2 件の要求の間隔が、1 秒以上になる

    @system @PA-ACTION-COMMON-003-008
    Scenario: PR に画像を添付すると、添付の完了とブランチの削除の要求の間隔が、1 秒以上になる
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、画像を含む一時ブランチがある
      When スキルが、PR に画像を添付する
      Then GitHub が、画像の添付の完了の後に、一時ブランチの削除の要求を受信する
      And 添付の完了から削除の要求までの間隔が、1 秒以上になる

    @system @PA-ACTION-COMMON-003-009
    Scenario: GitHub がカードの変更の要求に「Something went wrong」のエラーを 1 回返すと、変更の要求と再送の要求の間隔が、1 秒以上になる
      Given ボードの Blocked の列に、前提・ブランチ・PR の無い Issue がある
      And GitHub が、カードの変更の 1 回目の要求にだけ、「Something went wrong while executing your query」のエラーを返す
      When 利用者が、ボードの同期を手動で開始する
      Then GitHub が、カードの変更の要求と、再送の要求を受信する
      And 2 件の要求の間隔が、1 秒以上になる

  @PA-ACTION-COMMON-004
  Rule: pecot の action は、GitHub への要求を順番に送信する

    @system @PA-ACTION-COMMON-004-001
    Scenario: 前提を待つ Issue が 3 件あると、GitHub が、board-sync の各要求を、前の要求への応答の後に受信する
      Given ボードの Blocked の列に、Issue #1・#2・#3 がある
      And #1・#2・#3 は、着手されていない Issue を前提としている
      When 利用者が、ボードの同期を手動で開始する
      Then GitHub が、#1・#2・#3 の前提の読み取りの要求を受信する
      And GitHub が、各要求を、前の要求への応答の後に受信する

    @system @PA-ACTION-COMMON-004-002
    Scenario: マージされた PR の Issue を待つ Issue が 3 件あると、GitHub が、session-finish の各要求を、前の要求への応答の後に受信する
      Given ボードの Blocked の列に、Issue #13・#14・#15 がある
      And #13・#14・#15 は、#12 を前提としている
      And Issue #12・#13・#14・#15 が開いている
      And #13・#14・#15 に、ブランチと PR は無い
      And 既定のブランチへの、#12 を閉じる PR がある
      And 利用者のワークフローは、PR がマージされると session-finish を実行する
      When 利用者が、その PR をマージする
      Then GitHub が、#13・#14・#15 のカードと前提の読み取りの要求を受信する
      And GitHub が、各要求を、前の要求への応答の後に受信する

    @system @PA-ACTION-COMMON-004-003
    Scenario: Organization のリポで導入の設定を診断すると、GitHub が、github-ops の各要求を、前の要求への応答の後に受信する
      Given Organization のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      When スキルが、導入の設定を診断する
      Then GitHub が、リポと Organization の、secret と変数の名前の読み取りの要求を受信する
      And GitHub が、各要求を、前の要求への応答の後に受信する

    @system @PA-ACTION-COMMON-004-004
    Scenario: GitHub の Issue の機能の変更を Tracker に反映すると、GitHub が、tracker-sync の各要求を、前の要求への応答の後に受信する
      Given リポに、GitHub の Issue の機能の一覧がある
      When 利用者のワークフローが、GitHub の Issue の機能の変更を Tracker に反映する
      Then GitHub が、GraphQL API のスキーマと REST API の定義の取得の要求を受信する
      And GitHub が、各要求を、前の要求への応答の後に受信する

  @PA-ACTION-COMMON-005
  Rule: pecot の action は、もし GitHub がレート制限エラーを返したなら、残りの要求を送信せず、step を失敗にする

    @system @PA-ACTION-COMMON-005-001
    Scenario: GitHub が Dependabot alert の取得に「API rate limit exceeded」のエラーを返すと、ほかの alert を取得せずに、リリースの前の確認は失敗する
      Given GitHub が、Dependabot alert の一覧の取得を「API rate limit exceeded」のエラーで拒否する
      When リリースのワークフローが、残っている alert を確認する
      Then GitHub が、Dependabot alert の一覧の取得の要求の後に、ほかの要求を受信しない
      And `release-check` の step は失敗する

    @system @PA-ACTION-COMMON-005-002
    Scenario: GitHub がコメントした人の権限の取得に「You have exceeded a secondary rate limit」のエラーを返すと、コメントを投稿せずに、レビューの終了の処理は失敗する
      Given 指摘の一覧が投稿されていない PR がある
      And GitHub が、レビューを依頼した人の権限の取得を「You have exceeded a secondary rate limit」のエラーで拒否する
      When 自動レビューが、指摘の一覧を投稿せずに終了する
      Then GitHub が、権限の取得の要求の後に、ほかの要求を受信しない
      And `review-finish` の step は失敗する

    @system @PA-ACTION-COMMON-005-003
    Scenario: GitHub が #4 のカードの変更に「API rate limit exceeded」のエラーを返すと、#6 のカードの変更の要求を送信せずに、step は失敗する
      Given ボードの Blocked の列に、Issue #4 と #6 がある
      And #4 と #6 に、前提・ブランチ・PR は無い
      And GitHub が、#4 のカードの変更を「API rate limit exceeded」のエラーで拒否する
      When 利用者が、ボードの同期を手動で開始する
      Then GitHub が、#4 のカードの変更の要求の後に、ほかの要求を受信しない
      And #4 と #6 は、Blocked の列に残る
      And board-sync の step は失敗する

    @system @PA-ACTION-COMMON-005-004
    Scenario: GitHub が #4 の前提の読み取りに「API rate limit exceeded」のエラーを返すと、残りの要求を送信せずに、step は失敗する
      Given ボードの Blocked の列に、Issue #4 と #6 がある
      And GitHub が、#4 の前提の読み取りを「API rate limit exceeded」のエラーで拒否する
      When 利用者が、ボードの同期を手動で開始する
      Then GitHub が、#4 の前提の読み取りの要求の後に、ほかの要求を受信しない
      And board-sync の step は失敗する

    @system @PA-ACTION-COMMON-005-005
    Scenario: GitHub がカードの削除に「You have exceeded a secondary rate limit」のエラーを返すと、残りのカードの削除の要求を送信せずに、step は失敗する
      Given ボードの Archived の列に、カードが 22 件ある
      And GitHub が、カードの削除を「You have exceeded a secondary rate limit」のエラーで拒否する
      When 利用者が、ボードの同期を手動で開始する
      Then GitHub が、カードの削除の要求を 1 件だけ受信する
      And GitHub が、カードの削除の要求の後に、ほかの要求を受信しない
      And board-sync の step は失敗する

    @system @PA-ACTION-COMMON-005-006
    Scenario: GitHub が #12 を閉じる要求に「You have exceeded a secondary rate limit」のエラーを返すと、#14 を閉じる要求を送信せずに、step は失敗する
      Given 利用者のリポに、ボードの同期のワークフローがある
      And 既定のブランチでないブランチへの PR がある
      And その PR の本文に、#12 と #14 を閉じるキーワードがある
      And Issue #12 と #14 が開いている
      And GitHub が、#12 を閉じる要求を「You have exceeded a secondary rate limit」のエラーで拒否する
      When 利用者が、その PR をマージする
      Then GitHub が、#12 を閉じる要求の後に、ほかの要求を受信しない
      And #12 と #14 は開いたまま残る
      And session-finish の step は失敗する

    @system @PA-ACTION-COMMON-005-007
    Scenario: GitHub が Dependabot alert の取得に「API rate limit exceeded」のエラーを返すと、code scanning alert を取得せず、step は失敗する
      Given GitHub が、Dependabot alert の一覧の取得を「API rate limit exceeded」のエラーで拒否する
      When 利用者のワークフローが、セキュリティの alert の一覧を Tracker に反映する
      Then GitHub が、Dependabot alert の一覧の取得の要求の後に、ほかの要求を受信しない
      And tracker-sync の step は失敗する

    @system @PA-ACTION-COMMON-005-008
    Scenario: GitHub が Tracker の本文の更新に「You have exceeded a secondary rate limit」のエラーを返すと、ボードへ追加せず、step は失敗する
      Given リポに、セキュリティの alert の Tracker がある
      And その Tracker に記載されていない Dependabot alert がある
      And GitHub が、Tracker の本文の更新を「You have exceeded a secondary rate limit」のエラーで拒否する
      When 利用者のワークフローが、セキュリティの alert の一覧を Tracker に反映する
      Then GitHub が、Tracker の本文の更新の要求の後に、ほかの要求を受信しない
      And tracker-sync の step は失敗する

    @system @PA-ACTION-COMMON-005-009
    Scenario: GitHub が添付する画像の取得に「API rate limit exceeded」のエラーを返すと、一時ブランチを削除せずに、step は失敗する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、画像を含む一時ブランチがある
      And GitHub が、画像の取得を「API rate limit exceeded」のエラーで拒否する
      When スキルが、PR に画像を添付する
      Then GitHub が、画像の取得の要求の後に、ほかの要求を受信しない
      And 一時ブランチは、リポに残る
      And github-ops の step は失敗する

    @system @PA-ACTION-COMMON-005-010
    Scenario: GitHub が PR への画像の添付に「API rate limit exceeded」のエラーを返すと、一時ブランチを削除せずに、step は失敗する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、画像を含む一時ブランチがある
      And GitHub が、PR への画像の添付を「API rate limit exceeded」のエラーで拒否する
      When スキルが、PR に画像を添付する
      Then GitHub が、画像の添付の要求の後に、ほかの要求を受信しない
      And 一時ブランチは、リポに残る
      And github-ops の step は失敗する

    @system @PA-ACTION-COMMON-005-011
    Scenario: GitHub が secret の名前の取得に「API rate limit exceeded」のエラーを返すと、発行したトークンを失効させずに、導入の設定の診断は失敗する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      And GitHub が、secret の名前の取得を「API rate limit exceeded」のエラーで拒否する
      When スキルが、導入の設定を診断する
      Then GitHub が、secret の名前の取得の要求の後に、ほかの要求を受信しない
      And github-ops の step は失敗する

  @PA-ACTION-COMMON-006
  Rule: pecot の action は、もしレート制限が原因で要求の送信を停止したなら、停止の原因と、再実行できる時刻をログに出力する

    @system @PA-ACTION-COMMON-006-001
    Scenario: secret scanning の alert の取得へのエラーの応答に、解除の時刻 2026-12-31T01:00:00Z があると、その時刻を、再実行できる時刻に出力する
      Given GitHub が、secret scanning の alert の一覧の取得を「API rate limit exceeded」のエラーで拒否する
      And エラーの応答のレート制限の残りが 0 になっている
      And エラーの応答のレート制限の解除の時刻が 2026-12-31T01:00:00Z になっている
      When リリースのワークフローが、残っている alert を確認する
      Then ログに、`error: GitHub API rate limit reached` から始まる行が出力される
      And その行に、`re-run this job after 2026-12-31T01:00:00Z` が含まれる

    @system @PA-ACTION-COMMON-006-002
    Scenario: レート制限の残りが 0 で、解除の時刻が 2026-12-31T01:00:00Z だと、再実行できる時刻に 2026-12-31T01:00:00Z を出力する
      Given GitHub のレート制限の残りが 0 になっている
      And そのレート制限の解除の時刻が 2026-12-31T01:00:00Z になっている
      When 利用者が、ボードの同期を手動で開始する
      Then ログに、`error: GitHub API rate limit reached` から始まる行が出力される
      And その行に、`the remaining requests were not sent` が含まれる
      And その行に、`re-run this job after 2026-12-31T01:00:00Z` が含まれる

    @system @PA-ACTION-COMMON-006-003
    Scenario: エラーの応答のレート制限の残りが 0 だと、応答にある解除の時刻を、再実行できる時刻に出力する
      Given ボードの Blocked の列に、前提・ブランチ・PR の無い Issue がある
      And GitHub が、カードの変更を「API rate limit exceeded」のエラーで拒否する
      And エラーの応答のレート制限の残りが 0 になっている
      And エラーの応答のレート制限の解除の時刻が 2026-12-31T01:00:00Z になっている
      When 利用者が、ボードの同期を手動で開始する
      Then ログに、`error: GitHub API rate limit reached` から始まる行が出力される
      And その行に、`the remaining requests were not sent` が含まれる
      And その行に、`re-run this job after 2026-12-31T01:00:00Z` が含まれる

    @system @PA-ACTION-COMMON-006-004
    Scenario: エラーの応答が 120 秒の待機を指示すると、エラーを受信した時刻の 120 秒後を、再実行できる時刻に出力する
      Given ボードの Blocked の列に、前提・ブランチ・PR の無い Issue がある
      And GitHub が、カードの変更を「You have exceeded a secondary rate limit」のエラーで拒否する
      And エラーの応答が、120 秒の待機を指示している
      When 利用者が、ボードの同期を手動で開始する
      Then ログに、`error: GitHub API rate limit reached` から始まる行が出力される
      And その行の時刻が、エラーを受信した時刻の 120 秒後になる

    @system @PA-ACTION-COMMON-006-005
    Scenario: エラーの応答に待機の指示が無く、レート制限の残りが 4000 だと、エラーを受信した時刻の 60 秒後を、再実行できる時刻に出力する
      Given ボードの Blocked の列に、前提・ブランチ・PR の無い Issue がある
      And GitHub が、カードの変更を「You have exceeded a secondary rate limit」のエラーで拒否する
      And エラーの応答に、待機の指示が無い
      And エラーの応答のレート制限の残りが 4000 になっている
      And エラーの応答のレート制限の解除の時刻が、エラーを受信した時刻の 30 分後になっている
      When 利用者が、ボードの同期を手動で開始する
      Then ログに、`error: GitHub API rate limit reached` から始まる行が出力される
      And その行の時刻が、エラーを受信した時刻の 60 秒後になる

    @system @PA-ACTION-COMMON-006-006
    Scenario: Issue を閉じる要求へのエラーの応答が 120 秒の待機を指示すると、再実行できる時刻と、job の再実行の案内を出力する
      Given 利用者のリポに、ボードの同期のワークフローがある
      And 既定のブランチでないブランチへの PR がある
      And その PR の本文に、#12 を閉じるキーワードがある
      And Issue #12 が開いている
      And GitHub が、#12 を閉じる要求を「You have exceeded a secondary rate limit」のエラーで拒否する
      And エラーの応答が、120 秒の待機を指示している
      When 利用者が、その PR をマージする
      Then ログに、`error: GitHub API rate limit reached` から始まる行が出力される
      And その行に、`re-run this job after` が含まれる
      And その行の時刻が、エラーを受信した時刻の 120 秒後になる

    @system @PA-ACTION-COMMON-006-007
    Scenario: Dependabot alert の一覧の取得へのエラーの応答に、解除の時刻 2026-12-31T01:00:00Z があると、その時刻を、再実行できる時刻に出力する
      Given GitHub が、Dependabot alert の一覧の取得を「API rate limit exceeded」のエラーで拒否する
      And エラーの応答のレート制限の残りが 0 になっている
      And エラーの応答のレート制限の解除の時刻が 2026-12-31T01:00:00Z になっている
      When 利用者のワークフローが、セキュリティの alert の一覧を Tracker に反映する
      Then ログに、`error: GitHub API rate limit reached` から始まる行が出力される
      And その行に、`the remaining requests were not sent` が含まれる
      And その行に、`re-run this job after 2026-12-31T01:00:00Z` が含まれる

    @system @PA-ACTION-COMMON-006-008
    Scenario: Issue のブランチの作成へのエラーの応答が 120 秒の待機を指示すると、エラーを受信した時刻の 120 秒後を、再実行できる時刻に出力する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、紐づくブランチの無い Issue がある
      And GitHub が、ブランチの作成を「You have exceeded a secondary rate limit」のエラーで拒否する
      And エラーの応答が、120 秒の待機を指示している
      When スキルが、Issue のブランチを作成する
      Then ログに、`error: GitHub API rate limit reached` から始まる行が出力される
      And その行の時刻が、エラーを受信した時刻の 120 秒後になる

    @system @PA-ACTION-COMMON-006-009
    Scenario: 画像の添付へのエラーの応答が 120 秒の待機を指示すると、エラーを受信した時刻の 120 秒後を、再実行できる時刻に出力する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、画像を含む一時ブランチがある
      And GitHub が、PR への画像の添付をレート制限のエラーで拒否する
      And エラーの応答が、120 秒の待機を指示している
      When スキルが、PR に画像を添付する
      Then ログに、`error: GitHub API rate limit reached` から始まる行が出力される
      And その行の時刻が、エラーを受信した時刻の 120 秒後になる

    @system @PA-ACTION-COMMON-006-010
    Scenario: 画像の添付へのエラーの応答が待機を指示しないと、エラーを受信した時刻の 1 時間後を、再実行できる時刻に出力する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、画像を含む一時ブランチがある
      And GitHub が、PR への画像の添付を「API rate limit exceeded」のエラーで拒否する
      And エラーの応答に、待機の指示が無い
      When スキルが、PR に画像を添付する
      Then ログに、`error: GitHub API rate limit reached` から始まる行が出力される
      And その行の時刻が、エラーを受信した時刻の 1 時間後になる

  @PA-ACTION-COMMON-007
  Rule: pecot の action は、もし GitHub の API のレート制限の残りが 0 なら、ほかの要求を送信せずに、step を失敗にする

    @system @PA-ACTION-COMMON-007-001
    Scenario: REST API のレート制限の残りが 0 だと、PR を読み取らずに、レビューの終了の処理は失敗する
      Given 指摘の一覧が投稿されていない PR がある
      And GitHub の REST API のレート制限の残りが 0 になっている
      When 自動レビューが、指摘の一覧を投稿せずに終了する
      Then GitHub が、レート制限の残りの取得の要求の後に、ほかの要求を受信しない
      And `review-finish` の step は失敗する

    @system @PA-ACTION-COMMON-007-002
    Scenario: GraphQL API のレート制限の残りが 0 だと、ボードを読み取らずに、step は失敗する
      Given GitHub の GraphQL API のレート制限の残りが 0 になっている
      When 利用者が、ボードの同期を手動で開始する
      Then ボードは読み取られない
      And board-sync の step は失敗する

    @system @PA-ACTION-COMMON-007-003
    Scenario: REST API のレート制限の残りが 0 だと、alert の一覧を取得せずに、tracker-sync の step は失敗する
      Given GitHub の REST API のレート制限の残りが 0 になっている
      When 利用者のワークフローが、セキュリティの alert の一覧を Tracker に反映する
      Then GitHub が、レート制限の残りの取得の要求の後に、ほかの要求を受信しない
      And tracker-sync の step は失敗する

    @system @PA-ACTION-COMMON-007-004
    Scenario: GraphQL API のレート制限の残りが 0 だと、Issue のブランチを作成せずに、github-ops の step は失敗する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、紐づくブランチの無い Issue がある
      And GitHub の GraphQL API のレート制限の残りが 0 になっている
      When スキルが、Issue のブランチを作成する
      Then Issue のブランチは作成されない
      And github-ops の step は失敗する

    @system @PA-ACTION-COMMON-007-005
    Scenario: 画像の添付用の PAT のレート制限の残りが 0 だと、画像を添付せずに、github-ops の step は失敗する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、画像を含む一時ブランチがある
      And 画像の添付用の PAT のレート制限の残りが 0 になっている
      When スキルが、PR に画像を添付する
      Then 画像は、PR の本文に表示されない
      And 一時ブランチは、リポに残る
      And github-ops の step は失敗する

  @PA-ACTION-COMMON-008
  Rule: pecot の action は、もし GitHub の一時的なエラーか接続の失敗で要求が失敗したなら、同じ要求を最大 3 回再送する

    @system @PA-ACTION-COMMON-008-001
    Scenario: GitHub がスタックの登録に 500 のエラーを 1 回返すと、登録の要求を再送し、PR をスタックに追加する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、親の PR と、親の PR のブランチをマージ先にした子の PR がある
      And GitHub が、スタックの登録の 1 回目の要求だけを、500 のエラーで拒否する
      When スキルが、子の PR を親の PR のスタックに登録する
      Then 子の PR が、親の PR のスタックに表示される
      And github-ops の step は成功する

    @system @PA-ACTION-COMMON-008-002
    Scenario: GitHub が code scanning の alert の取得に 502 のエラーを 1 回返すと、取得の要求を再送し、リリースの前の確認は成功する
      Given リポジトリに、open の alert が無い
      And GitHub が、code scanning の alert の一覧の 1 回目の要求にだけ、502 のエラーを返す
      When リリースのワークフローが、残っている alert を確認する
      Then `release-check` の step は成功する

    @system @PA-ACTION-COMMON-008-003
    Scenario: GitHub がカードの変更の要求に「Something went wrong」のエラーを 1 回返すと、要求を再送し、カードを Ready の列に移動する
      Given ボードの Blocked の列に、前提・ブランチ・PR の無い Issue がある
      And GitHub が、カードの変更の 1 回目の要求にだけ、「Something went wrong while executing your query」のエラーを返す
      When 利用者が、ボードの同期を手動で開始する
      Then その Issue が、Ready の列に移動する
      And ボードの同期は成功する

    @system @PA-ACTION-COMMON-008-004
    Scenario: GitHub がカードの一覧の要求に 502 のエラーを 1 回返すと、一覧の要求を再送し、カードを Ready の列に移動する
      Given ボードの Blocked の列に、前提・ブランチ・PR の無い Issue がある
      And GitHub が、カードの一覧の 1 回目の要求にだけ、502 のエラーを返す
      When 利用者が、ボードの同期を手動で開始する
      Then その Issue が、Ready の列に移動する
      And ボードの同期は成功する

    @system @PA-ACTION-COMMON-008-005
    Scenario: GitHub がカードの変更の要求に応答せず、接続を 1 回切断すると、要求を再送し、カードを Ready の列に移動する
      Given ボードの Blocked の列に、前提・ブランチ・PR の無い Issue がある
      And GitHub が、カードの変更の 1 回目の要求にだけ応答せず、接続を切断する
      When 利用者が、ボードの同期を手動で開始する
      Then その Issue が、Ready の列に移動する
      And ボードの同期は成功する

    @system @PA-ACTION-COMMON-008-006
    Scenario: GitHub がカードの変更のすべての要求に「Something went wrong」のエラーを返すと、要求を 3 回再送し、エラーの内容を出力する
      Given ボードの Blocked の列に、Issue #4 がある
      And #4 に、前提・ブランチ・PR は無い
      And GitHub が、#4 のカードの変更を「Something went wrong while executing your query」のエラーで拒否する
      When 利用者が、ボードの同期を手動で開始する
      Then GitHub が、カードの変更の要求を 4 回受信する
      And ログに、`warning: could not move #4:` から始まる行が出力される
      And その行に、「Something went wrong while executing your query」が含まれる
      And #4 は、Blocked の列に残る
      And ボードの同期は失敗する

  @PA-ACTION-COMMON-009
  Rule: pecot の action は、もし GitHub が変更を完了した後に一時的なエラーを返したなら、同じ変更を重複させない

    @system @PA-ACTION-COMMON-009-001
    Scenario: GitHub がボードの欄「優先度」を作成した後に 500 のエラーを返すと、欄を 1 つだけ作成し、操作は成功する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub が、ボードに欄「優先度」を作成した後に、500 のエラーを返す
      When スキルが、ボードに欄「優先度」を追加する
      Then ボードに、欄「優先度」が 1 つだけ表示される
      And github-ops の step は成功する

    @system @PA-ACTION-COMMON-009-002
    Scenario: GitHub がビュー「進行」を作成した後に 500 のエラーを返すと、ビューを 1 つだけ作成し、操作は成功する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub が、ボードにビュー「進行」を作成した後に、500 のエラーを返す
      When スキルが、ボードにビュー「進行」を追加する
      Then ボードに、ビュー「進行」が 1 つだけ表示される
      And github-ops の step は成功する

    @system @PA-ACTION-COMMON-009-003
    Scenario: GitHub がスタックを作成した後に 500 のエラーを返すと、スタックを 1 つだけ作成し、操作は成功する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、スタックの無い親の PR と、親の PR のブランチをマージ先にした子の PR がある
      And GitHub が、2 つの PR のスタックを作成した後に、500 のエラーを返す
      When スキルが、子の PR を親の PR のスタックに登録する
      Then 2 つの PR が、1 つのスタックだけに表示される
      And github-ops の step は成功する

    @system @PA-ACTION-COMMON-009-004
    Scenario: GitHub がレビューの停止のコメントを投稿した後に 502 のエラーを返すと、コメントを 1 件だけ投稿し、レビューの終了の処理は成功する
      Given 指摘の一覧が投稿されていない PR がある
      And GitHub が、PR にコメントを投稿した後に、502 のエラーを返す
      When 自動レビューが、指摘の一覧を投稿せずに終了する
      Then 「自動レビューが指摘の一覧を投稿せずに終了しました」というコメントが、PR に 1 件だけ表示される
      And `review-finish` の step は成功する

  @PA-ACTION-COMMON-010
  Rule: pecot の action は、ワークフローの `uses:` で `packages/pecot-actions/<処理>` を指定されると、処理を実行する

    @system @PA-ACTION-COMMON-010-001
    Scenario: `packages/pecot-actions/session-finish` を指定したワークフローがあると、PR のマージの後に、`session-finish` の step が成功する
      Given 利用者のリポジトリに、`packages/pecot-actions/session-finish` を指定したワークフローがある
      When 利用者が、PR をマージする
      Then `session-finish` の step が成功する

  @PA-ACTION-COMMON-011
  Rule: pecot の action は、リポジトリの名前の大文字と小文字を区別しない

    @system @PA-ACTION-COMMON-011-001
    Scenario: 設定ファイルに `acme/demo` を登録していると、着手できない `Acme/Demo` の Issue を Blocked の列に移動する
      Given 設定ファイルに、開発ブランチが `main` の `acme/demo` が登録されている
      And ボードの Ready の列に、前提の Issue が設定された `Acme/Demo` の Issue がある
      And 前提の Issue が開いていて、PR が無い
      When 利用者が、ボードの同期を手動で開始する
      Then `Acme/Demo` の Issue が、Blocked の列に移動する
      And ログに、開発ブランチが未設定だという警告が出力されない
