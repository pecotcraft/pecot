Feature: 外部インタフェース

  @req-pecot-actions-external-interface-001
  Rule: 利用者は、GitHub App を 1 つだけ作成する。`pecot-github-ops.yml` と `pecot-board-sync.yml` は、同じ変数と secret を使用する。変数は `PECOT_WORKFLOW_APP_CLIENT_ID`、secret は `PECOT_WORKFLOW_APP_PRIVATE_KEY` とする

    @component
    Scenario: 変数が `PECOT_WORKFLOW_APP_CLIENT_ID` だけの場合に PR をマージすると、finish と sync の job が実行される
      Given pecot-board-sync.yml があり、変数 PECOT_WORKFLOW_APP_CLIENT_ID だけが登録されている
      When 同じリポのブランチの PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "closed", "pull_request": {"merged": true, "user": {"type": "User"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then finish の job の if が真になり、finish の job が動く
      And sync の job の if が真になり、sync の job が動く
      And sync の job の App のトークンを発行する step が実行される
      And sync の job の app-token の step が、PECOT_WORKFLOW_APP_CLIENT_ID と PECOT_WORKFLOW_APP_PRIVATE_KEY を読む

    @component-integration
    Scenario: `PECOT_WORKFLOW_APP_*` だけが登録されているリポで workflow-doctor を起動すると、secret と variable の名前の一覧を返す
      Given pecot-github-ops.yml があり、次の変数と secret だけが登録されている
        """
        {"variables": ["PECOT_WORKFLOW_APP_CLIENT_ID"], "secrets": ["PECOT_WORKFLOW_APP_PRIVATE_KEY"]}
        """
      When エージェントが workflow-doctor を起動し、workflow_dispatch の契機で run が起こる
        """
        {"event_name": "workflow_dispatch", "repository": "owner/repo", "actor": "maintainer", "event": {"inputs": {"operation": "workflow-doctor", "request_id": "r1", "params": "{}"}}}
        """
      Then app の job の App のトークンを発行する step がスキップされる
      And app の job の github-ops の action が、PECOT_RESULT の ok が true の行を出力する
      And PECOT_RESULT の result.secrets.complete の値が true になる
      And PECOT_RESULT の result.variables.complete の値が true になる
      And GitHub が、トークンの失効の要求を 1 回受ける
      And github-ops の action の出力に、発行したトークンの値が含まれない

  @req-pecot-actions-external-interface-002
  Rule: モデルの認証の設定を使用するのは、Claude Code を実行する `pecot-review.yml` と `pecot-handoff.yml` だけで、2 つは同じ設定を使用する。pecot の action は、モデルを呼び出さない

    @component
    Scenario: secret CLAUDE_CODE_OAUTH_TOKEN だけを登録して PR を開くと、pecot-review.yml は、その secret で Claude Code を実行する
      Given pecot-review.yml があり、次の変数と secret だけが登録されている
        """
        {"variables": [], "secrets": ["CLAUDE_CODE_OAUTH_TOKEN"]}
        """
      When 同じリポのブランチの PR が開かれ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "opened", "pull_request": {"draft": false, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then review の job が、secret CLAUDE_CODE_OAUTH_TOKEN だけを Claude Code の認証に使用する

    @component
    Scenario: 同じ secret だけを登録して PR をマージすると、pecot-handoff.yml も、その secret で Claude Code を実行する
      Given pecot-handoff.yml があり、次の変数と secret だけが登録されている
        """
        {"variables": [], "secrets": ["CLAUDE_CODE_OAUTH_TOKEN"]}
        """
      When 同じリポのブランチの PR がマージされ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "closed", "pull_request": {"merged": true, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then handoff の job が、secret CLAUDE_CODE_OAUTH_TOKEN だけを Claude Code の認証に使用する

    @component
    Scenario: secret CLAUDE_CODE_OAUTH_TOKEN を登録して workflow-doctor を起動しても、github-ops の action は secret の値を受け取らない
      Given pecot-github-ops.yml があり、次の変数と secret だけが登録されている
        """
        {"variables": ["PECOT_WORKFLOW_APP_CLIENT_ID"], "secrets": ["PECOT_WORKFLOW_APP_PRIVATE_KEY", "CLAUDE_CODE_OAUTH_TOKEN"]}
        """
      When エージェントが workflow-doctor を起動し、workflow_dispatch の契機で run が起こる
        """
        {"event_name": "workflow_dispatch", "repository": "owner/repo", "repository_owner": "owner", "actor": "maintainer", "event": {"repository": {"name": "repo"}, "inputs": {"operation": "workflow-doctor", "request_id": "r1", "params": "{}"}}}
        """
      Then pecot の action の step は、どれも secret CLAUDE_CODE_OAUTH_TOKEN の値を受け取らない

    @component
    Scenario: secret CLAUDE_CODE_OAUTH_TOKEN を登録して PR を開いても、review-finish の action は secret の値を受け取らない
      Given pecot-review.yml があり、次の変数と secret だけが登録されている
        """
        {"variables": [], "secrets": ["CLAUDE_CODE_OAUTH_TOKEN"]}
        """
      When 同じリポのブランチの PR が開かれ、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "repository_owner": "owner", "actor": "maintainer", "server_url": "https://github.com", "event": {"action": "opened", "repository": {"name": "repo"}, "pull_request": {"draft": false, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then pecot の action の step は、どれも secret CLAUDE_CODE_OAUTH_TOKEN の値を受け取らない

    @system
    Scenario: モデルの認証の設定が無いリポジトリでも、link-branch は成功する
      Given 利用者のリポに、`pecot-github-ops.yml` と、紐づくブランチの無い Issue がある
      And secret `CLAUDE_CODE_OAUTH_TOKEN` と変数 `PECOT_AGENT_ANTHROPIC_*` は登録されていない
      When スキルが、`operation` に `link-branch` を指定して `pecot-github-ops.yml` を起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}, "inputs": {"operation": "link-branch", "request_id": "r1", "params": "{\"issue\": 12, \"branch\": \"feature/12\"}"}}}
        """
      Then 結果の `ok` が true になり、作成されたブランチの名前が入る

    @system
    Scenario: モデルの認証の設定が無いリポジトリでも、ボードの同期は成功する
      Given 利用者のリポに、`pecot-board-sync.yml` がある
      And secret `CLAUDE_CODE_OAUTH_TOKEN` と変数 `PECOT_AGENT_ANTHROPIC_*` は登録されていない
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then board-sync の action が実行され、成功する

  @req-pecot-actions-external-interface-003
  Rule: pecot の action は、利用者の設定か入力の誤りによって失敗すると、step を失敗にし、原因を `error:` から始まる行としてログに出力する

    @component-integration
    Scenario: input の値が誤っていると、処理を実行せずに step を失敗にし、誤りのある項目の名前をログに出力する
      Given 利用者の作成したワークフローが、session-finish の action に `dry-run: yes` を指定している
      When そのワークフローの session-finish の action の step が、次の with で実行される
        """
        {"token": "token-of-the-workflow", "pr": "21", "dry-run": "yes"}
        """
      Then session-finish の action の step が失敗する
      And session-finish の action のログに、`error: invalid input:` で始まる行と、`dry_run` が出力される
      And GitHub は、session-finish の action から要求を受けない

    @component-integration
    Scenario: github-ops の params が JSON でないと、ok が false の結果と error の行を出力し、step を失敗にする
      Given pecot-github-ops.yml がある
      When エージェントが params に JSON でない文字列を指定して link-branch を起動し、workflow_dispatch の契機で run が起こる
        """
        {"event_name": "workflow_dispatch", "repository": "owner/repo", "actor": "maintainer", "token": "token-of-the-run", "event": {"inputs": {"operation": "link-branch", "request_id": "r1", "params": "{issue:"}}}
        """
      Then github-token の job の github-ops の action が、PECOT_RESULT の ok が false の行を出力する
      And github-ops の action のログに、`error: params is not JSON` の行が出力される
      And github-ops の action の step が失敗する

  @req-pecot-actions-external-interface-004
  Rule: `libs/actions` の開発者向けのコマンドは、定義の無い引数を 1 つ目に指定するか必須の引数を指定しないと、ファイルを変更せずに使い方を表示し、終了コード 2 で終了する

    @system
    Scenario: `sync-templates` に定義の無い引数を指定すると、使い方を表示して終了コード 2 で終了する
      Given `actions/workflows/` のワークフローと、pecot-workflow が利用者に配布する写しが異なっている
      When 開発者が `pnpm --dir libs/actions run sync-templates --fix` を実行する
        """
        pnpm --dir libs/actions run sync-templates --fix
        """
      Then `error: usage: pnpm run sync-templates --check | --write` と表示される
      And コマンドが終了コード 2 で終了する
      And 写しは変更されない

    @system
    Scenario: `issue-surface-extract.ts` に `--out` を指定しないと、使い方を表示して終了コード 2 で終了する
      Given `plugins/pecot-workflow/interface/github-issue-surface.json` がある
      When 開発者が `pnpm --dir libs/actions exec tsx bin/issue-surface-extract.ts` を実行する
        """
        pnpm --dir libs/actions exec tsx bin/issue-surface-extract.ts
        """
      Then `error: usage: issue-surface-extract.ts --out <file> [--api-version <version>]` と表示される
      And コマンドが終了コード 2 で終了する
      And `plugins/pecot-workflow/interface/github-issue-surface.json` は変更されない

    @system
    Scenario: `export-interface.ts` に引数を指定しないと、使い方を表示して終了コード 2 で終了する
      Given `libs/actions/interface/generated.json` がある
      When 開発者が `pnpm --dir libs/actions exec tsx bin/export-interface.ts` を実行する
        """
        pnpm --dir libs/actions exec tsx bin/export-interface.ts
        """
      Then `error: usage: export-interface.ts --check | --write` と表示される
      And コマンドが終了コード 2 で終了する
      And `libs/actions/interface/generated.json` は変更されない

    @system
    Scenario: `sync-template-pins` に定義の無い引数を指定すると、使い方を表示して終了コード 2 で終了する
      Given Dependabot が、`.github/workflows/pecot-review.yml` の `actions/checkout` を v7.0.2 に更新している
      When 開発者が `pnpm --dir libs/actions run sync-template-pins --check` を実行する
        """
        pnpm --dir libs/actions run sync-template-pins --check
        """
      Then `error: usage: pnpm run sync-template-pins --write` と表示される
      And コマンドが終了コード 2 で終了する
      And `actions/workflows/pecot-review.yml` は変更されない

  @req-pecot-actions-external-interface-005
  Rule: pecot の action は、ワークフローを実行している GitHub への要求を、環境変数 `GITHUB_API_URL` と `GITHUB_GRAPHQL_URL` の URL に送信する

    @system
    Scenario: GHE.com のリポジトリで link-branch を起動すると、`https://api.octocorp.ghe.com` に要求を送信し、ブランチを作成する
      Given GHE.com（`https://octocorp.ghe.com`）のリポジトリに、`pecot-github-ops.yml` と、紐づくブランチの無い Issue がある
      And runner の環境変数 `GITHUB_API_URL` に `https://api.octocorp.ghe.com` が設定されている
      And runner の環境変数 `GITHUB_GRAPHQL_URL` に `https://api.octocorp.ghe.com/graphql` が設定されている
      When スキルが、Issue の番号とブランチの名前を指定して、`pecot-github-ops.yml` の link-branch を起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}, "inputs": {"operation": "link-branch", "request_id": "r1", "params": "{\"issue\": 12, \"branch\": \"feature/12\"}"}}}
        """
      Then 指定した名前のブランチが作成される
      And 作成されたブランチが、Issue に紐づく
      And github-ops の action の REST API の要求が、すべて `https://api.octocorp.ghe.com` に届く
      And github-ops の action の GraphQL API の要求が、すべて `https://api.octocorp.ghe.com/graphql` に届く

    @system
    Scenario: GHE.com のリポジトリで自動レビューが失敗すると、review-finish の action は、GHE.com の PR に `Review stopped` のコメントを投稿する
      Given GHE.com（`https://octocorp.ghe.com`）のリポジトリのワークフローが、自動レビューの step の後に review-finish の action を実行する
      And runner の環境変数 `GITHUB_API_URL` に `https://api.octocorp.ghe.com` が設定されている
      And モデルの認証の設定が無く、自動レビューの step が失敗する
      When 開発者が PR を作成する
        """
        {"event_name": "pull_request", "actor": "maintainer", "event": {"action": "opened", "pull_request": {"number": 21}}}
        """
      Then 見出しが `Review stopped` で始まるコメントが、GHE.com の PR に投稿される
      And review-finish の action の要求が、すべて `https://api.octocorp.ghe.com` に届く

    @system
    Scenario: GHE.com のリポジトリでボードを同期すると、`https://api.octocorp.ghe.com` に要求を送信する
      Given GHE.com のリポジトリに、`pecot-board-sync.yml` と、ホストが `octocorp.ghe.com` のプロジェクトの設定がある
      And runner の環境変数 `GITHUB_API_URL` に `https://api.octocorp.ghe.com` が設定されている
      And runner の環境変数 `GITHUB_GRAPHQL_URL` に `https://api.octocorp.ghe.com/graphql` が設定されている
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then board-sync の action の REST API の要求が、すべて `https://api.octocorp.ghe.com` に届く
      And board-sync の action の GraphQL API の要求が、すべて `https://api.octocorp.ghe.com/graphql` に届く

  @req-pecot-actions-external-interface-006
  Rule: board-sync と session-finish は、GitHub への変更の要求の間隔を、1 秒以上にする

    @system
    Scenario: 1 件の Issue の列と Status を変更すると、GitHub が受信する 2 件の変更の要求の間隔が、1 秒以上になる
      Given ボードの Ready の列に、Issue #5 だけを前提とする Issue #1 がある
      And #5 は、マージされた PR が無いまま閉じられている
      And #1 に、ブランチと PR は無い
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then GitHub が、#1 の列を Blocked に変更する要求と、Status を Needs Attention に変更する要求を受信する
      And 2 件の要求を受信した時刻の差が、1 秒以上になる

    @system
    Scenario: Archived のカードが 22 件あると、GitHub が受信する 2 件の削除の要求の間隔が、1 秒以上になる
      Given ボードの Archived の列に、カードが 22 件ある
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then GitHub が、カードの削除の要求を 2 件受信する
      And 2 件の要求を受信した時刻の差が、1 秒以上になる

    @system
    Scenario: マージされた PR の本文に `Closes #12` と `Closes #14` があると、GitHub が受信する 2 件の Issue を閉じる要求の間隔が、1 秒以上になる
      Given 利用者のリポに、`pecot-board-sync.yml` がある
      And ブランチ `feature/12` から、既定のブランチでない `develop` への PR #21 がある
      And #21 の本文に、`Closes #12` と `Closes #14` がある
      And Issue #12 と #14 が開いている
      When 開発者が、#21 をマージする
        """
        {"event_name": "pull_request", "actor": "maintainer", "event": {"action": "closed", "repository": {"default_branch": "main", "name": "demo"}, "pull_request": {"number": 21, "draft": false, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "sha": "cccccccccccccccccccccccccccccccccccccccc", "repo": {"full_name": "acme/demo"}}, "merged": true, "base": {"ref": "develop"}}}}
        """
      Then GitHub が、#12 と #14 を閉じる要求を受信する
      And 2 件の要求を受信した時刻の差が、1 秒以上になる

  @req-pecot-actions-external-interface-007
  Rule: board-sync と session-finish は、GitHub への要求を順番に送信する

    @system
    Scenario: 前提を待つ Issue が 3 件あると、GitHub が、board-sync の各要求を、前の要求への応答の後に受信する
      Given ボードの Blocked の列に、開いた前提を待つ Issue #1・#2・#3 がある
      When 利用者が、`pecot-board-sync.yml` を手動で起動する
        """
        {"event_name": "workflow_dispatch", "actor": "maintainer", "event": {"repository": {"default_branch": "main", "name": "demo"}}}
        """
      Then GitHub が、#1・#2・#3 の前提の読み取りの要求を受信する
      And GitHub が、board-sync の各要求を、前の要求への応答の後に受信する

    @system
    Scenario: マージされた PR の Issue を待つ Issue が 3 件あると、GitHub が、session-finish の各要求を、前の要求への応答の後に受信する
      Given ボードの Blocked の列に、Issue #12 だけを前提とする Issue #13・#14・#15 がある
      And Issue #12・#13・#14・#15 が開いている
      And #13・#14・#15 に、ブランチと PR は無い
      And ブランチ `feature/12` から既定のブランチへの PR #21 がある
      And 利用者が作成したワークフローは、PR がマージされると session-finish の action を実行する
      And そのワークフローは、session-finish の `token` に、ボードを変更できるトークンを指定している
      When 開発者が、#21 をマージする
        """
        {"event_name": "pull_request", "actor": "maintainer", "event": {"action": "closed", "repository": {"default_branch": "main", "name": "demo"}, "pull_request": {"number": 21, "draft": false, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "sha": "cccccccccccccccccccccccccccccccccccccccc", "repo": {"full_name": "acme/demo"}}, "merged": true, "base": {"ref": "main"}}}}
        """
      Then GitHub が、#13・#14・#15 のカードと前提の読み取りの要求を受信する
      And GitHub が、session-finish の各要求を、前の要求への応答の後に受信する
