Feature: 情報システム稼働環境

  @req-text-rules-runtime-environment-001
  Rule: 実行するリポジトリに textlint の設定ファイルがあっても、その設定を使用せずに、同じ規則で検査する

    @system
    Scenario: 利用者のリポジトリの設定が規則を無効にしていても、違反を報告する
      Given 利用者のリポジトリの `.textlintrc.json` が、`no-doubled-joshi` を無効にしている
      And 同じリポジトリの `docs/bad.md` に、助詞「も」を 2 回含む文がある
      When `file_lint` が、そのリポジトリのルートを作業ディレクトリにして `pecot-text-lint docs/bad.md` を実行する
        """
        pecot-text-lint docs/bad.md
        """
      Then `no-doubled-joshi` の違反が出力される
      And 終了コード 1 で終了する
