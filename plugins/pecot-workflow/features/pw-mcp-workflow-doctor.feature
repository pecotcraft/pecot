Feature: workflow_doctor

  pecot-actions のワークフローに必要なファイルと設定の不足と、解消する手順を返すツールです。ワークフローを導入した後か、ワークフローが動作しないときに、エージェントが使用します。

  @PW-MCP-WORKFLOW_DOCTOR-006
  Rule: `workflow_doctor` は、もしワークフローのファイルが既定のブランチに無いなら、ファイルの不足と、導入の手順を返す

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-006-001
    Scenario: 自動レビューのファイルがどのブランチにも無いと、ファイルの作成と、既定のブランチへのマージを案内する
      Given リポジトリのどのブランチにも、`pecot-review.yml` が無い
      When エージェントが、自動レビューに必要な設定を確認する
      Then `pecot-review.yml` が、不足していると判定される
      And `pecot-review.yml` を作成し、既定のブランチにマージする手順が案内される

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-006-002
    Scenario: 自動レビューのファイルが作業中のブランチだけにあると、既定のブランチへのマージを案内する
      Given 作業中のブランチに、`pecot-review.yml` がある
      And 既定のブランチに、`pecot-review.yml` が無い
      When エージェントが、自動レビューに必要な設定を確認する
      Then `pecot-review.yml` が、不足していると判定される
      And 作業中のブランチの `pecot-review.yml` を、既定のブランチにマージするように案内される

  @PW-MCP-WORKFLOW_DOCTOR-007
  Rule: `workflow_doctor` は、もし既定のブランチのワークフローのファイルに更新が必要なら、そのファイルと、更新の手順を返す

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-007-001
    Scenario: 引き継ぎのファイルが 1 つ前の版だと、ファイルの更新と、既定のブランチへのマージを案内する
      Given 既定のブランチの `pecot-handoff.yml` が、プラグインの版の 1 つ前の版になっている
      When エージェントが、引き継ぎに必要な設定を確認する
      Then `pecot-handoff.yml` の更新が必要と判定される
      And `pecot-handoff.yml` を更新し、既定のブランチにマージする手順が案内される

  @PW-MCP-WORKFLOW_DOCTOR-004
  Rule: `workflow_doctor` は、もしワークフローに必要な secret か variable が登録されていないなら、不足する名前と、登録の手順を返す

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-004-001
    Scenario: 自動レビューで Claude の認証が登録されていないと、`CLAUDE_CODE_OAUTH_TOKEN` の作成と登録を案内する
      Given 既定のブランチに、`pecot-review.yml` がある
      And Claude の認証の secret と variable が、1 つも登録されていない
      When エージェントが、自動レビューに必要な設定を確認する
      Then `CLAUDE_CODE_OAUTH_TOKEN` か、Claude Platform の認証の variable 4 つが、不足していると判定される
      And Claude Code のトークンを作成し、`CLAUDE_CODE_OAUTH_TOKEN` に登録する手順が案内される

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-004-002
    Scenario: github-ops で App の鍵が登録されていないと、組織の鍵の公開先を変更する手順と、App を作成する手順を案内する
      Given 既定のブランチに、`pecot-github-ops.yml` がある
      And App の鍵が、登録されていない
      When エージェントが、github-ops に必要な設定を確認する
      Then `PECOT_WORKFLOW_APP_CLIENT_ID` と `PECOT_WORKFLOW_APP_PRIVATE_KEY` が、不足していると判定される
      And 組織に鍵がある場合の手順として、鍵の公開先へのリポジトリの追加が案内される
      And 組織に鍵が無い場合の手順として、App の作成が案内される

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-004-003
    Scenario: github-ops で App の秘密鍵だけが登録されていないと、登録済みの App の秘密鍵を作成する手順を案内する
      Given 既定のブランチに、`pecot-github-ops.yml` がある
      And `PECOT_WORKFLOW_APP_CLIENT_ID` が、登録されている
      And `PECOT_WORKFLOW_APP_PRIVATE_KEY` が、登録されていない
      When エージェントが、github-ops に必要な設定を確認する
      Then `PECOT_WORKFLOW_APP_PRIVATE_KEY` だけが、不足していると判定される
      And 登録済みの App の設定画面で秘密鍵を作成し、`PECOT_WORKFLOW_APP_PRIVATE_KEY` に登録する手順が案内される
      And App の作成が、案内されない

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-004-004
    Scenario: ボードの同期で App の鍵と PAT がどちらも登録されていないと、App の手順と、PAT の手順を案内する
      Given 既定のブランチに、`pecot-board-sync.yml` がある
      And App の鍵と PAT が、どちらも登録されていない
      When エージェントが、ボードの同期に必要な設定を確認する
      Then App の鍵か PAT が、不足していると判定される
      And App を作成して、鍵を登録する手順が案内される
      And ボードの owner が個人のアカウントか、リポジトリの owner と異なる場合の手順として、PAT の登録が案内される

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-004-005
    Scenario: ボードの同期で PAT を使用する設定なのに PAT が登録されていないと、App の鍵が登録されていても、PAT の不足を返す
      Given 既定のブランチに、`pecot-board-sync.yml` がある
      And App の鍵が、`PECOT_WORKFLOW_APP_*` の名前で登録されている
      And App の代わりに PAT を使用する variable `PECOT_BOARD_SYNC_USE_PAT` が、登録されている
      And PAT の secret `PECOT_BOARD_SYNC_TOKEN` が、登録されていない
      When エージェントが、ボードの同期に必要な設定を確認する
      Then `PECOT_BOARD_SYNC_TOKEN` が、不足していると判定される
      And `PECOT_BOARD_SYNC_TOKEN` に PAT を登録するか、App を使用するために `PECOT_BOARD_SYNC_USE_PAT` を削除するように案内される

  @PW-MCP-WORKFLOW_DOCTOR-002
  Rule: `workflow_doctor` は、もし App のインストールの権限が、App を使用するワークフロー全体で必要な権限に足りないなら、不足する権限と追加の手順を返す

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-002-001
    Scenario: App のインストールの権限に `secrets` が無いと、`secrets` の不足と、権限を追加する手順を返す
      Given 既定のブランチに、`pecot-github-ops.yml` がある
      And App の鍵が、`PECOT_WORKFLOW_APP_*` の名前で登録されている
      And App のインストールの権限に、`secrets` が無い
      When エージェントが、github-ops に必要な設定を確認する
      Then 不足している権限として、`secrets` の `read` が返される
      And App の設定画面で権限を追加し、権限の更新を承認する手順が案内される

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-002-002
    Scenario: App のインストールの `contents` の権限が `read` だと、`write` への変更を案内する
      Given 既定のブランチに、`pecot-github-ops.yml` がある
      And App の鍵が、`PECOT_WORKFLOW_APP_*` の名前で登録されている
      And App のインストールの `contents` の権限が、`read` になっている
      When エージェントが、github-ops に必要な設定を確認する
      Then `contents` の権限を、`read` から `write` に変更する案内が返される

  @PW-MCP-WORKFLOW_DOCTOR-003
  Rule: `workflow_doctor` は、もし App の鍵が前の名前だけで登録されているなら、前の名前と、`PECOT_WORKFLOW_APP_*` に移行する手順を返す

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-003-001
    Scenario: App の鍵が前の名前だけで登録されていると、移行先の名前と、移行の手順を返す
      Given 既定のブランチに、`pecot-github-ops.yml` がある
      And App の鍵が、前の名前の `PECOT_AGENT_APP_*` だけで登録されている
      When エージェントが、github-ops に必要な設定を確認する
      Then `PECOT_WORKFLOW_APP_*` が、不足していると判定される
      And 前の名前の `PECOT_AGENT_APP_*` と、移行先の `PECOT_WORKFLOW_APP_*` の名前が返される
      And `PECOT_WORKFLOW_APP_*` に移行し、前の名前の鍵を削除する手順が案内される

  @PW-MCP-WORKFLOW_DOCTOR-008
  Rule: `workflow_doctor` は、もし App の鍵が今の名前と前の名前の両方で登録されているなら、前の名前と、前の名前の鍵を削除する手順を返す

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-008-001
    Scenario: App の鍵が `PECOT_WORKFLOW_APP_*` と `PECOT_AGENT_APP_*` の両方で登録されていると、使用されない `PECOT_AGENT_APP_*` の削除を案内する
      Given 既定のブランチに、`pecot-github-ops.yml` がある
      And App の鍵が、`PECOT_WORKFLOW_APP_*` と、前の名前の `PECOT_AGENT_APP_*` の両方で登録されている
      And App のインストールに、ワークフローに必要な権限がすべてある
      When エージェントが、github-ops に必要な設定を確認する
      Then 必要な設定が、すべてあると判定される
      And 使用されない `PECOT_AGENT_APP_*` の名前と、その鍵を削除する手順が返される

  @PW-MCP-WORKFLOW_DOCTOR-009
  Rule: `workflow_doctor` は、もし確認できない項目があるなら、設定がすべてあると判定せずに、確認の方法を返す

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-009-001
    Scenario: github-ops があるリポジトリで secret と variable の登録を読み取らずに確認すると、github-ops での読み取りを案内する
      Given 既定のブランチに、`pecot-review.yml` と `pecot-github-ops.yml` がある
      And エージェントが、secret と variable の登録を読み取っていない
      When エージェントが、自動レビューに必要な設定を確認する
      Then Claude の認証が、確認できないと判定される
      And 必要な設定が、すべてあると判定されない
      And github-ops を既定のブランチで実行し、secret と variable の登録を読み取るように案内される

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-009-002
    Scenario: github-ops が無いリポジトリで自動レビューの設定を確認すると、App の作成を求めずに、github-ops の導入を案内する
      Given 作業中のブランチに、`pecot-review.yml` がある
      And リポジトリのどのブランチにも、`pecot-github-ops.yml` が無い
      When エージェントが、自動レビューに必要な設定を確認する
      Then 必要な設定が、すべてあると判定されない
      And `pecot-github-ops.yml` を作成し、既定のブランチにマージする手順が案内される
      And App の作成が、案内されない

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-009-003
    Scenario: `pecot-github-ops.yml` が作業中のブランチだけにあると、既定のブランチへのマージの後に、設定を読み取るように案内する
      Given 作業中のブランチに、`pecot-github-ops.yml` がある
      And 既定のブランチに、`pecot-github-ops.yml` が無い
      When エージェントが、github-ops に必要な設定を確認する
      Then 必要な設定が、すべてあると判定されない
      And `pecot-github-ops.yml` を既定のブランチへマージした後に、secret と variable の登録を読み取るように案内される

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-009-004
    Scenario: App がリポジトリにインストールされていないと、インストールの確認を案内する
      Given 既定のブランチに、`pecot-github-ops.yml` がある
      And App の鍵が、`PECOT_WORKFLOW_APP_*` の名前で登録されている
      And App が、リポジトリにインストールされていない
      When エージェントが、github-ops に必要な設定を確認する
      Then App の権限が、確認できないと判定される
      And 必要な設定が、すべてあると判定されない
      And App がリポジトリにインストールされているかと、登録した Client ID と秘密鍵が同じ App のものかを確認するように案内される

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-009-005
    Scenario: App の権限を読み取らない以前の `pecot-github-ops.yml` があると、`pecot-github-ops.yml` の更新を案内する
      Given 既定のブランチに、App の権限を読み取らない以前の版の `pecot-github-ops.yml` がある
      And App の鍵が、`PECOT_WORKFLOW_APP_*` の名前で登録されている
      When エージェントが、ボードの同期に必要な設定を確認する
      Then App の権限が、確認できないと判定される
      And 必要な設定が、すべてあると判定されない
      And `pecot-github-ops.yml` を更新し、App の権限を読み取るように案内される

  @PW-MCP-WORKFLOW_DOCTOR-010
  Rule: `workflow_doctor` は、ワークフローに必要なファイルと設定がすべてあると、不足が無いことを返す

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-010-001
    Scenario: App の鍵と権限がそろっていると、github-ops とボードの同期の設定が、すべてあると判定する
      Given 既定のブランチに、`pecot-github-ops.yml` と `pecot-board-sync.yml` がある
      And App の鍵が、`PECOT_WORKFLOW_APP_*` の名前で登録されている
      And App のインストールに、ワークフローに必要な権限がすべてある
      When エージェントが、github-ops とボードの同期に必要な設定を確認する
      Then 必要な設定が、すべてあると判定される

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-010-002
    Scenario: 自動レビューで `CLAUDE_CODE_OAUTH_TOKEN` が登録されていると、必要な設定がすべてあると判定する
      Given 既定のブランチに、`pecot-review.yml` がある
      And `CLAUDE_CODE_OAUTH_TOKEN` が、登録されている
      When エージェントが、自動レビューに必要な設定を確認する
      Then 必要な設定が、すべてあると判定される

  @PW-MCP-WORKFLOW_DOCTOR-005
  Rule: `workflow_doctor` は、確認するワークフローが使用しない設定を、確認の結果に含めない

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-005-001
    Scenario: App を使用しない自動レビューの設定を確認すると、App の鍵が登録されていなくても、App の項目を返さない
      Given 既定のブランチに、`pecot-review.yml` がある
      And `CLAUDE_CODE_OAUTH_TOKEN` が、登録されている
      And App の鍵が、登録されていない
      When エージェントが、自動レビューに必要な設定を確認する
      Then 必要な設定が、すべてあると判定される
      And App の項目が、返されない

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-005-002
    Scenario: PAT を使用するボードの同期の設定を確認すると、App の鍵が登録されていなくても、App の登録の手順を返さない
      Given 既定のブランチに、`pecot-board-sync.yml` がある
      And ボードの同期で App の代わりに使用する PAT が、登録されている
      And App の鍵が、登録されていない
      When エージェントが、ボードの同期に必要な設定を確認する
      Then 必要な設定が、すべてあると判定される
      And App の登録の手順が、案内されない

  @PW-MCP-WORKFLOW_DOCTOR-011
  Rule: `workflow_doctor` は、もしワークフローか action の版がプラグインの版より古いなら、更新が必要と判定する

    1 行目に版の記載が無いファイルは、古いファイルとして扱います。

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-011-001
    Scenario: 必要な設定を確認すると、action だけが 3.0.0 の `pecot-board-sync.yml` を、更新が必要と判定する
      Given リポジトリに、利用者が変更していない、プラグインと同じ版の `pecot-board-sync.yml` がある
      And `pecot-board-sync.yml` の action だけが、3.0.0 になっている
      When エージェントが、ボードの同期に必要な設定を確認する
      Then `pecot-board-sync.yml` の更新が必要と判定される

  @PW-MCP-WORKFLOW_DOCTOR-012
  Rule: `workflow_doctor` は、もし action のパスが、指定したバージョンに存在しないなら、更新が必要と判定する

    @component-integration @PW-MCP-WORKFLOW_DOCTOR-012-001
    Scenario: Dependabot が action のバージョンだけを 5.0.0 に更新した `pecot-board-sync.yml` があると、更新が必要と判定する
      Given 既定のブランチに、`actions/` の action の 4.0.2 を指定した `pecot-board-sync.yml` がある
      And Dependabot が、`pecot-board-sync.yml` の action のバージョンだけを 5.0.0 に更新した
      When エージェントが、ボードの同期に必要な設定を確認する
      Then `pecot-board-sync.yml` の更新が必要と判定される
