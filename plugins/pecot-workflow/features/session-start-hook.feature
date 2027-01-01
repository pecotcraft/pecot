Feature: session-start-hook

  @req-session-start-hook-001
  Rule: SessionStart フックは、`git-sync` が有効なら、セッションが開始されると、対象のリポジトリで `git pull` を実行する

    @system-integration @scenario-session-start-hook-001
    Scenario: 未コミットの変更が無いと、remote の新しいコミットを取り込み、同期したブランチ `main` を Claude に伝える
      Given リポジトリの `hooks-config.json` で、`git-sync` が有効になっている
      And remote の `main` に、新しいコミットがある
      And リポジトリに、未コミットの変更が無い
      When 利用者が、Claude Code のセッションを開始する
      Then リポジトリの `main` が、remote の `main` と同じコミットになる
      And `main` を remote と同期したことが、Claude に伝わる

    @system-integration @scenario-session-start-hook-002
    Scenario: ステージしていない変更があると、remote の新しいコミットを取り込まない
      Given リポジトリの `hooks-config.json` で、`git-sync` が有効になっている
      And remote の `main` に、新しいコミットがある
      And リポジトリに、ステージしていない変更がある
      When 利用者が、Claude Code のセッションを開始する
      Then リポジトリの `main` のコミットが、変化しない
      And remote と同期したことが、Claude に伝わらない

    @system-integration @scenario-session-start-hook-003
    Scenario: ステージした変更だけがあっても、remote の新しいコミットを取り込まない
      Given リポジトリの `hooks-config.json` で、`git-sync` が有効になっている
      And remote の `main` に、新しいコミットがある
      And リポジトリに、ステージした変更だけがある
      When 利用者が、Claude Code のセッションを開始する
      Then リポジトリの `main` のコミットが、変化しない
      And remote と同期したことが、Claude に伝わらない

    @system-integration @scenario-session-start-hook-004
    Scenario: remote に接続できなくても、接続できなかった理由を出力し、セッションを開始する
      Given リポジトリの `hooks-config.json` で、`git-sync` が有効になっている
      And remote の URL が、存在しないリポジトリを指している
      When 利用者が、Claude Code のセッションを開始する
      Then remote に接続できなかった理由が出力される
      And セッションが開始される
      And remote と同期したことが、Claude に伝わらない

    @system-integration @scenario-session-start-hook-005
    Scenario: `git-sync` を設定していないと、remote の新しいコミットを取り込まない
      Given リポジトリに、`hooks-config.json` が無い
      And remote の `main` に、新しいコミットがある
      When 利用者が、Claude Code のセッションを開始する
      Then リポジトリの `main` のコミットが、変化しない

    @system-integration @scenario-session-start-hook-006
    Scenario: 会話をコンパクションすると、remote の新しいコミットを取り込まない
      Given リポジトリの `hooks-config.json` で、`git-sync` が有効になっている
      And remote の `main` に、新しいコミットがある
      When Claude Code が、会話をコンパクションする
      Then リポジトリの `main` のコミットが、変化しない

    @system-integration @scenario-session-start-hook-007
    Scenario: 2 つのリポジトリがあるディレクトリで、`app` だけの `git-sync` を有効にすると、`app` だけを最新にする
      Given Git リポジトリでないディレクトリ `/home/user` の直下に、リポジトリ `app` と `docs` がある
      And `app` の `hooks-config.json` で、`git-sync` が有効になっている
      And `docs` に、`hooks-config.json` が無い
      And `app` と `docs` の remote の `main` に、新しいコミットがある
      When 利用者が、`/home/user` で Claude Code のセッションを開始する
      Then `app` の `main` が、remote の `main` と同じコミットになる
      And `docs` の `main` のコミットが、変化しない

    @system @scenario-session-start-hook-008
    Scenario: 作業中のブランチ `feat/demo/12` でセッションを開始すると、`git pull` を 1 回実行し、同期したブランチを Claude に伝える
      Given リポジトリの `hooks-config.json` で、`git-sync` が有効になっている
      And リポジトリで、ブランチ `feat/demo/12` がチェックアウトされている
      And リポジトリに、未コミットの変更が無い
      When 利用者が、Claude Code のセッションを開始する
      Then リポジトリで、`git pull` が 1 回実行される
      And `feat/demo/12` を remote と同期したことが、Claude に伝わる

    @system @scenario-session-start-hook-009
    Scenario: ステージした変更だけがあると、`git pull` を実行しない
      Given リポジトリの `hooks-config.json` で、`git-sync` が有効になっている
      And リポジトリに、ステージした変更だけがある
      When 利用者が、Claude Code のセッションを開始する
      Then リポジトリで、`git pull` が実行されない
      And remote と同期したことが、Claude に伝わらない

  @req-session-start-hook-002
  Rule: SessionStart フックは、`session-start-common` が有効なら、`.pecot` の下のファイルのうち、プロジェクトとフックの設定だけを git の管理の対象にする

    @system-integration @scenario-session-start-hook-010
    Scenario: フックの設定ファイル `hooks-config.json` を作成すると、git の管理の対象になる
      Given リポジトリに、`.pecot` のディレクトリがある
      And 利用者が、Claude Code のセッションを開始した
      And リポジトリの `.pecot/config` に、`hooks-config.json.sample` がある
      When 利用者が、リポジトリに `.pecot/config/hooks-config.json` を作成する
      Then git の追跡していないファイルの一覧に、`.pecot/config/hooks-config.json` が表示される
      And git の追跡していないファイルの一覧に、`hooks-config.json.sample` が表示されない

    @system-integration @scenario-session-start-hook-011
    Scenario: `.pecot` のディレクトリがあると、プロジェクトの設定ファイルを管理の対象にし、作業ファイルとログを対象から外す
      Given リポジトリに、`.pecot` のディレクトリがある
      When 利用者が、Claude Code のセッションを開始する
      Then リポジトリに、`.pecot/.gitignore` が作成される
      And プロジェクトの設定ファイル `.pecot/config/projects/x.json` を、git が無視しない
      And `.pecot` の次のパスを、git が無視する
        | パス                            | 種類               |
        | tmp/debug/plan-post-flow.log    | ファイル           |
        | tmp/.session-start-common.lock  | ファイル           |
        | state/x.json                    | ファイル           |
        | README.md                       | ファイル           |
        | CHANGELOG.md                    | ファイル           |
        | config/hooks-config.json.sample | ファイル           |
        | config/hosts.json               | ファイル           |
        | config/.env                     | ファイル           |
        | config/projects/.active         | ファイル           |
        | .gitignore                      | ファイル           |
        | work                            | シンボリックリンク |

    @system-integration @scenario-session-start-hook-012
    Scenario: `.pecot` のディレクトリが無いと、`.pecot` を作成しない
      Given リポジトリに、`.pecot` のディレクトリが無い
      When 利用者が、Claude Code のセッションを開始する
      Then リポジトリに、`.pecot` のディレクトリが作成されない

    @system-integration @scenario-session-start-hook-013
    Scenario: 会話をコンパクションしても、`.pecot/.gitignore` を作成する
      Given リポジトリに、`.pecot` のディレクトリがある
      When Claude Code が、会話をコンパクションする
      Then リポジトリに、`.pecot/.gitignore` が作成される

    @system-integration @scenario-session-start-hook-014
    Scenario: 設定ファイルを管理の対象にしていない、git が追跡していない `.pecot/.gitignore` があると、上書きする
      Given リポジトリに、設定ファイルを管理の対象にしていない、git が追跡していない `.pecot/.gitignore` がある
      When 利用者が、Claude Code のセッションを開始する
      Then リポジトリの `.pecot/.gitignore` が、設定ファイルを管理する内容に変わる

    @system-integration @scenario-session-start-hook-015
    Scenario: git が追跡している `.pecot/.gitignore` があると、変更しない
      Given リポジトリに、git が追跡している `.pecot/.gitignore` がある
      When 利用者が、Claude Code のセッションを開始する
      Then リポジトリの `.pecot/.gitignore` の内容が、変化しない
      And git の変更の一覧に、何も表示されない

    @system @scenario-session-start-hook-016
    Scenario: 会話をコンパクションしても、git が追跡している `.pecot/.gitignore` を変更しない
      Given リポジトリに、git が追跡している `.pecot/.gitignore` がある
      When Claude Code が、会話をコンパクションする
      Then リポジトリの `.pecot/.gitignore` の内容が、変化しない
