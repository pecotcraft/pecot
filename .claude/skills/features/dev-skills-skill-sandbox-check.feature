Feature: sandbox-check

  @DEV_SKILLS-SKILL-SANDBOX_CHECK-001
  Rule: sandbox-check は、GitHub に書き込む変更を、マージの前に、テスト環境のリポとボードで確認する

  @DEV_SKILLS-SKILL-SANDBOX_CHECK-002
  Rule: sandbox-check は、確認のための Issue・PR・ブランチを、テスト環境のリポとボードだけに作成し、`pecotcraft/pecot` とそのボードには作成しない

  @DEV_SKILLS-SKILL-SANDBOX_CHECK-003
  Rule: sandbox-check は、テスト環境の設定が `pecotcraft/pecot` の設定と一致している状態でだけ、確認する。エージェントが修正できない設定の差異は、開発者に修正を依頼する

  @DEV_SKILLS-SKILL-SANDBOX_CHECK-004
  Rule: sandbox-check は、確認のために変更したテスト環境のワークフローと変数を、確認の後に元の内容に戻す

  @DEV_SKILLS-SKILL-SANDBOX_CHECK-005
  Rule: sandbox-check は、確認が完了すると、その確認で作成した PR と Issue を閉じ、ブランチと clone を削除する。ほかの Issue の確認で作成されたものは変更しない

  @DEV_SKILLS-SKILL-SANDBOX_CHECK-006
  Rule: sandbox-check は、ワークフローの実行の完了を待つ間、実行の状態を 30 秒以上の間隔で読み取る
