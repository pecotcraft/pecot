Feature: release check

  コードの脆弱性かシークレットの漏えいの alert が残っていると、リリースを開始させない action です。リリースのワークフローが、リリースを開始する前に使用します。

  @req-release-check-001
  Rule: `release-check` は、もし code scanning か secret scanning の open の alert があるなら、step を失敗にして、リリースを開始させない

    @system @scenario-release-check-001
    Scenario: 重大度が note の code scanning の alert が 1 件だけ残っていても、step は失敗する
      Given リポジトリに、重大度が note の code scanning の open の alert が 1 件ある
      When リリースのワークフローが、`release-check` を実行する
      Then `release-check` の step は失敗する

    @system @scenario-release-check-002
    Scenario: AWS のアクセスキーの漏えいの alert が 1 件残っていると、step は失敗する
      Given リポジトリに、AWS のアクセスキーを検出した secret scanning の open の alert が 1 件ある
      When リリースのワークフローが、`release-check` を実行する
      Then `release-check` の step は失敗する

    @system @scenario-release-check-003
    Scenario: 誤検知として閉じた code scanning の alert だけがあると、step は成功する
      Given リポジトリの code scanning の alert が、誤検知として閉じた 1 件だけになっている
      When リリースのワークフローが、`release-check` を実行する
      Then `release-check` の step は成功する

  @req-release-check-002
  Rule: `release-check` は、もし有効な code scanning か secret scanning の alert を確認できないなら、step を失敗にして、リリースを開始させない

    @system @scenario-release-check-004
    Scenario: トークンが code scanning の alert の読み取りを許可されていないと、step は失敗する
      Given リポジトリで、code scanning が有効になっている
      And ワークフローのトークンが、code scanning の alert の読み取りを許可されていない
      When リリースのワークフローが、`release-check` を実行する
      Then `release-check` の step は失敗する
      And code scanning の alert を確認できない理由が、ログに出力される

    @system @scenario-release-check-005
    Scenario: GitHub の障害で secret scanning の alert を取得できないと、step は失敗する
      Given リポジトリで、secret scanning が有効になっている
      And GitHub が、障害のため secret scanning の alert を返さない
      When リリースのワークフローが、`release-check` を実行する
      Then `release-check` の step は失敗する
      And secret scanning の alert を確認できない理由が、ログに出力される

  @req-release-check-003
  Rule: `release-check` は、もし alert の機能が無効かコードの解析が 1 度も無いなら、step を失敗とせず、その種類を確認していないことをログに出力する

    @system @scenario-release-check-006
    Scenario: GitHub Code Security が無効の private のリポジトリでは、code scanning を確認していないことを出力する
      Given private のリポジトリで、GitHub Code Security が無効になっている
      When リリースのワークフローが、`release-check` を実行する
      Then `release-check` の step は成功する
      And 無効のため code scanning を確認していないことが、ログに出力される

    @system @scenario-release-check-007
    Scenario: コードの解析が 1 度も実行されていないと、0 件ではなく、code scanning を確認していないことを出力する
      Given リポジトリで、コードの解析が 1 度も実行されていない
      When リリースのワークフローが、`release-check` を実行する
      Then `release-check` の step は成功する
      And 解析の結果が無いため code scanning を確認していないことが、ログに出力される
      And code scanning の alert の件数が、ログに出力されない

    @system @scenario-release-check-008
    Scenario: secret scanning が無効のリポジトリでは、secret scanning を確認していないことを出力する
      Given リポジトリで、secret scanning が無効になっている
      When リリースのワークフローが、`release-check` を実行する
      Then `release-check` の step は成功する
      And 無効のため secret scanning を確認していないことが、ログに出力される

    @system @scenario-release-check-009
    Scenario: Dependabot の alert が無効のリポジトリでは、Dependabot の alert を確認していないことを出力する
      Given リポジトリで、Dependabot の alert が無効になっている
      When リリースのワークフローが、`release-check` を実行する
      Then `release-check` の step は成功する
      And 無効のため Dependabot の alert を確認していないことが、ログに出力される

  @req-release-check-004
  Rule: `release-check` は、もし Dependabot の open の alert があるなら、step を失敗とせず、alert の内容を警告としてログに出力する

    @system @scenario-release-check-010
    Scenario: glob の critical の alert と minimatch の medium の alert が残っていると、step を失敗とせず、2 件の内容を警告する
      Given リポジトリに、glob の重大度が critical の Dependabot の open の alert がある
      And リポジトリに、minimatch の重大度が medium の Dependabot の open の alert がある
      When リリースのワークフローが、`release-check` を実行する
      Then `release-check` の step は成功する
      And 警告に、2 件の alert の番号・パッケージの名前・重大度が表示される
      And 警告に、最も高い重大度として critical が表示される
      And 警告に、Dependabot の alert の一覧の URL が表示される

  @req-release-check-005
  Rule: `release-check` は、もし有効な Dependabot の alert をレート制限以外の原因で確認できないなら、step を失敗とせず、理由を警告としてログに出力する

    @system @scenario-release-check-011
    Scenario: トークンが Dependabot の alert の読み取りを許可されていないと、step を失敗とせず、アクセスの拒否を警告する
      Given リポジトリで、Dependabot の alert が有効になっている
      And ワークフローのトークンが、Dependabot の alert の読み取りを許可されていない
      When リリースのワークフローが、`release-check` を実行する
      Then `release-check` の step は成功する
      And GitHub がアクセスを拒否したことが、警告に表示される

  @req-release-check-006
  Rule: `release-check` は、もしレート制限以外の原因で step を失敗にするなら、残りの種類の alert も確認する

    @system @scenario-release-check-012
    Scenario: code scanning の alert と secret scanning の alert が残っていると、1 回の実行で両方の alert の番号を出力する
      Given リポジトリに、番号が 10 の code scanning の open の alert がある
      And リポジトリに、番号が 4 の secret scanning の open の alert がある
      When リリースのワークフローが、`release-check` を実行する
      Then ログに、code scanning の alert の番号 10 が出力される
      And ログに、secret scanning の alert の番号 4 が出力される

    @system @scenario-release-check-013
    Scenario: トークンが code scanning の alert の読み取りを許可されていなくても、残っている secret scanning の alert の番号を出力する
      Given ワークフローのトークンが、code scanning の alert の読み取りを許可されていない
      And リポジトリに、番号が 4 の secret scanning の open の alert がある
      When リリースのワークフローが、`release-check` を実行する
      Then ログに、secret scanning の alert の番号 4 が出力される

  @req-release-check-007
  Rule: `release-check` は、open の alert が原因で step を失敗にすると、alert の番号・一覧の URL・対応の方法をログに出力する

    @system @scenario-release-check-014
    Scenario: 番号が 10 の code scanning の alert で step が失敗すると、alert を閉じて再実行する案内を出力する
      Given リポジトリに、番号が 10 の code scanning の open の alert がある
      When リリースのワークフローが、`release-check` を実行する
      Then ログに、code scanning の alert の番号 10 が出力される
      And ログに、code scanning の alert の一覧の URL が出力される
      And ログに、alert を修正するか理由を選択して閉じてから再実行する案内が出力される

  @req-release-check-008
  Rule: `release-check` は、確認した alert の種類ごとに、open の alert の件数をログに出力する

    @system @scenario-release-check-015
    Scenario: open の alert が 1 件も無いと、3 種類の alert を 0 件と出力し、step は成功する
      Given リポジトリに、open の alert が 1 件も無い
      When リリースのワークフローが、`release-check` を実行する
      Then `release-check` の step は成功する
      And ログに、Dependabot・code scanning・secret scanning の alert が、それぞれ 0 件と出力される

  @req-release-check-009
  Rule: `release-check` は、出力先のファイルを指定されると、ログに出力した確認の結果をファイルにも保存する

    @system @scenario-release-check-016
    Scenario: code scanning の alert で step が失敗しても、alert の番号をファイルに保存する
      Given リリースのワークフローが、`release-check` の出力先のファイルを指定している
      And リポジトリに、番号が 10 の code scanning の open の alert がある
      When リリースのワークフローが、`release-check` を実行する
      Then 出力先のファイルに、code scanning の alert の番号 10 が保存される

    @system @scenario-release-check-017
    Scenario: 出力先のファイルに前の実行の結果があると、今回の確認の結果だけを保存する
      Given リリースのワークフローが、`release-check` の出力先のファイルを指定している
      And 出力先のファイルに、番号が 9 の code scanning の alert を出力した前の実行の結果がある
      And リポジトリに、番号が 10 の code scanning の open の alert がある
      When リリースのワークフローが、`release-check` を実行する
      Then 出力先のファイルに、code scanning の alert の番号 10 が保存される
      And 出力先のファイルに、前の実行の alert の番号 9 が残らない

  @req-release-check-010
  Rule: `release-check` は、alert を読み取る権限のトークンだけで、ワークフローを実行しているリポジトリの alert を確認する

    @system @scenario-release-check-018
    Scenario: ボードの設定が無いリポジトリでも、残っている code scanning の alert の番号を出力する
      Given リポジトリに、ボードの設定が無い
      And リポジトリに、番号が 10 の code scanning の open の alert がある
      When リリースのワークフローが、`release-check` を実行する
      Then ログに、code scanning の alert の番号 10 が出力される

    @system @scenario-release-check-019
    Scenario: リポジトリを checkout する前に実行しても、残っている code scanning の alert の番号を出力する
      Given リリースのワークフローが、リポジトリをまだ checkout していない
      And リポジトリに、番号が 10 の code scanning の open の alert がある
      When リリースのワークフローが、`release-check` を実行する
      Then ログに、code scanning の alert の番号 10 が出力される
