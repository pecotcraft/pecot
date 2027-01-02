Feature: github ops

  公式の GitHub のコネクタではできない操作を、GitHub に行う action です。pecot-workflow のスキルが起動した、pecot-github-ops.yml が使用します。

  @PA-ACTION-GITHUB_OPS-001
  Rule: github-ops の workflow-doctor は、App のインストールの権限を返す

    @system-integration @github @PA-ACTION-GITHUB_OPS-001-001
    Scenario: 導入の設定を診断すると、App のインストールの権限を返す
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      When スキルが、導入の設定を診断する
      Then 診断は成功する
      And App のインストールの権限に、Issue の読み取りが含まれる
      And App のインストールの権限に、secret の読み取りが含まれる
      And ログと結果に、secret の値は出力されない

    @component-integration @PA-ACTION-GITHUB_OPS-001-002
    Scenario: secret の読み取りの権限が無い App でも、インストールの権限を返す
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      And App のインストールに、secret の読み取りの権限が無い
      When スキルが、導入の設定を診断する
      Then 診断は成功する
      And App のインストールの権限に、コードの書き込みが含まれる
      And App のインストールの権限に、secret の読み取りは含まれない
      And ログと結果に、secret の値は出力されない

    @component-integration @sandbox-exclusive @PA-ACTION-GITHUB_OPS-001-003
    Scenario: GitHub が App のインストールの取得にエラーを返し続けると、名前の一覧を取得せずに、secret と変数の登録の有無を返す
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      And GitHub が、App のインストールの取得の 4 回の要求に、すべてエラーを返す
      When スキルが、導入の設定を診断する
      Then 診断は成功する
      And GitHub App の変数が、登録済みとして返る
      And GitHub App の secret が、登録済みとして返る
      And secret の名前の一覧は、不完全として返る
      And 変数の名前の一覧は、不完全として返る
      And App のインストールの権限は返らない
      And GitHub が、App のインストールの取得の要求を 4 回受信する
      And ログに、インストールの取得のエラーの内容が 1 行で出力される

    @system-integration @github @PA-ACTION-GITHUB_OPS-001-004
    Scenario: 導入の設定を診断すると、App のインストールの権限に、secret の読み取りが含まれる
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      When スキルが、導入の設定を診断する
      Then 診断は成功する
      And App のインストールの権限に、secret の読み取りが含まれる

  @PA-ACTION-GITHUB_OPS-002
  Rule: github-ops の workflow-doctor は、`Unexpected input(s)` の警告を出力せずに、secret と variable の名前の一覧を返す

    @system-integration @github @sandbox-exclusive @PA-ACTION-GITHUB_OPS-002-001
    Scenario: 導入の設定を診断すると、警告が表示されずに、secret と変数の名前の一覧を返す
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      When スキルが、導入の設定を診断する
      Then 診断は成功する
      And 診断の処理だけが実行される
      And ワークフローの実行に、定義の無い入力の警告は表示されない
      And secret の名前の一覧が、すべて返る
      And 変数の名前の一覧が、すべて返る

  @PA-ACTION-GITHUB_OPS-003
  Rule: github-ops は、もしレート制限が原因で一時ブランチの削除かトークンの失効を省略したなら、省略した処理をログに警告する

    @system @PA-ACTION-GITHUB_OPS-003-001
    Scenario: GitHub が添付する画像の取得に「API rate limit exceeded」のエラーを返すと、一時ブランチの名前を警告に出力する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、画像を含む一時ブランチがある
      And GitHub が、画像の取得を「API rate limit exceeded」のエラーで拒否する
      When スキルが、PR に画像を添付する
      Then ログに、一時ブランチの名前を含む `warning:` の行が出力される

    @system @PA-ACTION-GITHUB_OPS-003-002
    Scenario: GitHub が secret の名前の取得に「API rate limit exceeded」のエラーを返すと、トークンを失効させていないという警告を出力する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      And GitHub が、secret の名前の取得を「API rate limit exceeded」のエラーで拒否する
      When スキルが、導入の設定を診断する
      Then ログに、トークンを失効させていないという `warning:` の行が出力される

  @PA-ACTION-GITHUB_OPS-004
  Rule: github-ops の pr-attach は、再実行されると、PR の本文に参照がある画像だけを添付する

    @system @PA-ACTION-GITHUB_OPS-004-001
    Scenario: after.png を添付した後に停止した job を再実行すると、残りの before.png だけを添付する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And PR の本文に、before.png と after.png の参照がある
      And そのリポに、before.png と after.png を含む一時ブランチがある
      And GitHub が、after.png の添付の後に、before.png の添付を「API rate limit exceeded」のエラーで拒否した
      When 利用者が、停止した job を再実行する
      Then before.png と after.png が、PR の本文に 1 回ずつ表示される
      And 一時ブランチは、リポから削除される

  @PA-ACTION-GITHUB_OPS-005
  Rule: github-ops の pr-attach は、再実行されると、添付しない画像の名前をログに警告する

    @system @PA-ACTION-GITHUB_OPS-005-001
    Scenario: screen.png を参照していない PR の job を再実行すると、screen.png を警告に出力する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、screen.png を含む一時ブランチがある
      And PR の本文に、screen.png の参照が無い
      And GitHub が、screen.png の添付を「API rate limit exceeded」のエラーで拒否した
      When 利用者が、停止した job を再実行する
      Then ログに、`screen.png` を含む `warning:` の行が出力される
