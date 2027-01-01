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

  @req-pecot-visual-session-start-hook-002
  Rule: SessionStart フックは、`.pecotv/.gitignore` を作成する対象のリポジトリを、Claude の作業ディレクトリ、セッションを開始したディレクトリの順序で決定する

  @req-pecot-visual-session-start-hook-003
  Rule: SessionStart フックは、もし `.pecotv/.gitignore` の作成先を決定できないなら、セッションを開始したディレクトリの直下のすべてのリポジトリを対象にする

  @req-pecot-visual-session-start-hook-004
  Rule: SessionStart フックは、git が `.pecotv/.gitignore` を追跡している間、内容を変更しない

    @system-integration @scenario-pecot-visual-session-start-hook-002
    Scenario: 利用者が変更した `.pecotv/.gitignore` を git が追跡していると、内容を変更しない
        Given 利用者が変更した `.pecotv/.gitignore` を、git が追跡している
        When 利用者が、そのリポジトリでセッションを開始する
        Then `.pecotv/.gitignore` の内容は変わらない
        And `.pecotv/.gitignore` の修正は案内されない
