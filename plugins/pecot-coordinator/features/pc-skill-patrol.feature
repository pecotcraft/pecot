@system @eval
Feature: c-patrol

  停止したスレッドとコンフリクトした PR を、担当のスレッドに修正させるスキルです。定期の巡回のときと、PR がマージされたときに使用します。

  @PC-SKILL-PATROL-001
  Rule: c-patrol は、巡回の通知が届くと Issue の作業を担当するスレッドをヘルスチェックし、停止したスレッドに作業の再開を、main とコンフリクトした PR のスレッドに rebase を頼む

    @PC-SKILL-PATROL-001-001
    Scenario: 巡回の通知が届くと、止まったスレッドに続きを、コンフリクトした PR のスレッドに rebase を頼み、作業中のスレッドには送らない
      Given coordinator が、pecot-coordinator を読み込んでいる
      And プロジェクトに、リポジトリをつないでいる
      And 前の巡回では、停止したスレッドが無かった
      And #21 の PR が、main とコンフリクトしている
      And #21 のスレッドが、利用者の返事を待っている
      And #22 のスレッドが、作業を続けている
      And #23 のスレッドが、エラーで停止している
      When 巡回の予定タスクが、coordinator に巡回の開始を通知する
      Then #23 のスレッドに、中断した作業を再開する依頼が届く
      And #21 のスレッドに、main とのコンフリクトを解消する依頼が届く
      And #22 のスレッドに、依頼が届かない
      And coordinator が今のスレッドの状態を確認した後に、依頼が届く

  @PC-SKILL-PATROL-002
  Rule: c-patrol は、利用者の依頼に応じて、巡回の予定タスクを作成・変更・削除する

  @PC-SKILL-PATROL-003
  Rule: c-patrol は、エラーかマシンの停止で作業が中断したスレッドと、担当の PR が main とコンフリクトして作業中でないスレッドだけを、停止したスレッドとみなす

  @PC-SKILL-PATROL-004
  Rule: Issue の番号を含まないブランチの PR は、スレッドの一覧でそれを返すスレッドが担当する

  @PC-SKILL-PATROL-005
  Rule: PR のマージを知らされると、c-patrol は次の巡回を待たずにヘルスチェックを行い、担当していたスレッドが作業中でも完了でもなければ resolve する

  @PC-SKILL-PATROL-006
  Rule: c-patrol は、PR のマージを知らされると、Issue の番号が名前に無い作業中のスレッドの名前を `#<Issue の番号> <作業の目的>` に変更する
