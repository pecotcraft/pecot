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

  @req-github-ops-003
  Rule: github-ops は、もしレート制限が原因で一時ブランチの削除かトークンの失効を省略したなら、省略した処理をログに警告する

    @system @scenario-github-ops-005
    Scenario: GitHub が添付する画像の取得に「API rate limit exceeded」のエラーを返すと、一時ブランチの名前を警告に出力する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、画像を含む一時ブランチがある
      And GitHub が、画像の取得を「API rate limit exceeded」のエラーで拒否する
      When スキルが、PR に画像を添付する
      Then ログに、一時ブランチの名前を含む `warning:` の行が出力される

    @system @scenario-github-ops-006
    Scenario: GitHub が secret の名前の取得に「API rate limit exceeded」のエラーを返すと、トークンを失効させていないという警告を出力する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      And GitHub が、secret の名前の取得を「API rate limit exceeded」のエラーで拒否する
      When スキルが、導入の設定を診断する
      Then ログに、トークンを失効させていないという `warning:` の行が出力される

  @req-github-ops-004
  Rule: github-ops の pr-attach は、再実行されると、PR の本文に参照がある画像だけを添付する

    @system @scenario-github-ops-007
    Scenario: after.png を添付した後に停止した job を再実行すると、残りの before.png だけを添付する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And PR の本文に、before.png と after.png の参照がある
      And そのリポに、before.png と after.png を含む一時ブランチがある
      And GitHub が、after.png の添付の後に、before.png の添付を「API rate limit exceeded」のエラーで拒否した
      When 利用者が、停止した job を再実行する
      Then before.png と after.png が、PR の本文に 1 回ずつ表示される
      And 一時ブランチは、リポから削除される

  @req-github-ops-005
  Rule: github-ops の pr-attach は、再実行されると、添付しない画像の名前をログに警告する

    @system @scenario-github-ops-008
    Scenario: screen.png を参照していない PR の job を再実行すると、screen.png を警告に出力する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、screen.png を含む一時ブランチがある
      And PR の本文に、screen.png の参照が無い
      And GitHub が、screen.png の添付を「API rate limit exceeded」のエラーで拒否した
      When 利用者が、停止した job を再実行する
      Then ログに、`screen.png` を含む `warning:` の行が出力される

  @req-github-ops-006
  Rule: github-ops は、もし GitHub がレート制限エラーを返したなら、残りの要求を送信せず、step を失敗にする

    @system @scenario-github-ops-009
    Scenario: GitHub が添付する画像の取得に「API rate limit exceeded」のエラーを返すと、一時ブランチを削除せずに、step は失敗する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、画像を含む一時ブランチがある
      And GitHub が、画像の取得を「API rate limit exceeded」のエラーで拒否する
      When スキルが、PR に画像を添付する
      Then GitHub が、画像の取得の要求の後に、ほかの要求を受信しない
      And 一時ブランチは、リポに残る
      And github-ops の step は失敗する

    @system @scenario-github-ops-010
    Scenario: GitHub が PR への画像の添付に「API rate limit exceeded」のエラーを返すと、一時ブランチを削除せずに、step は失敗する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、画像を含む一時ブランチがある
      And GitHub が、PR への画像の添付を「API rate limit exceeded」のエラーで拒否する
      When スキルが、PR に画像を添付する
      Then GitHub が、画像の添付の要求の後に、ほかの要求を受信しない
      And 一時ブランチは、リポに残る
      And github-ops の step は失敗する

    @system @scenario-github-ops-011
    Scenario: GitHub が secret の名前の取得に「API rate limit exceeded」のエラーを返すと、発行したトークンを失効させずに、導入の設定の診断は失敗する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And GitHub App の設定が登録されている
      And GitHub が、secret の名前の取得を「API rate limit exceeded」のエラーで拒否する
      When スキルが、導入の設定を診断する
      Then GitHub が、secret の名前の取得の要求の後に、ほかの要求を受信しない
      And github-ops の step は失敗する

  @req-github-ops-007
  Rule: github-ops は、もしレート制限が原因で要求の送信を停止したなら、停止の原因と、再実行できる時刻をログに出力する

    @system @scenario-github-ops-012
    Scenario: Issue のブランチの作成へのエラーの応答が 120 秒の待機を指示すると、エラーを受信した時刻の 120 秒後を、再実行できる時刻に出力する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、紐づくブランチの無い Issue がある
      And GitHub が、ブランチの作成を「You have exceeded a secondary rate limit」のエラーで拒否する
      And エラーの応答が、120 秒の待機を指示している
      When スキルが、Issue のブランチを作成する
      Then ログに、`error: GitHub API rate limit reached` から始まる行が出力される
      And その行の時刻が、エラーを受信した時刻の 120 秒後になる

    @system @scenario-github-ops-013
    Scenario: 画像の添付へのエラーの応答が 120 秒の待機を指示すると、エラーを受信した時刻の 120 秒後を、再実行できる時刻に出力する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、画像を含む一時ブランチがある
      And GitHub が、PR への画像の添付をレート制限のエラーで拒否する
      And エラーの応答が、120 秒の待機を指示している
      When スキルが、PR に画像を添付する
      Then ログに、`error: GitHub API rate limit reached` から始まる行が出力される
      And その行の時刻が、エラーを受信した時刻の 120 秒後になる

    @system @scenario-github-ops-014
    Scenario: 画像の添付へのエラーの応答が待機を指示しないと、エラーを受信した時刻の 1 時間後を、再実行できる時刻に出力する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、画像を含む一時ブランチがある
      And GitHub が、PR への画像の添付を「API rate limit exceeded」のエラーで拒否する
      And エラーの応答に、待機の指示が無い
      When スキルが、PR に画像を添付する
      Then ログに、`error: GitHub API rate limit reached` から始まる行が出力される
      And その行の時刻が、エラーを受信した時刻の 1 時間後になる

  @req-github-ops-008
  Rule: github-ops は、もし GitHub の API のレート制限の残りが 0 なら、ほかの要求を送信せずに、step を失敗にする

    @system @scenario-github-ops-015
    Scenario: GraphQL API のレート制限の残りが 0 だと、Issue のブランチを作成せずに、github-ops の step は失敗する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、紐づくブランチの無い Issue がある
      And GitHub の GraphQL API のレート制限の残りが 0 になっている
      When スキルが、Issue のブランチを作成する
      Then Issue のブランチは作成されない
      And github-ops の step は失敗する

    @system @scenario-github-ops-016
    Scenario: 画像の添付用の PAT のレート制限の残りが 0 だと、画像を添付せずに、github-ops の step は失敗する
      Given 利用者のリポに、GitHub の操作のワークフローがある
      And そのリポに、画像を含む一時ブランチがある
      And 画像の添付用の PAT のレート制限の残りが 0 になっている
      When スキルが、PR に画像を添付する
      Then 画像は、PR の本文に表示されない
      And 一時ブランチは、リポに残る
      And github-ops の step は失敗する
