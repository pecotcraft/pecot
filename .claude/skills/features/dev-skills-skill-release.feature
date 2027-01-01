Feature: release

  @DEV_SKILLS-SKILL-RELEASE-001
  Rule: release スキルは、リリースを release.yml の実行だけで作成し、手元では `nx release` を実行しない

  @DEV_SKILLS-SKILL-RELEASE-002
  Rule: release スキルは、開発者が `/release` を入力したときだけリリースを開始し、エージェントの判断では開始しない

  @DEV_SKILLS-SKILL-RELEASE-003
  Rule: release スキルは、dry-run の計画を開発者に提示し、開発者が明示して承認した後にだけ、本番を起動する

  @DEV_SKILLS-SKILL-RELEASE-004
  Rule: release スキルは、dry-run が成功で終了したときだけ、計画の提示へ進む。失敗・取り消し・スキップで終了したときは、本番を起動しない

  @DEV_SKILLS-SKILL-RELEASE-005
  Rule: release スキルは、本番を、開発者が計画を確認した dry-run と同じ commit から起動する

  @DEV_SKILLS-SKILL-RELEASE-006
  Rule: release スキルは、リリースが main への反映で失敗しても、エージェントが main へ push せず、main への反映を開発者に依頼する

  @DEV_SKILLS-SKILL-RELEASE-007
  Rule: release スキルは、リリースが完了すると、発行したタグ・GitHub Release の URL・main への反映の結果を報告する

  @DEV_SKILLS-SKILL-RELEASE-008
  Rule: release スキルは、npm への公開のやり直しを依頼されると、npm パッケージが無い Release のタグを指定して `attach-mcp-tgz.yml` を起動する

  @DEV_SKILLS-SKILL-RELEASE-009
  Rule: release スキルは、もし `attach-mcp-tgz.yml` が脆弱性の確認で失敗したなら、脆弱性を修正した新しいバージョンのリリースを案内する
