Feature: workflow_doctor

  pecot-actions のワークフローに必要なファイルと設定が、リポにあるかを確認するツールです。ワークフローを導入した後に、エージェントが使用します。

  @req-workflow_doctor-001
  Rule: github-ops とボードの同期に必要な App の鍵を、`PECOT_WORKFLOW_APP_*` の名前で確認する

    @component-integration @scenario-workflow_doctor-001
    Scenario: App の鍵が `PECOT_WORKFLOW_APP_*` の名前だけで登録されていると、github-ops とボードの同期の App の鍵を登録済みと判定する
      Given リポジトリに、`pecot-github-ops.yml` と `pecot-board-sync.yml` がある
      And App の鍵が、`PECOT_WORKFLOW_APP_*` の名前で登録されている
      When エージェントが、github-ops とボードの同期に必要な設定を確認する
      Then 必要な設定が、すべてあると判定される
      And App の鍵が、登録済みと判定される

  @req-workflow_doctor-002
  Rule: App のインストールの権限が manifest の権限に足りない場合は、不足した権限の名前と、権限を追加する手順を報告する

    @component-integration @scenario-workflow_doctor-002
    Scenario: App のインストールの権限に `secrets` が無いと、`secrets` の不足と、権限を追加する手順を報告する
      Given リポジトリに、`pecot-github-ops.yml` がある
      And App の鍵が、`PECOT_WORKFLOW_APP_*` の名前で登録されている
      And App のインストールの権限に、`secrets` が無い
      When エージェントが、github-ops に必要な設定を確認する
      Then リポジトリの設定の不足を理由に、失敗する
      And App の権限が、不足していると判定される
      And 不足している権限として、`secrets` の `read` が返される
      And App の設定画面で権限を追加し、権限の更新を承認する手順が案内される

    @component-integration @scenario-workflow_doctor-003
    Scenario: App のインストールの `contents` の権限が `read` だと、`write` への変更が必要と報告する
      Given リポジトリに、`pecot-github-ops.yml` がある
      And App の鍵が、`PECOT_WORKFLOW_APP_*` の名前で登録されている
      And App のインストールの `contents` の権限が、`read` になっている
      When エージェントが、github-ops に必要な設定を確認する
      Then リポジトリの設定の不足を理由に、失敗する
      And `contents` の権限を、`read` から `write` に変更する案内が返される

    @component-integration @scenario-workflow_doctor-004
    Scenario: App のインストールの権限が manifest の権限と同じだと、App の権限が足りていると判定する
      Given リポジトリに、`pecot-github-ops.yml` と `pecot-board-sync.yml` がある
      And App の鍵が、`PECOT_WORKFLOW_APP_*` の名前で登録されている
      And App のインストールの権限が、manifest の権限と同じになっている
      When エージェントが、github-ops とボードの同期に必要な設定を確認する
      Then 必要な設定が、すべてあると判定される
      And App の権限が、足りていると判定される

    @component-integration @scenario-workflow_doctor-005
    Scenario: エージェントが App のインストールの権限を取得していないと、App の権限を判定しない
      Given リポジトリに、`pecot-github-ops.yml` がある
      And App の鍵が、`PECOT_WORKFLOW_APP_*` の名前で登録されている
      And エージェントが、App のインストールの権限を取得していない
      When エージェントが、github-ops に必要な設定を確認する
      Then App の権限が、判定されない
      And 必要な設定が、すべてあると判定される

  @req-workflow_doctor-003
  Rule: 前の名前の secret・variable が登録されている場合は、その名前と、`PECOT_WORKFLOW_APP_*` に移行する手順を報告する

    @component-integration @scenario-workflow_doctor-006
    Scenario: App の鍵が `PECOT_AGENT_APP_*` と `PECOT_BOARD_SYNC_APP_*` の名前だけで登録されていると、登録されている名前と移行の手順を報告する
      Given リポジトリに、`pecot-github-ops.yml` と `pecot-board-sync.yml` がある
      And App の鍵が、前の名前の `PECOT_AGENT_APP_*` の名前で登録されている
      And App の鍵が、前の名前の `PECOT_BOARD_SYNC_APP_*` の名前で登録されている
      When エージェントが、github-ops とボードの同期に必要な設定を確認する
      Then どちらの確認も、リポジトリの設定の不足を理由に、失敗する
      And App の鍵が、未登録と判定される
      And 登録されている前の名前と、移行先の `PECOT_WORKFLOW_APP_*` の名前が返される
      And `PECOT_WORKFLOW_APP_*` に移行し、前の名前の鍵を削除する手順が案内される

    @component-integration @scenario-workflow_doctor-007
    Scenario: App の鍵が `PECOT_WORKFLOW_APP_*` と `PECOT_AGENT_APP_*` の両方の名前で登録されていると、使用されない `PECOT_AGENT_APP_*` を警告する
      Given リポジトリに、`pecot-github-ops.yml` がある
      And App の鍵が、`PECOT_WORKFLOW_APP_*` の名前で登録されている
      And App の鍵が、前の名前の `PECOT_AGENT_APP_*` の名前で登録されている
      And App のインストールの権限が、manifest の権限と同じになっている
      When エージェントが、github-ops に必要な設定を確認する
      Then 必要な設定が、すべてあると判定される
      And 使用されない `PECOT_AGENT_APP_*` の名前と、その鍵を削除する手順が、警告として返される

  @req-workflow_doctor-004
  Rule: ワークフローに App が必要で、`PECOT_WORKFLOW_APP_*` の secret・variable が登録されていない場合は、登録の手順を報告する

    @component-integration @scenario-workflow_doctor-008
    Scenario: App の鍵が登録されていないと、組織の鍵の公開先を変更する手順と、App を作成する手順を報告する
      Given リポジトリに、`pecot-github-ops.yml` がある
      And App の鍵が、登録されていない
      When エージェントが、github-ops に必要な設定を確認する
      Then リポジトリの設定の不足を理由に、失敗する
      And 組織に鍵がある場合の手順として、鍵の公開先へのリポジトリの追加が案内される
      And 組織に鍵が無い場合の手順として、App の作成が案内される

    @component-integration @scenario-workflow_doctor-009
    Scenario: App の代わりに PAT が登録されているリポジトリでボードの同期の設定を確認すると、App の登録の手順を報告しない
      Given リポジトリに、`pecot-board-sync.yml` がある
      And ボードの同期で App の代わりに使用する PAT が、登録されている
      When エージェントが、ボードの同期に必要な設定を確認する
      Then 必要な設定が、すべてあると判定される
      And App の登録の手順が、案内されない

  @req-workflow_doctor-005
  Rule: `workflow_doctor` は、確認するワークフローが使用しない設定を、確認の結果に含めない

    @component-integration @scenario-workflow_doctor-010
    Scenario: Claude の GitHub App を使用しない自動レビューの設定を確認すると、Claude の GitHub App の項目を返さない
      Given リポジトリに、`pecot-review.yml` がある
      And Claude Code の OAuth トークンが、登録されている
      When エージェントが、自動レビューに必要な設定を確認する
      Then 必要な設定が、すべてあると判定される
      And Claude の GitHub App の項目は、返されない
