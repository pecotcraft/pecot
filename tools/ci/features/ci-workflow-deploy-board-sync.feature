Feature: ボードを同期する Lambda の本番への反映

  @CI-WORKFLOW-DEPLOY_BOARD_SYNC-001
  Rule: deploy-board-sync.yml は、ボードを同期する Lambda の変更が main にマージされると、本番の Lambda を main の内容に更新する

    @system @CI-WORKFLOW-DEPLOY_BOARD_SYNC-001-001
    Scenario: AWS SDK を 3.1200.0 から 3.1201.0 に更新する PR をマージすると、本番の Lambda が 3.1201.0 を使用する
      Given 本番の Lambda が、AWS SDK の 3.1200.0 を使用している
      When 管理者が、AWS SDK を 3.1201.0 に更新する PR を main にマージする
      Then 本番の Lambda が、AWS SDK の 3.1201.0 を使用する

    @system @CI-WORKFLOW-DEPLOY_BOARD_SYNC-001-002
    Scenario: webhook への応答を「queued」から「accepted」に変更する PR をマージすると、本番の Lambda が「accepted」を返す
      Given 本番の Lambda が、webhook に「queued」を返す
      When 管理者が、応答を「accepted」に変更する PR を main にマージする
      Then 本番の Lambda が、webhook に「accepted」を返す

    @system @CI-WORKFLOW-DEPLOY_BOARD_SYNC-001-003
    Scenario: 実行時間の上限を 120 秒にする PR をマージすると、本番の Lambda の上限が 120 秒になる
      Given 本番の Lambda の実行時間の上限が 90 秒になっている
      When 管理者が、上限を 120 秒に変更する PR を main にマージする
      Then 本番の Lambda の実行時間の上限が 120 秒になる

    @system-integration @aws @CI-WORKFLOW-DEPLOY_BOARD_SYNC-001-004
    Scenario: テスト用の AWS で応答と実行時間の上限を変更すると、Lambda のコードと設定が両方とも更新される
      Given テスト用の AWS に、「queued」を返し、実行時間の上限が 90 秒の Lambda がある
      When 管理者が、応答を「accepted」に、上限を 120 秒に変更して、テスト用の AWS を更新する
      Then テスト用の AWS の Lambda が「accepted」を返す
      And テスト用の AWS の Lambda の実行時間の上限が 120 秒になる

  @CI-WORKFLOW-DEPLOY_BOARD_SYNC-002
  Rule: deploy-board-sync.yml は、更新をやり直されると、本番の Lambda を main の最新の内容に更新する

    @system @CI-WORKFLOW-DEPLOY_BOARD_SYNC-002-001
    Scenario: AWS が更新を拒否した後に、更新をやり直すと、本番の Lambda が「accepted」を返す
      Given main の Lambda の応答が「accepted」になっている
      And 前の更新が失敗し、本番の Lambda が、webhook に「queued」を返す
      When 管理者が、main で本番の更新を開始する
      Then 本番の Lambda が、webhook に「accepted」を返す

    @system @CI-WORKFLOW-DEPLOY_BOARD_SYNC-002-002
    Scenario: 応答が「queued」だったときの実行を再実行しても、本番の Lambda が「accepted」を返す
      Given main と本番の Lambda の応答が「accepted」になっている
      And 応答が「queued」だったときに、本番を更新した実行がある
      When 管理者が、その実行を再実行する
      Then 本番の Lambda が、webhook に「accepted」を返す

  @CI-WORKFLOW-DEPLOY_BOARD_SYNC-003
  Rule: deploy-board-sync.yml は、もし本番の更新に失敗したなら、本番の Lambda を更新前の内容に戻す

    @system @CI-WORKFLOW-DEPLOY_BOARD_SYNC-003-001
    Scenario: 応答を「accepted」に変更する更新を AWS が拒否すると、本番の Lambda が「queued」を返す
      Given 本番の Lambda が、webhook に「queued」を返す
      And 本番の Lambda の実行時間の上限が 90 秒になっている
      And AWS が、10000 秒の上限を拒否する
      When 管理者が、応答を「accepted」に、上限を 10000 秒に変更する PR を main にマージする
      Then 本番の Lambda が、webhook に「queued」を返す
      And 本番の Lambda の実行時間の上限が 90 秒になる

    @system-integration @aws @CI-WORKFLOW-DEPLOY_BOARD_SYNC-003-002
    Scenario: テスト用の AWS が 10000 秒の上限を拒否すると、Lambda のコードと設定が両方とも更新前の内容に戻る
      Given テスト用の AWS に、「queued」を返し、実行時間の上限が 90 秒の Lambda がある
      When 管理者が、応答を「accepted」に、上限を 10000 秒に変更して、テスト用の AWS を更新する
      Then テスト用の AWS の更新が失敗する
      And テスト用の AWS の Lambda が「queued」を返す
      And テスト用の AWS の Lambda の実行時間の上限が 90 秒になる

  @CI-WORKFLOW-DEPLOY_BOARD_SYNC-004
  Rule: deploy-board-sync.yml は、もし本番の更新に失敗したなら、失敗を 1 件の Issue でリポジトリの管理者に通知する

    @system @CI-WORKFLOW-DEPLOY_BOARD_SYNC-004-001
    Scenario: AWS が本番の更新を拒否すると、管理者を担当者にした Issue を作成する
      Given 本番の更新の失敗を知らせる Issue が無い
      And AWS が、本番の Lambda の更新を拒否する
      When 管理者が、ボードを同期する Lambda を変更する PR を main にマージする
      Then 本番の更新の失敗を知らせる Issue が作成される
      And Issue の担当者が、リポジトリの管理者になる
      And Issue に、更新に失敗した実行へのリンクが表示される

    @system @CI-WORKFLOW-DEPLOY_BOARD_SYNC-004-002
    Scenario: 失敗を知らせる Issue が開いている間に次の更新も失敗すると、同じ Issue にコメントを追加する
      Given 本番の更新の失敗を知らせる、開いている Issue がある
      And AWS が、本番の Lambda の更新を拒否する
      When 管理者が、ボードを同期する Lambda を変更する PR を main にマージする
      Then 開いている Issue に、新しい実行へのリンクのコメントが追加される
      And 失敗を知らせる Issue が 1 件のままになる

    @system-integration @github @sandbox-exclusive @CI-WORKFLOW-DEPLOY_BOARD_SYNC-004-003
    Scenario: テスト環境のリポで更新の失敗を 2 回通知すると、1 件の Issue に 2 回目の失敗のコメントが追加される
      Given テスト環境のリポに、本番の更新の失敗を知らせる Issue が無い
      When GitHub が、本番の更新の失敗の通知を 2 回実行する
      Then テスト環境のリポに、失敗を知らせる Issue が 1 件だけ作成される
      And その Issue の担当者が、リポジトリの管理者になる
      And その Issue に、2 回目の実行へのリンクのコメントが追加される

  @CI-WORKFLOW-DEPLOY_BOARD_SYNC-005
  Rule: deploy-board-sync.yml は、失敗を知らせる Issue が開いている間、本番の更新に成功すると、その Issue を閉じる

    @system @CI-WORKFLOW-DEPLOY_BOARD_SYNC-005-001
    Scenario: 失敗の後の更新に成功すると、失敗を知らせる Issue を閉じる
      Given 本番の更新の失敗を知らせる、開いている Issue がある
      When 管理者が、AWS が受け付ける変更の PR を main にマージする
      Then 失敗を知らせる Issue が閉じる

    @system-integration @github @sandbox-exclusive @CI-WORKFLOW-DEPLOY_BOARD_SYNC-005-002
    Scenario: テスト環境のリポで、失敗の後に更新の成功を通知すると、失敗を知らせる Issue が閉じる
      Given テスト環境のリポに、本番の更新の失敗を知らせる、開いている Issue がある
      When GitHub が、本番の更新の成功を通知する
      Then テスト環境のリポで、その Issue が閉じる
