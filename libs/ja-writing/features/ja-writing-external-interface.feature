Feature: 外部インタフェース

  @req-ja-writing-external-interface-001
  Rule: どの環境でも同じ文書に同じ結果を報告するように、外から取得する辞書と文書は版を固定する。固定した内容と違うファイルは、確認に使用しない

    @system-integration
    Scenario: 一覧は、定義のコミットとパスの文書だけから作成する
      Given 文書の Git リポジトリに、`docs/ja/` の文書と `docs/en/` の文書がある
      And 定義に、そのリポジトリのコミットと、パス `/docs/ja/` を記載している
      And 定義のコミットの後に、`docs/ja/` の文書に行を追加したコミットがある
      When 開発者が次のコマンドを実行する
        """
        bash libs/ja-writing/bin/setup-resources.sh heading-terms
        """
      Then 導入先の本文の一覧に、定義のコミットの `docs/ja/` の文書の行がある
      And 本文の一覧に、`docs/en/` の文書の行と、後のコミットで追加した行が無い

    @system-integration
    Scenario: 取得したファイルの sha256 が定義と違うと、一覧を作成せずに終了する
      Given 定義に、テキストのファイルの URL と、ファイルの内容と違う sha256 を記載している
      When 開発者が次のコマンドを実行する
        """
        bash libs/ja-writing/bin/setup-resources.sh heading-terms
        """
      Then コマンドが 0 以外の終了コードで終了する
      And 標準エラーに、URL と、取得したファイルの sha256 と、定義の sha256 が表示される
      And 導入先に一覧が作成されない
