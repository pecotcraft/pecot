Feature: 再実行の選択

  @req-select-001
  Rule: eval のコマンドは、main から変更されたスキルのディレクトリの @eval だけを選ぶ

    @component
    Scenario: スキルのディレクトリの外だけを変更したブランチでは、@eval を 1 本も選ばない
      Given main から `libs/workflow-core` と `cli/templates` のファイルだけを変更したブランチがある
      When 開発者が eval のコマンドを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval
        """
      Then 選ばれる @eval は 0 本になる
      And `claude plugin eval` は呼ばれない

    @component
    Scenario: w-pr の references を変更したブランチでは、w-pr の @eval だけを選ぶ
      Given main から `plugins/pecot-workflow/skills/w-pr/` の下のファイルだけを変更したブランチがある
      When 開発者が eval のコマンドを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval
        """
      Then w-pr の @eval の 1 本だけが選ばれる

    @component
    Scenario: このブランチで記録を書いた @eval は、流し済みとして選ばない
      Given w-pr のディレクトリを変更したブランチで、w-pr の @eval の記録を書いた
      When 開発者が eval のコマンドを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval
        """
      Then 選ばれる @eval は 0 本になる

    @component
    Scenario: main に載せ直したブランチでも、このブランチで記録を書いた @eval は選ばない
      Given w-pr のディレクトリを変更したブランチで、w-pr の @eval の記録を書いた
      And ブランチを main の先頭に載せ直し、記録の commit がブランチの上から無くなった
      When 開発者が eval のコマンドを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval
        """
      Then 選ばれる @eval は 0 本になる

    @component
    Scenario: 記録が main のものと同じ @eval は、スキルのディレクトリを変更すると選ぶ
      Given w-pr のディレクトリを変更したブランチに、main で書いた w-pr の @eval の記録がある
      When 開発者が eval のコマンドを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval
        """
      Then w-pr の @eval の 1 本だけが選ばれる

    @component
    Scenario: 再実行を指定すると、流し済みの @eval も選ぶ
      Given w-pr のディレクトリを変更したブランチで、w-pr の @eval の記録を書いた
      When 開発者が eval のコマンドを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- --rerun
        """
      Then w-pr の @eval の 1 本だけが選ばれる

    @system-integration
    Scenario: main にある同じ Scenario の記録を取り込んだ後も、このブランチで記録した @eval は選ばない
      Given w-pr のディレクトリを変更したブランチで、w-pr の @eval の記録を commit している
      And 別の PR がこのブランチの記録より後に実行した w-pr の @eval の記録が main にマージされ、ブランチがその main を取り込んでいる
      When 開発者が eval のコマンドを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval
        """
      Then 選ばれる @eval は 0 本になる

  @req-select-002
  Rule: 普段のシステムテストの実行は、@eval を流さない

    @component
    Scenario: 記録の無い @eval があっても、test-features-github は claude plugin eval を呼ばない
      Given 記録の無い @eval の Scenario と、@eval の無い @system の Scenario が 1 つずつある
      When 開発者が次のコマンドでシナリオを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-github
        """
      Then @eval の無い Scenario だけが実行される
      And `claude plugin eval` は呼ばれない

  @req-select-003
  Rule: テスト環境につなぐ target は、CI では、PR が変更した Scenario だけを実行する

    @component
    Scenario: Scenario を 1 つ変更した PR では、その Scenario だけを実行する
      Given test-features-github が実行する Scenario を 2 つ含む .feature がある
      And 開発者が、PR のブランチで、そのうち 1 つの Scenario の step を変更している
      When 開発者が次のコマンドで PR に push し、CI が変更された Scenario を求める
        """
        git push
        """
      Then 変更された Scenario は、step を変更した 1 つだけになる

    @component
    Scenario: Rule: の文言のみを変更した PR では、テスト環境のテストを実行しない
      Given 開発者が、PR のブランチで、test-features-github が実行する Scenario を含む .feature の、Rule: の文だけを変更している
      When 開発者が次のコマンドで PR に push し、CI が変更された Scenario を求める
        """
        git push
        """
      Then 変更された Scenario は 0 個になり、テスト環境のテストは実行されない

    @component
    Scenario: テスト環境のテストが実行する Scenario の無い .feature だけを変更した PR では、テスト環境のテストを実行しない
      Given 開発者が、PR のブランチで、test-features-github が実行する Scenario を 1 つも含まない .feature の step を変更している
      When 開発者が次のコマンドで PR に push し、CI が変更された Scenario を求める
        """
        git push
        """
      Then 変更された Scenario は 0 個になり、テスト環境のテストは実行されない

  @req-select-004
  Rule: テスト環境につなぐ target は、入力が変わらなければ、前回の結果を使用し、Scenario を再実行しない

    @component
    Scenario: テスト環境のテストの入力を変更しない commit を push すると、Scenario を実行し直さない
      Given PR の CI で、test-features-github が成功している
      When 開発者が、Rule: の文と @eval の Scenario の step だけを変更した commit を、次のコマンドで PR に push する
        """
        git push
        """
      Then test-features-github の入力のハッシュは、前回と同じになる

    @component
    Scenario: 実行する Scenario の step を変更した commit を push すると、Scenario を実行し直す
      Given PR の CI で、test-features-github が成功している
      When 開発者が、実行する Scenario の step を変更した commit を、次のコマンドで PR に push する
        """
        git push
        """
      Then test-features-github の入力のハッシュは、前回と異なる

    @component
    Scenario: 前回の結果を使用できるかを CI が確かめる実行では、Scenario を実行しない
      Given PR の CI で、test-features-github の入力が前回と異なる
      When CI が、テスト環境を確保する前に、次のコマンドを実行する
        """
        PECOT_TEST_FEATURES_CACHE_ONLY=1 node libs/scenario-runs/bin/test-features.mjs --project pecot-workflow
        """
      Then コマンドは Scenario を実行せず、終了コード 75 で終了する

  @req-select-005
  Rule: テストレポートは、テスト環境につなぐ target の Scenario ごとに、その Scenario を最後に実行した結果を表示する

    @component
    Scenario: 一部の Scenario だけを実行した後も、実行しなかった Scenario の結果が表示される
      Given マージされた PR の CI が、test-features-github の Scenario のうち、1 つの Scenario だけを実行した
      When テストレポートを作成する run が、次のコマンドで、テストレポートの材料の結果を取得する
        """
        python3 libs/ci/src/test_report/dev_sources.py fetch
        """
      Then 実行した Scenario の結果は、その CI の結果になる
      And 実行しなかった Scenario の結果は、最後に実行したときの結果のまま残る

    @component
    Scenario: 削除した Scenario は、テストレポートに表示されない
      Given マージされた PR が、test-features-github が実行する Scenario を 1 つ削除している
      When テストレポートを作成する run が、次のコマンドで、テストレポートの材料の結果を取得する
        """
        python3 libs/ci/src/test_report/dev_sources.py fetch
        """
      Then 削除した Scenario の結果は、材料に残らない

  @req-select-006
  Rule: テストレポートを作成する run は、結果の無い Scenario を、テスト環境につなぐ target でも実行する

    @component
    Scenario: 結果の無い Scenario は、テストレポートを作成する run が実行する
      Given test-features-github のテストスイートに、引き継ぐ結果が無い
      When テストレポートを作成する run が、次のコマンドで、main で実行するテストスイートを決める
        """
        python3 libs/ci/src/test_report/dev_sources.py resolve
        """
      Then main で実行するテストスイートは、test-features-github だけになる

    @component
    Scenario: リリース版のテストレポートを作成する run も、テスト環境につなぐテストスイートを実行する
      Given リリースのタグのコミットのテストスイートの表に、test-features-github がある
      When テストレポートを作成する run が、次のコマンドで、main で実行するテストスイートを決める
        """
        python3 libs/ci/src/pages_site/release_sources.py --report release
        """
      Then main で実行するテストスイートに、test-features-github が含まれる
