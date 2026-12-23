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

    Scenario: 記録の無い @eval があっても、test-features-github は claude plugin eval を呼ばない
      Given 記録の無い @eval の Scenario と、@eval の無い @system の Scenario が 1 つずつある
      When 開発者が次のコマンドでシナリオを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-github
        """
      Then @eval の無い Scenario だけが実行される
      And `claude plugin eval` は呼ばれない

  @req-select-003
  Rule: テスト環境につなぐ target は、CI では、PR が Scenario を変更した .feature の Scenario だけを実行する

    Scenario: Rule: の文言のみを変更した PR では、テスト環境のテストを実行しない
      Given 開発者が、PR のブランチで、test-features-github が実行する Scenario を含む .feature の、Rule: の文だけを変更している
      When 開発者が次のコマンドで PR に push し、CI が Scenario の変わった .feature を求める
        """
        git push
        """
      Then Scenario の変わった .feature は 0 個になり、テスト環境のテストは実行されない

    Scenario: テスト環境のテストが実行する Scenario の無い .feature だけを変更した PR では、テスト環境のテストを実行しない
      Given 開発者が、PR のブランチで、test-features-github が実行する Scenario を 1 つも含まない .feature の step を変更している
      When 開発者が次のコマンドで PR に push し、CI が Scenario の変わった .feature を求める
        """
        git push
        """
      Then Scenario の変わった .feature は 0 個になり、テスト環境のテストは実行されない

    Scenario: 実行する Scenario の step を変更した PR では、テスト環境のテストを実行する
      Given 開発者が、PR のブランチで、test-features-github が実行する Scenario の step を変更している
      When 開発者が次のコマンドで PR に push し、CI が Scenario の変わった .feature を求める
        """
        git push
        """
      Then Scenario の変わった .feature は 1 個になり、テスト環境のテストが実行される

  @req-select-004
  Rule: テスト環境につなぐ target は、入力が変わらなければ、前回の結果を使用し、Scenario を再実行しない

    Scenario: テスト環境のテストの入力を変更しない commit を push すると、Scenario を実行し直さない
      Given PR の CI で、test-features-github が成功している
      When 開発者が、Rule: の文と @eval の Scenario の step だけを変更した commit を、次のコマンドで PR に push する
        """
        git push
        """
      Then test-features-github の入力のハッシュは、前回と同じになる

    Scenario: 実行する Scenario の step を変更した commit を push すると、Scenario を実行し直す
      Given PR の CI で、test-features-github が成功している
      When 開発者が、実行する Scenario の step を変更した commit を、次のコマンドで PR に push する
        """
        git push
        """
      Then test-features-github の入力のハッシュは、前回と異なる

    Scenario: 前回の結果を使用できるかを CI が確かめる実行では、Scenario を実行しない
      Given PR の CI で、test-features-github の入力が前回と異なる
      When CI が、テスト環境を確保する前に、次のコマンドを実行する
        """
        PECOT_TEST_FEATURES_CACHE_ONLY=1 node libs/scenario-runs/bin/test-features.mjs --project pecot-workflow
        """
      Then コマンドは Scenario を実行せず、終了コード 75 で終了する
