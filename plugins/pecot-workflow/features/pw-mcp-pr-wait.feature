Feature: pr_wait

  PR の CI の完了か、PR のマージを待つツールです。w-pr が、PR を作成・更新した後に使用します。

  @PW-MCP-PR_WAIT-001
  Rule: pr_wait は、CI の完了を待つ間、CI が完了すると、CI の結果を返す

    @system @PW-MCP-PR_WAIT-001-001
    Scenario: CI が実行中の PR で CI の完了を待つと、CI の完了の後に、CI の成功を返す
      Given GitHub に、CI が実行中の PR がある
      When エージェントが、PR の CI の完了を待つ
      Then CI の完了の後に、CI の成功が返される

    @system-integration @github @PW-MCP-PR_WAIT-001-002
    Scenario: GitHub Actions が CI を実行中の PR で CI の完了を待つと、CI の完了の後に、CI の成功を返す
      Given GitHub に、GitHub Actions が CI を実行中の PR がある
      When エージェントが、PR の CI の完了を待つ
      Then CI の完了の後に、CI の成功が返される

  @PW-MCP-PR_WAIT-005
  Rule: pr_wait は、もし CI のチェックかワークフローの開始が失敗したなら、ほかのチェックの完了を待たずに、CI の失敗を返す

    @component-integration @PW-MCP-PR_WAIT-005-001
    Scenario: `test` の実行中に `lint` が失敗すると、`test` の完了の前に、CI の失敗を返す
      Given PR のチェック `lint` が、失敗している
      And PR のチェック `test` が、実行中になっている
      When エージェントが、PR の CI の完了を待つ
      Then `test` の完了の前に、CI の失敗が返される

    @component-integration @PW-MCP-PR_WAIT-005-002
    Scenario: PR のマージを待つ間に `test` が失敗すると、CI の失敗を返す
      Given PR のチェック `test` が、マージの待ちの間に失敗する
      When エージェントが、PR のマージを待つ
      Then CI の失敗が返される

    @component-integration @PW-MCP-PR_WAIT-005-003
    Scenario: 取り消された `sync` が再び実行されないまま残っていると、CI の失敗を返す
      Given PR のチェック `test` が、成功している
      And PR のチェック `sync` が取り消され、再び実行されていない
      When エージェントが、PR の CI の完了を待つ
      Then CI の失敗が返される

    @component-integration @PW-MCP-PR_WAIT-005-004
    Scenario: `test` が成功し、`deploy` のワークフローを開始できないと、CI の失敗と `deploy` の名前を返す
      Given PR のチェック `test` が、成功している
      And PR の `deploy` のワークフローが、開始に失敗している
      When エージェントが、PR の CI の完了を待つ
      Then CI の失敗が返される
      And 開始に失敗したワークフローとして、`deploy` が返される

  @PW-MCP-PR_WAIT-006
  Rule: pr_wait は、もし PR がマージ先のブランチとコンフリクトしたなら、コンフリクトを返す

    @component-integration @PW-MCP-PR_WAIT-006-001
    Scenario: PR のマージを待つ間に `main` とのコンフリクトが発生すると、コンフリクトを返す
      Given `main` への PR が、マージの待ちの間に `main` とコンフリクトする
      When エージェントが、PR のマージを待つ
      Then コンフリクトが返される

    @component-integration @PW-MCP-PR_WAIT-006-002
    Scenario: CI が失敗した PR が `main` とコンフリクトしていると、先に解消するコンフリクトを返す
      Given `main` への PR が、`main` とコンフリクトしている
      And PR の CI が、失敗している
      When エージェントが、PR の CI の完了を待つ
      Then コンフリクトが返される

  @PW-MCP-PR_WAIT-007
  Rule: pr_wait は、PR の状態の変化を待つ間、もし PR が merge queue から外れたなら、merge queue から外れたことを返す

    @component-integration @PW-MCP-PR_WAIT-007-001
    Scenario: PR のマージを待つ間に PR が merge queue から外れると、merge queue から外れたことを返す
      Given merge queue にある PR が、マージの待ちの間に merge queue から外れる
      When エージェントが、PR のマージを待つ
      Then merge queue から外れたことが返される

    @component-integration @PW-MCP-PR_WAIT-007-002
    Scenario: 待ちの開始の前に merge queue から外れた PR がマージされると、PR のマージを返す
      Given PR が、待ちの開始の前に merge queue から外れている
      And PR が、マージの待ちの間にマージされる
      When エージェントが、PR のマージを待つ
      Then PR のマージが返される

  @PW-MCP-PR_WAIT-008
  Rule: pr_wait は、PR がマージされるか閉じられると、PR の状態を返す

    @component-integration @PW-MCP-PR_WAIT-008-001
    Scenario: 利用者が PR をマージすると、PR のマージを返す
      Given PR が、マージの待ちの間にマージされる
      When エージェントが、PR のマージを待つ
      Then PR のマージが返される

    @component-integration @PW-MCP-PR_WAIT-008-002
    Scenario: 利用者が CI の実行中に PR をマージせずに閉じると、PR が閉じられたことを返す
      Given PR の CI が、実行中になっている
      And PR が、CI の完了の待ちの間に、マージされずに閉じられる
      When エージェントが、PR の CI の完了を待つ
      Then PR の状態として、マージされずに閉じられたことが返される

  @PW-MCP-PR_WAIT-009
  Rule: pr_wait は、CI の実行が残っている間、待ちを続ける

    @system @PW-MCP-PR_WAIT-009-001
    Scenario: `test` の成功の後に実行する `deploy` のチェックがまだ無いと、`deploy` の完了の後に、CI の成功を返す
      Given PR の CI が、`test` の成功の後に `deploy` を実行する
      And `test` が成功し、`deploy` のチェックがまだ作成されていない
      When エージェントが、PR の CI の完了を待つ
      Then `deploy` の完了の後に、CI の成功が返される

    @system-integration @github @PW-MCP-PR_WAIT-009-002
    Scenario: GitHub Actions が `test` の成功の後に `deploy` を実行する PR で CI の完了を待つと、`deploy` の完了の後に、CI の成功を返す
      Given GitHub に、GitHub Actions が `test` の成功の後に `deploy` を実行する PR がある
      When エージェントが、PR の CI の完了を待つ
      Then `deploy` の完了の後に、CI の成功が返される

    @component-integration @PW-MCP-PR_WAIT-009-003
    Scenario: GitHub が CI の実行を開始していないと、CI の完了の後に、CI の成功を返す
      Given PR の CI の実行が作成され、チェックがまだ 1 つも作成されていない
      When エージェントが、PR の CI の完了を待つ
      Then CI の完了の後に、CI の成功が返される

  @PW-MCP-PR_WAIT-010
  Rule: pr_wait は、もし同じワークフローのチェックが同じ commit で再び実行されたなら、後の実行の結果で判定する

    @component-integration @PW-MCP-PR_WAIT-010-001
    Scenario: 取り消された `title` が、PR の本文の編集で再び実行されて成功すると、CI の成功を返す
      Given PR のチェック `title` の 1 回目の実行が、PR の本文の編集で取り消されている
      And `title` の 2 回目の実行が、同じ commit で成功している
      When エージェントが、PR の CI の完了を待つ
      Then CI の成功が返される

    @component-integration @PW-MCP-PR_WAIT-010-002
    Scenario: 失敗した `title` が、PR の題の修正で再び実行されて成功すると、CI の成功を返す
      Given PR のチェック `title` の 1 回目の実行が、PR の題の誤りで失敗している
      And `title` の 2 回目の実行が、同じ commit で成功している
      When エージェントが、PR の CI の完了を待つ
      Then CI の成功が返される

    @component-integration @PW-MCP-PR_WAIT-010-003
    Scenario: 別のワークフローにある同じ名前の `test` が失敗していると、CI の失敗を返す
      Given `unit` のワークフローのチェック `test` が、失敗している
      And `integration` のワークフローのチェック `test` が、`unit` の `test` の後に成功している
      When エージェントが、PR の CI の完了を待つ
      Then CI の失敗が返される

  @PW-MCP-PR_WAIT-003
  Rule: pr_wait は、失敗を許可する CI のチェックを指定されると、そのチェックの失敗を除いて CI の結果を判定する

    @component-integration @PW-MCP-PR_WAIT-003-001
    Scenario: 自動レビューの失敗を許可して、自動レビューだけが失敗した PR の CI の完了を待つと、CI の成功を返す
      Given PR の CI のうち、自動レビューだけが失敗している
      When エージェントが、自動レビューの失敗を許可して、PR の CI の完了を待つ
      Then CI の成功が返される

    @component-integration @PW-MCP-PR_WAIT-003-002
    Scenario: 自動レビューの失敗を許可して、自動レビューだけが失敗した PR のマージを待つと、マージを返す
      Given PR の CI のうち、自動レビューだけが失敗している
      And PR が、マージの待ちの間にマージされる
      When エージェントが、自動レビューの失敗を許可して、PR のマージを待つ
      Then PR のマージが返される

    @component-integration @PW-MCP-PR_WAIT-003-003
    Scenario: `deploy` の失敗を許可して、`deploy` のワークフローを開始できない PR のマージを待つと、マージを返す
      Given PR の `deploy` のワークフローが、開始に失敗している
      And PR が、マージの待ちの間にマージされる
      When エージェントが、`deploy` の失敗を許可して、PR のマージを待つ
      Then PR のマージが返される

  @PW-MCP-PR_WAIT-011
  Rule: pr_wait は、もし GitHub の読み取りが一時的に失敗したなら、待ちを続ける

    @component-integration @PW-MCP-PR_WAIT-011-001
    Scenario: GitHub が 1 回目の読み取りだけにサーバのエラーを返すと、CI の成功を返す
      Given PR の CI が、成功している
      And GitHub が、1 回目の読み取りだけにサーバのエラーを返す
      When エージェントが、PR の CI の完了を待つ
      Then CI の成功が返される

  @PW-MCP-PR_WAIT-012
  Rule: pr_wait は、CI の完了を待つ間、もし PR に CI が無いなら、CI が無いことを返す

    @component-integration @PW-MCP-PR_WAIT-012-001
    Scenario: CI の無いリポジトリの PR で CI の完了を待つと、CI が無いことを返す
      Given CI の無いリポジトリに、PR がある
      When エージェントが、PR の CI の完了を待つ
      Then 結果として、CI の無いことが返される

  @PW-MCP-PR_WAIT-013
  Rule: pr_wait は、待つ時間の上限に達すると、上限に達したことを返す

    @component-integration @PW-MCP-PR_WAIT-013-001
    Scenario: 上限を 1 秒にして実行中の CI の完了を待つと、1 秒後に、上限に達したことを返す
      Given PR の CI が、実行中になっている
      When エージェントが、待つ時間の上限を 1 秒にして、PR の CI の完了を待つ
      Then 1 秒後に、上限に達したことが返される

  @PW-MCP-PR_WAIT-014
  Rule: pr_wait は、もし GitHub の読み取りが続けて失敗したなら、読み取れない理由を返す

    @component-integration @PW-MCP-PR_WAIT-014-001
    Scenario: 存在しない PR の CI の完了を待つと、PR が見つからないことを返す
      Given リポジトリに、PR が 1 件も無い
      When エージェントが、存在しない PR の CI の完了を待つ
      Then 理由として、PR の見つからないことが返される

  @PW-MCP-PR_WAIT-002
  Rule: pr_wait は、MCP の tasks に対応するクライアントから呼び出されると、待ちの結果を task で返す

    @component-integration @PW-MCP-PR_WAIT-002-001
    Scenario: tasks に対応する MCP のクライアントが実行中の CI の完了を待つと、CI の完了の前に task を返す
      Given MCP のクライアントが、tasks に対応している
      And PR の CI が、実行中になっている
      When エージェントが、PR の CI の完了を待つ
      Then CI の完了の前に、task が返される
      And 完了した task の結果として、CI の成功が返される

  @PW-MCP-PR_WAIT-004
  Rule: pr_wait は、GitHub への要求を順番に送信する

    @component-integration @PW-MCP-PR_WAIT-004-001
    Scenario: PR の CI の完了を待つと、GitHub が、pr_wait の各要求を、前の要求への応答の後に受信する
      Given PR の CI が、成功している
      When エージェントが、PR の CI の完了を待つ
      Then GitHub が、チェックの読み取りと commit の status の読み取りの要求を受信する
      And GitHub が、各要求を、前の要求への応答の後に受信する

  @PW-MCP-PR_WAIT-015
  Rule: pr_wait は、GitHub のレート制限に達している間、GitHub に要求を送信しない

    @system @PW-MCP-PR_WAIT-015-001
    Scenario: レート制限が 2 秒後に解除されると、解除の後に読み取りを再開し、CI の成功を返す
      Given PR の CI が、成功している
      And GitHub のレート制限に達していて、2 秒後に解除される
      When エージェントが、PR の CI の完了を待つ
      Then GitHub が、レート制限の解除の前に、次の要求を受信しない
      And CI の成功が返される

  @PW-MCP-PR_WAIT-016
  Rule: pr_wait は、もしレート制限の解除が待つ時間の上限より後なら、解除の時刻を返す

    @system @PW-MCP-PR_WAIT-016-001
    Scenario: 待つ時間の上限が 25 分で、レート制限が 1 時間後に解除されると、25 分を待たずに、解除の時刻を返す
      Given GitHub のレート制限に達していて、1 時間後に解除される
      When エージェントが、待つ時間の上限を 25 分にして、PR の CI の完了を待つ
      Then 25 分を待たずに、レート制限の解除の時刻が返される
