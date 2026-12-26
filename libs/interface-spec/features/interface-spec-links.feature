Feature: interface-spec links

  @req-interface-spec-links-001
  Rule: `interface-spec links` は、テストに記載した ID のうち、インタフェース定義書に無いものを、ファイルと行番号とともに報告する

    @component-integration
    Scenario: テストが記載する ID がすべてインタフェース定義書にあると、何も出力せずに成功する
      Given pecot-workflow のテスト `cli/tests/c.txt` が、インタフェース定義書にある ID `PW-ISSUE-CREATE-01` を記載している
      And ほかの ID は、どのテストにも無い
      When 開発者が `interface-spec links --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/interface-spec/src/cli.ts links --root "$FIXTURE"
        """
      Then 何も出力せず、終了コードが 0 になる

    @component-integration
    Scenario: インタフェース定義書に無い ID と、ほかの製品の ID を報告する
      Given pecot-tools のテスト `cli/tests/a.txt` の 4 行目に、インタフェース定義書に無い `PT-AWS-S3-LS-99` がある
      And pecot-workflow のテスト `cli/tests/b.txt` の 2 行目に、pecot-tools の ID `PT-COMMON-01` がある
      When 開発者が `interface-spec links --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/interface-spec/src/cli.ts links --root "$FIXTURE"
        """
      Then `plugins/pecot-tools/cli/tests/a.txt:4: PT-AWS-S3-LS-99 is not defined` を含む行を出力する
      And `plugins/pecot-workflow/cli/tests/b.txt:2: PT-COMMON-01 is not defined` を含む行を出力する
      And 終了コードが 1 になる

  @req-interface-spec-links-002
  Rule: `interface-spec links` は、`targets.json` の `coverage` が `on` の製品では、どのテストにも記載の無いインタフェース定義書の ID も報告する

    @component-integration
    Scenario: `coverage` が `on` の製品では、テストに記載の無い ID を報告する
      Given `targets.json` が、pecot-workflow の `coverage` に `on` を指定している
      And インタフェース定義書の ID `PW-COMMON-01` が、どのテストにも無い
      When 開発者が `interface-spec links --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/interface-spec/src/cli.ts links --root "$FIXTURE"
        """
      Then `PW-COMMON-01 has no test` を含む行を出力する
      And 終了コードが 1 になる

    @component-integration
    Scenario: `coverage` が `off` の製品では、テストに記載の無い ID を報告しない
      Given `targets.json` が、pecot-workflow の `coverage` に `off` を指定している
      And インタフェース定義書の ID `PW-COMMON-01` が、どのテストにも無い
      When 開発者が `interface-spec links --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/interface-spec/src/cli.ts links --root "$FIXTURE"
        """
      Then `PW-COMMON-01` を含む行を出力しない
