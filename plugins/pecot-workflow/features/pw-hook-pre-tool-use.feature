Feature: pre-tool-use-hook

  @PW-HOOK-PRE_TOOL_USE-001
  Rule: PreToolUse フックは、gh の検査が有効なら、gh での PR・Issue の作成か PR のスタックの変更を要求されると、拒否する

    @component-integration @PW-HOOK-PRE_TOOL_USE-001-001
    Scenario: `gh pr create` の別名の `gh pr new` で PR を作成すると、拒否する
      Given pecot-workflow のプラグインが有効になっている
      When Claude が、`gh pr create` の別名の `gh pr new` で PR を作成する
      Then コマンドが拒否される

    @component-integration @PW-HOOK-PRE_TOOL_USE-001-002
    Scenario: リポジトリ `owner/repo` を指定して `gh` で Issue を作成すると、拒否する
      Given pecot-workflow のプラグインが有効になっている
      When Claude が、リポジトリ `owner/repo` を指定して、`gh` で Issue を作成する
      Then コマンドが拒否される

    @component-integration @PW-HOOK-PRE_TOOL_USE-001-003
    Scenario: `gh pr create` のヘルプを表示すると、拒否しない
      Given pecot-workflow のプラグインが有効になっている
      When Claude が、`gh pr create` のヘルプを表示する
      Then コマンドが拒否されない

    @component-integration @PW-HOOK-PRE_TOOL_USE-001-004
    Scenario: `docs` のファイルから文字列 `gh stack` を検索すると、拒否しない
      Given pecot-workflow のプラグインが有効になっている
      When Claude が、`docs` のファイルから、文字列 `gh stack` を検索する
      Then コマンドが拒否されない

  @PW-HOOK-PRE_TOOL_USE-002
  Rule: PreToolUse フックは、コマンドの実行を拒否すると、代わりに使用するスキルを Claude に案内する

    @component-integration @PW-HOOK-PRE_TOOL_USE-002-001
    Scenario: `gh pr create` で PR を作成すると、w-pr スキルを案内する
      Given pecot-w のフックが有効になっている
      When Claude が、`gh pr create` で PR を作成する
      Then 代わりに使用するスキルとして、`/pecot-w:w-pr` が案内される

    @component-integration @PW-HOOK-PRE_TOOL_USE-002-002
    Scenario: `gh issue create` で Issue を作成すると、w-ready スキルだけを案内する
      Given pecot-w のフックが有効になっている
      When Claude が、`gh issue create` で Issue を作成する
      Then 代わりに使用するスキルとして、`/pecot-w:w-ready` だけが案内される

    @component-integration @PW-HOOK-PRE_TOOL_USE-002-003
    Scenario: `gh stack submit` でスタックした PR を作成すると、w-pr スキルを案内する
      Given pecot-w のフックが有効になっている
      When Claude が、`gh stack submit` で、スタックした PR を作成する
      Then 代わりに使用するスキルとして、`/pecot-w:w-pr` が案内される

  @PW-HOOK-PRE_TOOL_USE-003
  Rule: PreToolUse フックは、`reviewer-clone-allow` が有効なら、計画のレビュー用の git clone を利用者の確認無しで許可する

    @system-integration @PW-HOOK-PRE_TOOL_USE-003-001
    Scenario: 2 つのリポジトリがあるディレクトリで、clone の保存先を `app` の `.pecot/work/123/reviewer/` にすると、確認無しで許可する
      Given Git リポジトリでないディレクトリ `/home/user` の直下に、リポジトリ `app` と `docs` がある
      When Claude が、計画のレビュー用に、cucumber/gherkin を `app` の `.pecot/work/123/reviewer/` に clone する
      Then 利用者への確認無しで、コマンドが許可される

  @PW-HOOK-PRE_TOOL_USE-004
  Rule: PreToolUse フックは、`tmp-path-warner` が有効なら、`/tmp/` への成果物の保存を要求されると、`.pecot/work/` への保存を案内する

    @component-integration @PW-HOOK-PRE_TOOL_USE-004-001
    Scenario: `/tmp` の下にあるセッションの一時フォルダにファイルを保存すると、保存先を案内しない
      Given Claude Code のセッションの一時フォルダが、`/tmp` の下にある
      When Claude が、ファイル `a.txt` を、セッションの一時フォルダにコピーする
      Then `.pecot/work/` への保存が、案内されない

  @PW-HOOK-PRE_TOOL_USE-005
  Rule: PreToolUse フックは、Claude に pecot-workflow のスキルの実行を要求されると、対象のリポジトリに `.pecot` を作成する

    @system-integration @PW-HOOK-PRE_TOOL_USE-005-001
    Scenario: 2 つのリポジトリがあるディレクトリで Claude が w-ready スキルを実行すると、両方のリポジトリに `.pecot` を作成する
      Given Git リポジトリでないディレクトリ `/home/user` の直下に、リポジトリ `app` と `docs` がある
      And `app` と `docs` に、`.pecot` のディレクトリが無い
      When Claude が、`/home/user` で w-ready スキルを実行する
      Then `app` と `docs` に、`.pecot/.gitignore` が作成される
