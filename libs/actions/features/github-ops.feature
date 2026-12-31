Feature: github ops

  公式の GitHub のコネクタではできない操作を、GitHub に行う action です。pecot-workflow のスキルが起動した、pecot-github-ops.yml が使用します。

  @req-github-ops-001
  Rule: github-ops の workflow-doctor は、App のインストールの権限を返す

    @system-integration @github @scenario-github-ops-001
    Scenario: 導入の設定を診断すると、App のインストールの権限を返す
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      When スキルが、導入の設定を診断する
      Then 診断は成功する
      And App のインストールの権限に、Issue の読み取りが含まれる
      And App のインストールの権限に、secret の読み取りが含まれる
      And ログと結果に、secret の値は出力されない

    @component-integration @scenario-github-ops-002
    Scenario: secret の読み取りの権限が無い App でも、インストールの権限を返す
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      And App のインストールに、secret の読み取りの権限が無い
      When スキルが、導入の設定を診断する
      Then 診断は成功する
      And App のインストールの権限に、コードの書き込みが含まれる
      And App のインストールの権限に、secret の読み取りは含まれない
      And ログと結果に、secret の値は出力されない

    @component-integration @sandbox-exclusive @scenario-github-ops-003
    Scenario: GitHub が App のインストールの取得にエラーを返し続けると、名前の一覧を取得せずに、secret と変数の登録の有無を返す
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      And GitHub が、App のインストールの取得の 3 回の要求に、すべてエラーを返す
      When スキルが、導入の設定を診断する
      Then 診断は成功する
      And GitHub App の変数が、登録済みとして返る
      And GitHub App の secret が、登録済みとして返る
      And secret の名前の一覧は、不完全として返る
      And 変数の名前の一覧は、不完全として返る
      And App のインストールの権限は返らない
      And GitHub が、App のインストールの取得の要求を 3 回受信する
      And ログに、インストールの取得のエラーの内容が 1 行で出力される

  @req-github-ops-002
  Rule: github-ops の workflow-doctor は、`Unexpected input(s)` の警告を出力せずに、secret と variable の名前の一覧を返す

    @system-integration @github @sandbox-exclusive @scenario-github-ops-004
    Scenario: 導入の設定を診断すると、警告が表示されずに、secret と変数の名前の一覧を返す
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      When スキルが、導入の設定を診断する
      Then 診断は成功する
      And 診断の処理だけが実行される
      And ワークフローの実行に、定義の無い入力の警告は表示されない
      And secret の名前の一覧が、すべて返る
      And 変数の名前の一覧が、すべて返る
