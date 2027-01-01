Feature: 情報セキュリティ

  @req-pecot-actions-information-security-001
  Rule: fork のリポジトリのブランチから作成された PR では、どのワークフローも、その PR のコードを checkout しない。Claude Code の実行・App のトークンの発行・PR と Issue、ボードへの書き込みも実行しない

    @component @scenario-pecot-actions-information-security-001
    Scenario: fork の PR をマージしても、PR の Issue を閉じる処理とボードの同期は実行されない
      Given 利用者のリポに、ボードの同期のワークフローがある
      And GitHub App の設定が登録されている
      And fork のリポのブランチの PR がある
      When 利用者が、その PR をマージする
      Then PR の Issue を閉じる処理は実行されない
      And ボードの同期は実行されない

    @component @scenario-pecot-actions-information-security-002
    Scenario: fork の PR をマージしても、引き継ぎは実行されない
      Given 利用者のリポに、引き継ぎのワークフローがある
      And fork のリポのブランチの PR がある
      When 利用者が、その PR をマージする
      Then 引き継ぎは実行されない

    @component @scenario-pecot-actions-information-security-003
    Scenario: 外部の人が fork のリポから PR を作成しても、PR はレビューされない
      Given 利用者のリポに、自動レビューのワークフローがある
      When 外部の人が、fork のリポから PR を作成する
      Then PR はレビューされない

    @system @scenario-pecot-actions-information-security-004
    Scenario: fork の PR に `@pecotbot review` とコメントしても、PR のコードを checkout せず、PR をレビューしない
      Given 利用者のリポに、自動レビューのワークフローがある
      And fork のリポのブランチの PR がある
      When 書き込みの権限を持つ人が、その PR に `@pecotbot review` とコメントする
      Then PR のコードは checkout されない
      And PR はレビューされない
      And PR に、コメントとリアクションは追加されない

  @req-pecot-actions-information-security-002
  Rule: どの job も、`GITHUB_TOKEN`・ワークフローが発行する App のトークン・Claude Code が使用するトークンに、その job の処理に必要な権限だけを付与する

    @component @scenario-pecot-actions-information-security-005
    Scenario: PR をマージすると、Issue を閉じる処理は Issue の書き込み、ボードの同期はボードの書き込みに必要な権限だけを受け取る
      Given 利用者のリポに、ボードの同期のワークフローがある
      And GitHub App の設定が登録されている
      When 利用者が、PR をマージする
      Then PR の Issue を閉じる処理の `GITHUB_TOKEN` に、Issue の書き込みと、コード・PR の読み取りの権限だけがある
      And ボードの同期の App のトークンに、ボードの書き込みと、Issue・PR・コードの読み取りの権限だけがある
      And ボードの同期の App のトークンの対象が、組織のすべてのリポになる

    @component @scenario-pecot-actions-information-security-006
    Scenario: ボードに欄を作成すると、App のトークンは、ボードの書き込みの権限だけを受け取り、このリポだけを対象にする
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      When スキルが、ボードに欄を作成する
      Then GitHub の操作の App のトークンに、ボードの書き込みの権限だけがある
      And GitHub の操作の App のトークンの対象が、このリポだけになる

    @component @scenario-pecot-actions-information-security-007
    Scenario: Issue のブランチを作成すると、`GITHUB_TOKEN` で実行し、App のトークンを発行しない
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      When スキルが、Issue のブランチを作成する
      Then 操作は、`GITHUB_TOKEN` で実行される
      And App のトークンは発行されない
      And GitHub の操作の `GITHUB_TOKEN` に、コード・Issue・PR の書き込みの権限だけがある

    @component @scenario-pecot-actions-information-security-008
    Scenario: PR を作成すると、レビューは、コードと Issue の読み取り・PR の書き込み・OIDC のトークンの発行の権限だけを受け取る
      Given 利用者のリポに、自動レビューのワークフローがある
      When 利用者が、PR を作成する
      Then レビューの `GITHUB_TOKEN` に、PR の書き込みと、コード・Issue の読み取りと、OIDC のトークンの発行の権限だけがある

    @component @scenario-pecot-actions-information-security-009
    Scenario: PR を作成すると、レビューの Claude Code のトークンに、コードと Issue の読み取りと、PR の書き込みの権限だけを付与する
      Given 利用者のリポに、自動レビューのワークフローがある
      When 利用者が、PR を作成する
      Then Claude Code のトークンのコードの権限が、読み取りだけになる
      And Claude Code のトークンの Issue の権限が、読み取りだけになる
      And Claude Code のトークンの PR の権限が、書き込みになる

  @req-pecot-actions-information-security-003
  Rule: pecot の action は、secret とトークンの値を、ログと結果に出力しない

    @component-integration @scenario-pecot-actions-information-security-010
    Scenario: 導入の設定を診断しても、secret の値と、発行したトークンの値は出力されない
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      When スキルが、導入の設定を診断する
      Then 診断は成功する
      And ログと結果に、secret の値は出力されない
      And ログと結果に、発行したトークンの値は出力されない
      And 発行したトークンは、診断の後に失効する

    @system @scenario-pecot-actions-information-security-011
    Scenario: トークンを指定してボードを同期すると、その値を、ログで隠す値として GitHub に登録する
      Given 利用者のリポに、ボードの同期のワークフローがある
      When 利用者が、ボードの同期を手動で開始する
      Then 指定されたトークンの値が、ログで隠す値として GitHub に登録される

    @system @scenario-pecot-actions-information-security-018
    Scenario: AWS のアクセスキーの漏えいの alert で step が失敗しても、アクセスキーの値は出力されない
      Given リポジトリに、AWS のアクセスキーを検出した secret scanning の open の alert が 1 件ある
      When リリースのワークフローが、`release-check` を実行する
      Then secret scanning が検出したアクセスキーの値が、ログに出力されない

  @req-pecot-actions-information-security-004
  Rule: どのワークフローも、pecot 以外の action を commit SHA で、コンテナイメージをダイジェストで固定して実行する

    @component @scenario-pecot-actions-information-security-012
    Scenario: ボードに欄を作成すると、GitHub の操作は、pecot 以外の action を、commit SHA で固定して実行する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      When スキルが、ボードに欄を作成する
      Then pecot 以外の action が、すべて 40 桁の commit SHA で固定されている

    @component @scenario-pecot-actions-information-security-013
    Scenario: PR をマージすると、ボードの同期は、pecot 以外の action を、commit SHA で固定して実行する
      Given 利用者のリポに、ボードの同期のワークフローがある
      When 利用者が、PR をマージする
      Then pecot 以外の action が、すべて 40 桁の commit SHA で固定されている

    @component @scenario-pecot-actions-information-security-014
    Scenario: PR を作成すると、レビューは、pecot 以外の action を commit SHA で、公式の GitHub の MCP サーバのイメージをダイジェストで固定して実行する
      Given 利用者のリポに、自動レビューのワークフローがある
      When 利用者が、PR を作成する
      Then pecot 以外の action が、すべて 40 桁の commit SHA で固定されている
      And 公式の GitHub の MCP サーバのイメージが、ダイジェストで固定されている

    @component @scenario-pecot-actions-information-security-015
    Scenario: PR をマージすると、引き継ぎは、pecot 以外の action を commit SHA で、公式の GitHub の MCP サーバのイメージをダイジェストで固定して実行する
      Given 利用者のリポに、引き継ぎのワークフローがある
      When 利用者が、PR をマージする
      Then pecot 以外の action が、すべて 40 桁の commit SHA で固定されている
      And 公式の GitHub の MCP サーバのイメージが、ダイジェストで固定されている

  @req-pecot-actions-information-security-005
  Rule: Claude Code を実行するワークフローは、許可したツールだけで Claude Code を実行し、ファイルの編集・push・マージ・Issue と PR のクローズができるツールを許可しない

    @component @scenario-pecot-actions-information-security-016
    Scenario: PR を作成すると、レビューは、ファイルを編集するツールを禁止し、許可したツールだけで Claude Code を実行する
      Given 利用者のリポに、自動レビューのワークフローがある
      When 利用者が、PR を作成する
      Then Claude Code に、ファイルを編集するツールが禁止されている
      And Claude Code に許可される GitHub の操作が、Issue と PR の読み取りと、コメントの投稿と更新だけになる
      And Claude Code に許可されるコマンドが、PR の差分と内容の表示だけになる

    @component @scenario-pecot-actions-information-security-017
    Scenario: PR をマージすると、引き継ぎは、ファイルを編集するツールを禁止し、許可したツールだけで Claude Code を実行する
      Given 利用者のリポに、引き継ぎのワークフローがある
      When 利用者が、PR をマージする
      Then Claude Code に、ファイルを編集するツールが禁止されている
      And Claude Code に許可される GitHub の操作が、Issue と PR の読み取りと、コメントの投稿と更新だけになる
      And Claude Code に許可されるコマンドが、PR の差分と内容の表示だけになる
      And 引き継ぎの `GITHUB_TOKEN` に、Issue の書き込みと、コード・PR の読み取りと、OIDC のトークンの発行の権限だけがある
