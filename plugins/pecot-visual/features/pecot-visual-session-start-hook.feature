Feature: pecot-visual-session-start-hook

  @req-pecot-visual-session-start-hook-001
  Rule: SessionStart フックは、セッションが開始されると、`.pecotv` の下のドラフトを git の管理の対象から外す

    @system-integration @scenario-pecot-visual-session-start-hook-001
    Scenario: ブランチの切り替えで `.pecotv/.gitignore` が削除されていると、前に作成した図のドラフトを `git status` に表示させない
        Given リポジトリに、前に作成した図のドラフトがある
        And ブランチの切り替えで、`.pecotv/.gitignore` が削除された
        When 利用者が、そのリポジトリでセッションを開始する
        Then 前に作成した図のドラフトが、`git status` に表示されない
        And `.pecotv/.gitignore` のコミットは案内されない
