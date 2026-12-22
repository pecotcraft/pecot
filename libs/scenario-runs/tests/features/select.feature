@component
Feature: 再実行の選択

  @req-select-001
  Rule: eval のコマンドは、main から変更されたスキルのディレクトリの @eval だけを選ぶ

    Scenario: スキルのディレクトリの外だけを変更したブランチでは、@eval を 1 本も選ばない
      Given main から `libs/workflow-core` と `cli/templates` のファイルだけを変更したブランチがある
      When 開発者が eval のコマンドを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval
        """
      Then 選ばれる @eval は 0 本になる
      And `claude plugin eval` は呼ばれない

    Scenario: w-pr の references を変更したブランチでは、w-pr の @eval だけを選ぶ
      Given main から `plugins/pecot-workflow/skills/w-pr/` の下のファイルだけを変更したブランチがある
      When 開発者が eval のコマンドを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval
        """
      Then w-pr の @eval の 1 本だけが選ばれる

    Scenario: このブランチで記録を書いた @eval は、流し済みとして選ばない
      Given w-pr のディレクトリを変更したブランチで、w-pr の @eval の記録を書いた
      When 開発者が eval のコマンドを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval
        """
      Then 選ばれる @eval は 0 本になる

    Scenario: main に載せ直したブランチでも、このブランチで記録を書いた @eval は選ばない
      Given w-pr のディレクトリを変更したブランチで、w-pr の @eval の記録を書いた
      And ブランチを main の先頭に載せ直し、記録の commit がブランチの上から無くなった
      When 開発者が eval のコマンドを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval
        """
      Then 選ばれる @eval は 0 本になる

    Scenario: 記録が main のものと同じ @eval は、スキルのディレクトリを変更すると選ぶ
      Given w-pr のディレクトリを変更したブランチに、main で書いた w-pr の @eval の記録がある
      When 開発者が eval のコマンドを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval
        """
      Then w-pr の @eval の 1 本だけが選ばれる

    Scenario: 再実行を指定すると、流し済みの @eval も選ぶ
      Given w-pr のディレクトリを変更したブランチで、w-pr の @eval の記録を書いた
      When 開発者が eval のコマンドを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- --rerun
        """
      Then w-pr の @eval の 1 本だけが選ばれる

  @req-select-002
  Rule: 普段のシステムテストの実行は、@eval を流さない

    Scenario: 記録の無い @eval があっても、test-features-sandbox は claude plugin eval を呼ばない
      Given 記録の無い @eval の Scenario と、@eval の無い @system の Scenario が 1 つずつある
      When 開発者が次のコマンドでシナリオを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-sandbox
        """
      Then @eval の無い Scenario だけが実行される
      And `claude plugin eval` は呼ばれない
