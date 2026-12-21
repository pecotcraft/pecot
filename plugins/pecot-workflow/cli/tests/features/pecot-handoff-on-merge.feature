@system-integration @sandbox
Feature: pecot-handoff

  @req-pecot-handoff-on-merge-001
  Rule: pecot-handoff.yml は、作成者が bot の PR を引き継がない。ただし、変数 PECOT_HANDOFF_ALLOWED_BOTS に名前を並べた bot の PR は引き継ぐ

    Scenario: 同じリポのブランチの PR をマージすると、handoff の run が pull_request の契機で動き、成功する
      Given 検証用のリポの main に作業ツリーの pecot-handoff の雛形を入れる
      And 雛形の確かめに、検証用のリポにモデルの資格情報があり、main に pecot のプロジェクトの設定がある
      And 雛形の確かめに、検証用のリポの変数 PECOT_HANDOFF_ALLOWED_BOTS が置いてある
      And 雛形の確かめに、親の Epic の無い Issue と、それを閉じる PR がある
      When 利用者が次のコマンドを実行する
        """
        gh pr merge "$CUJ_PR" -R "$CUJ_REPO"
        """
      Then 雛形の pecot-handoff の run が、pull_request の契機で動き、結論が success になる
