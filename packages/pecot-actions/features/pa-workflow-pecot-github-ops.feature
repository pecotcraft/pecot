Feature: pecot-github-ops

  公式の GitHub のコネクタではできない操作を、GitHub に行うワークフローです。pecot-workflow のスキルがブランチやボードを変更するときに実行されます。

  @PA-WORKFLOW-PECOT_GITHUB_OPS-001
  Rule: pecot-github-ops.yml は、pecot のスキルに必要な GitHub の操作のうち、公式の GitHub の MCP ではできないものを、スキルの代わりに実行する

    @system-integration @github @PA-WORKFLOW-PECOT_GITHUB_OPS-001-001
    Scenario: 一時ブランチの Markdown を描画すると、描画の処理だけが実行され、操作は成功する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、Markdown のファイルを含む一時ブランチがある
      When スキルが、Markdown を描画する
      Then 操作は成功する
      And 描画の処理だけが実行される

    @system @PA-WORKFLOW-PECOT_GITHUB_OPS-001-002
    Scenario: Issue のブランチを作成すると、指定した名前のブランチが、Issue に紐づく
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、紐づくブランチの無い Issue がある
      When スキルが、Issue のブランチを作成する
      Then 指定した名前のブランチが作成される
      And 作成されたブランチが、Issue に紐づく
      And 操作の結果に、作成されたブランチの名前が入る

    @system @PA-WORKFLOW-PECOT_GITHUB_OPS-001-003
    Scenario: Markdown を描画すると、描画の処理だけが実行され、描画した HTML のファイルが一時ブランチに追加される
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、Markdown のファイルを含む一時ブランチがある
      When スキルが、Markdown を描画する
      Then 描画の処理だけが実行される
      And 一時ブランチに、描画した HTML のファイルが追加される
      And 操作の結果に、追加された commit と HTML のファイルの名前が入る

    @system-integration @github @PA-WORKFLOW-PECOT_GITHUB_OPS-001-004
    Scenario: Issue のブランチを作成すると、操作は成功し、作成されたブランチが Issue に紐づく
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、紐づくブランチの無い Issue がある
      When スキルが、Issue のブランチを作成する
      Then 操作は成功する
      And 指定した名前のブランチが作成される
      And 作成されたブランチが、Issue に紐づく

  @PA-WORKFLOW-PECOT_GITHUB_OPS-002
  Rule: pecot-github-ops.yml は、stack-register の操作を github-token の job だけで実行する

    @system-integration @github @PA-WORKFLOW-PECOT_GITHUB_OPS-002-001
    Scenario: スタックに登録した親と子の PR をもう一度登録しても、スタックは変わらない
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、スタックに入っていない親と子の PR がある
      And スキルが、親と子の PR をスタックに登録した
      When スキルが、親と子の PR をスタックに登録する
      Then 操作は成功する
      And github-token の job だけが実行される
      And 親、子の順のスタックは、1 つのまま変わらない

    @system @PA-WORKFLOW-PECOT_GITHUB_OPS-002-002
    Scenario: 親と子の PR をスタックに登録すると、github-token の job だけが実行され、スタックが作成される
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、スタックに入っていない親と子の PR がある
      When スキルが、親と子の PR をスタックに登録する
      Then github-token の job だけが実行される
      And 親、子の順のスタックが 1 つ作成される

  @PA-WORKFLOW-PECOT_GITHUB_OPS-003
  Rule: pecot-github-ops.yml は、project-fields・project-view・project-link の操作を app の job だけで実行する。この job は、利用者の GitHub App のトークンを使用する

    @system-integration @github @PA-WORKFLOW-PECOT_GITHUB_OPS-003-001
    Scenario: ボードに欄とビューを作成し、リポに紐づけると、app の job だけが実行され、ボードと同じ欄とビューを返す
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And リポに紐づいていないボードがある
      When スキルが、ボードに欄とビューを作成し、リポに紐づける
      Then 操作は成功する
      And app の job だけが実行される
      And 操作の結果の欄と選択肢が、ボードの欄と同じになる
      And 操作の結果のビューが、ボードにある
      And ボードが、リポに紐づく

    @system @PA-WORKFLOW-PECOT_GITHUB_OPS-003-002
    Scenario: ボードに欄を作成すると、app の job だけが実行され、GitHub App のトークンで欄が作成される
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      And ボードに、作成する欄が無い
      When スキルが、ボードに欄を作成する
      Then app の job だけが実行される
      And GitHub App のトークンで、ボードに欄と選択肢が作成される

  @PA-WORKFLOW-PECOT_GITHUB_OPS-004
  Rule: pecot-github-ops.yml は、pr-attach の操作を attach の job だけで実行する。この job は、secret の PECOT_ATTACH_TOKEN に登録された fine-grained PAT を使用する

    @system-integration @github @PA-WORKFLOW-PECOT_GITHUB_OPS-004-001
    Scenario: PR に画像を添付すると、attach の job だけが実行され、PR の本文の画像のパスが URL に変わる
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And PR の本文で指定した画像が、一時ブランチにある
      When スキルが、PR に画像を添付する
      Then 操作は成功する
      And attach の job だけが実行される
      And PR の本文の画像の参照が、アップロードされた画像の URL に変わる

    @system @PA-WORKFLOW-PECOT_GITHUB_OPS-004-002
    Scenario: PR に画像を添付すると、attach の job だけが実行され、`PECOT_ATTACH_TOKEN` の PAT で画像が PR に添付される
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And secret `PECOT_ATTACH_TOKEN` に、fine-grained PAT が登録されている
      And PR の本文で指定した画像が、一時ブランチにある
      When スキルが、PR に画像を添付する
      Then attach の job だけが実行される
      And `PECOT_ATTACH_TOKEN` の PAT で、画像が PR の本文に添付される

  @PA-WORKFLOW-PECOT_GITHUB_OPS-005
  Rule: pecot-github-ops.yml は、repo-settings の操作で、リポの設定を変更しない

    @system-integration @github @sandbox-exclusive @PA-WORKFLOW-PECOT_GITHUB_OPS-005-001
    Scenario: リポの設定を取得すると、操作は成功し、リポの設定は変更されない
      Given 利用者のリポに、GitHub の操作のワークフローがある
      When スキルが、リポの設定を取得する
      Then 操作は成功する
      And 操作の結果が、リポの今の設定と同じになる
      And リポの設定は変更されない

    @system @PA-WORKFLOW-PECOT_GITHUB_OPS-005-002
    Scenario: リポの設定を取得すると、今の設定を返し、設定を変更しない
      Given 利用者のリポに、GitHub の操作のワークフローがある
      When スキルが、リポの設定を取得する
      Then 操作の結果が、リポの今の設定と同じになる
      And リポの設定は変更されない

  @PA-WORKFLOW-PECOT_GITHUB_OPS-006
  Rule: `pecot-github-ops.yml` は、もし同じ名前のブランチがあるなら、Issue のブランチの作成を失敗にする

    @system-integration @github @PA-WORKFLOW-PECOT_GITHUB_OPS-006-001
    Scenario: 同じ名前のブランチがあると、Issue のブランチの作成は失敗し、ブランチが既にあることを返す
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And Issue と、その Issue に紐づかない同じ名前のブランチがある
      When スキルが、Issue のブランチを作成する
      Then 操作の結果は、失敗になる
      And 失敗の原因が、GitHub の API のエラーになる
      And エラーの内容に、`already exists` が含まれる
