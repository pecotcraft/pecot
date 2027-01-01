Feature: 共通ルール

  @req-pecot-actions-common-rules-001
  Rule: 利用者は、GitHub App を 1 つだけ作成する。`pecot-github-ops.yml` と `pecot-board-sync.yml` は、同じ変数と secret を使用する。変数は `PECOT_WORKFLOW_APP_CLIENT_ID`、secret は `PECOT_WORKFLOW_APP_PRIVATE_KEY` とする

    @component @scenario-pecot-actions-common-rules-001
    Scenario: GitHub App の Client ID と秘密鍵だけが登録されているリポで PR をマージすると、PR の Issue を閉じる処理とボードの同期が実行される
      Given 利用者のリポに、ボードの同期のワークフローがある
      And 変数 `PECOT_WORKFLOW_APP_CLIENT_ID` と secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` だけが登録されている
      When 利用者が、PR をマージする
      Then PR の Issue を閉じる処理が実行される
      And ボードの同期が実行される
      And ボードの同期は、変数 `PECOT_WORKFLOW_APP_CLIENT_ID` と secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` で、App のトークンを発行する

    @component-integration @sandbox-exclusive @scenario-pecot-actions-common-rules-002
    Scenario: GitHub App の Client ID と秘密鍵だけが登録されているリポで導入の設定を診断すると、secret と変数の名前の一覧を返す
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And 変数 `PECOT_WORKFLOW_APP_CLIENT_ID` と secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` だけが登録されている
      When スキルが、導入の設定を診断する
      Then 診断は成功する
      And secret の名前の一覧が、すべて返る
      And 変数の名前の一覧が、すべて返る
      And トークンは、診断の処理だけが発行する
      And 発行したトークンは、診断の後に失効する
      And ログと結果に、発行したトークンの値は出力されない

  @req-pecot-actions-common-rules-002
  Rule: モデルの認証の設定を使用するのは、Claude Code を実行する `pecot-review.yml` と `pecot-handoff.yml` だけで、2 つは同じ設定を使用する。pecot の action は、モデルを呼び出さない

    @component @scenario-pecot-actions-common-rules-003
    Scenario: Claude Code の OAuth トークンだけを登録して PR を作成すると、そのトークンでレビューが実行される
      Given 利用者のリポに、自動レビューのワークフローがある
      And Claude Code の OAuth トークンだけが登録されている
      When 利用者が、PR を作成する
      Then レビューは、登録された OAuth トークンだけで Claude Code を実行する

    @component @scenario-pecot-actions-common-rules-004
    Scenario: Claude Code の OAuth トークンだけを登録して PR をマージすると、引き継ぎも、そのトークンで実行される
      Given 利用者のリポに、引き継ぎのワークフローがある
      And Claude Code の OAuth トークンだけが登録されている
      When 利用者が、PR をマージする
      Then 引き継ぎは、登録された OAuth トークンだけで Claude Code を実行する

    @component @scenario-pecot-actions-common-rules-005
    Scenario: Claude Code の OAuth トークンを登録して導入の設定を診断しても、pecot の action は、そのトークンを受け取らない
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      And Claude Code の OAuth トークンが登録されている
      When スキルが、導入の設定を診断する
      Then pecot の action は、Claude Code の OAuth トークンを受け取らない

    @component @scenario-pecot-actions-common-rules-006
    Scenario: Claude Code の OAuth トークンを登録して PR を作成しても、pecot の action は、そのトークンを受け取らない
      Given 利用者のリポに、自動レビューのワークフローがある
      And Claude Code の OAuth トークンだけが登録されている
      When 利用者が、PR を作成する
      Then pecot の action は、Claude Code の OAuth トークンを受け取らない

    @system @scenario-pecot-actions-common-rules-007
    Scenario: モデルの認証の設定が無いリポでも、Issue のブランチを作成できる
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、紐づくブランチの無い Issue がある
      And モデルの認証の設定が登録されていない
      When スキルが、Issue のブランチを作成する
      Then 操作の結果に、作成されたブランチの名前が入る

    @system @scenario-pecot-actions-common-rules-008
    Scenario: モデルの認証の設定が無いリポでも、ボードの同期は成功する
      Given 利用者のリポに、ボードの同期のワークフローがある
      And モデルの認証の設定が登録されていない
      When 利用者が、ボードの同期を手動で開始する
      Then ボードの同期は成功する

  @req-pecot-actions-common-rules-003
  Rule: pecot の action は、利用者の設定か入力の誤りによって失敗すると、step を失敗にし、原因を `error:` から始まる行としてログに出力する

    @component-integration @scenario-pecot-actions-common-rules-009
    Scenario: 入力の値が誤っていると、処理を実行せずに step を失敗にし、誤りのある項目の名前をログに出力する
      Given 利用者のワークフローは、session-finish に、誤った値の入力を指定している
      When そのワークフローが、session-finish を実行する
      Then session-finish の step は失敗する
      And ログに、`error: invalid input:` から始まる行が出力される
      And ログに、誤りのある項目の名前 `dry_run` が出力される
      And GitHub は、要求を受信しない

    @component-integration @scenario-pecot-actions-common-rules-010
    Scenario: 操作の引数が JSON でないと、エラーの行をログに出力し、step を失敗にする
      Given 利用者のリポに、GitHub の操作のワークフローがある
      When スキルが、JSON でない引数で、Issue のブランチを作成する
      Then 操作の結果は、失敗になる
      And ログに `error: params is not JSON` が出力される
      And github-ops の step は失敗する

  @req-pecot-actions-common-rules-004
  Rule: pecot-actions の開発者向けのコマンドは、もし 1 つ目の引数が未定義か、必須の引数が不足しているなら、ファイルを変更せずに終了コード 2 で終了する

    @system @scenario-pecot-actions-common-rules-011
    Scenario: ワークフローの写しの更新で、定義の無い引数を指定すると、使い方を表示して終了コード 2 で終了する
      Given 利用者に配布する写しが、元のワークフローと異なっている
      When 開発者が、ワークフローの写しの更新で、定義の無い引数を指定する
      Then `error: usage: pnpm run sync-templates --check | --write` と表示される
      And コマンドが終了コード 2 で終了する
      And 写しは変更されない

    @system @scenario-pecot-actions-common-rules-012
    Scenario: GitHub の Issue の機能の一覧の作成で、必須の引数を指定しないと、使い方を表示して終了コード 2 で終了する
      Given GitHub の Issue の機能の一覧がある
      When 開発者が、GitHub の Issue の機能の一覧の作成で、必須の引数を指定しない
      Then `error: usage: issue-surface-extract.ts --out <file> [--api-version <version>]` と表示される
      And コマンドが終了コード 2 で終了する
      And GitHub の Issue の機能の一覧は変更されない

    @system @scenario-pecot-actions-common-rules-013
    Scenario: インタフェース定義書の作成で、必須の引数を指定しないと、使い方を表示して終了コード 2 で終了する
      Given インタフェース定義書がある
      When 開発者が、インタフェース定義書の作成で、必須の引数を指定しない
      Then `error: usage: export-interface.ts --check | --write` と表示される
      And コマンドが終了コード 2 で終了する
      And インタフェース定義書は変更されない

    @system @scenario-pecot-actions-common-rules-014
    Scenario: action のバージョンの反映で、定義の無い引数を指定すると、使い方を表示して終了コード 2 で終了する
      Given Dependabot が、リポの開発用のワークフローの `actions/checkout` を v7.0.2 に更新した
      When 開発者が、action のバージョンの反映で、定義の無い引数を指定する
      Then `error: usage: pnpm run sync-template-pins --write` と表示される
      And コマンドが終了コード 2 で終了する
      And 利用者に配布するワークフローは変更されない

  @req-pecot-actions-common-rules-005
  Rule: pecot の action は、ワークフローを実行している GitHub への要求を、環境変数 `GITHUB_API_URL` と `GITHUB_GRAPHQL_URL` の URL に送信する

    @system @scenario-pecot-actions-common-rules-015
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

    @system @scenario-pecot-actions-common-rules-016
    Scenario: GHE.com のリポで自動レビューが失敗すると、GHE.com の PR に `Review stopped` のコメントを投稿する
      Given GHE.com のリポのワークフローが、自動レビューの後に review-finish を実行する
      And 環境変数 `GITHUB_API_URL` に、`https://api.octocorp.ghe.com` が設定されている
      And モデルの認証の設定が登録されていない
      When 利用者が、PR を作成する
      Then 見出しが `Review stopped` で始まるコメントが、PR に投稿される
      And すべての要求が、`https://api.octocorp.ghe.com` に届く

    @system @scenario-pecot-actions-common-rules-017
    Scenario: GHE.com のリポでボードを同期すると、`https://api.octocorp.ghe.com` に要求を送信する
      Given GHE.com のリポに、ボードの同期のワークフローがある
      And そのリポのプロジェクトの設定が、GHE.com のボードを指定している
      And 環境変数 `GITHUB_API_URL` に、`https://api.octocorp.ghe.com` が設定されている
      And 環境変数 `GITHUB_GRAPHQL_URL` に、`https://api.octocorp.ghe.com/graphql` が設定されている
      When 利用者が、ボードの同期を手動で開始する
      Then REST API の要求が、すべて `https://api.octocorp.ghe.com` に届く
      And GraphQL API の要求が、すべて `https://api.octocorp.ghe.com/graphql` に届く

  @req-pecot-actions-common-rules-006
  Rule: pecot の action は、PR への画像の添付の要求を除き、GitHub への変更の要求の間隔を、1 秒以上にする

    @system @scenario-pecot-actions-common-rules-018
    Scenario: 1 件の Issue の列と Status を変更すると、GitHub が受信する 2 件の変更の要求の間隔が、1 秒以上になる
      Given ボードの Ready の列に、Issue #1 がある
      And #1 は、#5 を前提としている
      And #5 は、マージされた PR の無いまま閉じられている
      And #1 に、ブランチと PR は無い
      When 利用者が、ボードの同期を手動で開始する
      Then GitHub が、#1 の列と Status を変更する 2 件の要求を受信する
      And 2 件の要求の間隔が、1 秒以上になる

    @system @scenario-pecot-actions-common-rules-019
    Scenario: Archived のカードが 22 件あると、GitHub が受信する 2 件の削除の要求の間隔が、1 秒以上になる
      Given ボードの Archived の列に、カードが 22 件ある
      When 利用者が、ボードの同期を手動で開始する
      Then GitHub が、カードの削除の要求を 2 件受信する
      And 2 件の要求の間隔が、1 秒以上になる

    @system @scenario-pecot-actions-common-rules-020
    Scenario: Issue #12 と #14 を閉じる PR をマージすると、GitHub が受信する 2 件の Issue を閉じる要求の間隔が、1 秒以上になる
      Given 利用者のリポに、ボードの同期のワークフローがある
      And 既定のブランチでないブランチへの PR がある
      And その PR の本文に、#12 と #14 を閉じるキーワードがある
      And Issue #12 と #14 が開いている
      When 利用者が、その PR をマージする
      Then GitHub が、#12 と #14 を閉じる要求を受信する
      And 2 件の要求の間隔が、1 秒以上になる

    @system @scenario-pecot-actions-common-rules-021
    Scenario: 判断が必要な Dependabot の PR があると、GitHub が受信する、Tracker の作成とボードの変更の 3 件の要求の間隔が、1 秒以上になる
      Given リポに、判断が必要な Dependabot の PR がある
      And そのリポに、Dependabot の PR の Tracker は無い
      When 利用者のワークフローが、Dependabot の PR の一覧を Tracker に反映する
      Then GitHub が、Tracker の作成・ボードへの追加・ボードの列の変更の要求を受信する
      And 3 件の要求の間隔が、どれも 1 秒以上になる

    @system @scenario-pecot-actions-common-rules-022
    Scenario: ボードに 2 つの欄を作成すると、GitHub が受信する 2 件の作成の要求の間隔が、1 秒以上になる
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And ボードに、作成する 2 つの欄が無い
      When スキルが、ボードに 2 つの欄を作成する
      Then GitHub が、欄の作成の要求を 2 件受信する
      And 2 件の要求の間隔が、1 秒以上になる

    @system @scenario-pecot-actions-common-rules-023
    Scenario: 導入の設定を診断すると、GitHub が受信する、トークンの発行と失効の要求の間隔が、1 秒以上になる
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      When スキルが、導入の設定を診断する
      Then GitHub が、トークンの発行と失効の要求を受信する
      And 2 件の要求の間隔が、1 秒以上になる

    @system @scenario-pecot-actions-common-rules-024
    Scenario: Markdown のファイルを 2 件描画すると、GitHub が受信する描画の要求の間隔が、1 秒以上になる
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、2 件の Markdown のファイルを含む一時ブランチがある
      When スキルが、Markdown を描画する
      Then GitHub が、描画の要求を 2 件受信する
      And 2 件の要求の間隔が、1 秒以上になる

    @system @scenario-pecot-actions-common-rules-025
    Scenario: PR に画像を添付すると、添付の完了とブランチの削除の要求の間隔が、1 秒以上になる
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、画像を含む一時ブランチがある
      When スキルが、PR に画像を添付する
      Then GitHub が、画像の添付の完了の後に、一時ブランチの削除の要求を受信する
      And 添付の完了から削除の要求までの間隔が、1 秒以上になる

    @system @scenario-pecot-actions-common-rules-030
    Scenario: GitHub がカードの変更の要求に「Something went wrong」のエラーを 1 回返すと、変更の要求と再送の要求の間隔が、1 秒以上になる
      Given ボードの Blocked の列に、前提・ブランチ・PR の無い Issue がある
      And GitHub が、カードの変更の 1 回目の要求にだけ、「Something went wrong while executing your query」のエラーを返す
      When 利用者が、ボードの同期を手動で開始する
      Then GitHub が、カードの変更の要求と、再送の要求を受信する
      And 2 件の要求の間隔が、1 秒以上になる

  @req-pecot-actions-common-rules-007
  Rule: pecot の action は、GitHub への要求を順番に送信する

    @system @scenario-pecot-actions-common-rules-026
    Scenario: 前提を待つ Issue が 3 件あると、GitHub が、board-sync の各要求を、前の要求への応答の後に受信する
      Given ボードの Blocked の列に、Issue #1・#2・#3 がある
      And #1・#2・#3 は、着手されていない Issue を前提としている
      When 利用者が、ボードの同期を手動で開始する
      Then GitHub が、#1・#2・#3 の前提の読み取りの要求を受信する
      And GitHub が、各要求を、前の要求への応答の後に受信する

    @system @scenario-pecot-actions-common-rules-027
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

    @system @scenario-pecot-actions-common-rules-028
    Scenario: Organization のリポで導入の設定を診断すると、GitHub が、github-ops の各要求を、前の要求への応答の後に受信する
      Given Organization のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      When スキルが、導入の設定を診断する
      Then GitHub が、リポと Organization の、secret と変数の名前の読み取りの要求を受信する
      And GitHub が、各要求を、前の要求への応答の後に受信する

    @system @scenario-pecot-actions-common-rules-029
    Scenario: GitHub の Issue の機能の変更を Tracker に反映すると、GitHub が、tracker-sync の各要求を、前の要求への応答の後に受信する
      Given リポに、GitHub の Issue の機能の一覧がある
      When 利用者のワークフローが、GitHub の Issue の機能の変更を Tracker に反映する
      Then GitHub が、GraphQL API のスキーマと REST API の定義の取得の要求を受信する
      And GitHub が、各要求を、前の要求への応答の後に受信する

  @req-pecot-actions-common-rules-008
  Rule: pecot-actions の開発者向けのコマンドは、もし 1 つ目の引数が未定義か、必須の引数が不足しているなら、使い方を表示する

  @req-pecot-actions-common-rules-009
  Rule: pecot の action は、ワークフローの `uses:` で `packages/pecot-actions/<処理>` を指定されると、処理を実行する

    @system @scenario-pecot-actions-common-rules-031
    Scenario: `packages/pecot-actions/session-finish` を指定したワークフローがあると、PR のマージの後に、`session-finish` の step が成功する
      Given 利用者のリポジトリに、`packages/pecot-actions/session-finish` を指定したワークフローがある
      When 利用者が、PR をマージする
      Then `session-finish` の step が成功する
