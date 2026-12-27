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

  @req-ja-writing-external-interface-002
  Rule: 書き手が該当の箇所をすぐ修正できるよう、節と動詞の報告は語句の行と列を、項目名の報告は項目名の行を表示する

    @system
    Scenario: 報告は、語句のある行を表示する
      Given 文書の 1 行目に見出し「落ちたケース」が、3 行目に箇条書きの項目「試す依頼」がある
      When 利用者が次のコマンドを実行する
        """
        pnpm exec textlint --ignore-path /dev/null <文書>
        """
      Then 項目名の報告に 1 行目が、節の報告に 3 行目の「試す依頼」の列が表示される

  @req-ja-writing-external-interface-003
  Rule: 文の解析の結果が無いときは、問題なしとして終了しない。その文の位置で、節と動詞を自分で確認するよう書き手に依頼する

    @system
    Scenario: 解析の結果が無い文は、その文の位置に確認の依頼が報告される
      Given 解析のプログラムが、文書の 1 つの文の結果を出力しない
      When 利用者が次のコマンドを実行する
        """
        pnpm exec textlint --ignore-path /dev/null <文書>
        """
      Then その文の位置に、節の確認の依頼と、動詞の確認の依頼が報告される
