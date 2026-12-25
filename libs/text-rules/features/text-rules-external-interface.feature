Feature: 外部インタフェース

  @req-text-rules-external-interface-001
  Rule: 同じ Markdown の文書を、コマンドと lintText のどちらで検査しても、同じ違反を同じ位置に報告する

    @component-integration
    Scenario: 違反のある文書をコマンドと lintText で検査すると、規則の名前と位置が一致する
      Given 文書 `docs/bad.md` の 3 行目に、助詞「も」を 2 回含む文がある
      When 開発者が `pecot-text-lint docs/bad.md` を実行し、スライドの検査が同じ文書の内容を `lintText` に渡す
        """
        pecot-text-lint docs/bad.md
        lintText {"file": "docs/bad.md", "mode": "markdown"}
        """
      Then どちらの結果も、3 行目の 2 つ目の「も」の位置の `no-doubled-joshi` の 1 件だけになる

  @req-text-rules-external-interface-002
  Rule: コマンドは、違反ごとにファイルのパスと位置、規則の名前、理由を 1 行で出力する。違反があれば終了コード 1、なければ 0 で終了する

    @system
    Scenario: BOM と CRLF のある文書でも、元のファイルの位置を出力する
      Given BOM で始まり、改行が CRLF の `docs/bom.md` の 3 行目に、助詞「も」を 2 回含む文がある
      When 開発者が `pecot-text-lint docs/bom.md` を実行する
        """
        pecot-text-lint docs/bom.md
        """
      Then 標準出力が、`docs/bom.md:3:6 no-doubled-joshi` と理由の 1 行だけになる
      And 終了コード 1 で終了する

    @system
    Scenario: エスケープのある文字列でも、ソースコードの位置を出力する
      Given `src/message.py` の文字列で、違反のある文の前に `\n` と `\u3042` がある
      When 開発者が `pecot-text-lint src/message.py` を実行する
        """
        pecot-text-lint src/message.py
        """
      Then 出力の行番号と列番号が、ソースコードの 2 つ目の「も」の位置と一致する
      And 終了コード 1 で終了する

    @system
    Scenario: 違反がないと、何も出力しない
      Given `docs/good.md` に、違反の無い文だけがある
      When 開発者が `pecot-text-lint docs/good.md` を実行する
        """
        pecot-text-lint docs/good.md
        """
      Then 標準出力に何も出力されない
      And 終了コード 0 で終了する

  @req-text-rules-external-interface-003
  Rule: lintText は、スライドの項目を検査するとき、行の先頭の記号を Markdown の記法として扱わない

    @component-integration
    Scenario: 記号で始まる項目を、箇条書きとして検査しない
      Given スライドの項目の文字列が `- 概要を説明します` になっている
      When スライドの検査がこの文字列を項目として `lintText` に渡す
        """
        lintText {"text": "- 概要を説明します", "mode": "fragment"}
        """
      Then 違反が 0 件になる

    @component-integration
    Scenario: 同じ文字列を本文として検査すると、箇条書きとして違反を報告する
      Given スライドの本文が `- 概要を説明します` になっている
      When スライドの検査がこの文字列を Markdown の本文として `lintText` に渡す
        """
        lintText {"text": "- 概要を説明します", "mode": "markdown"}
        """
      Then `no-mix-dearu-desumasu` の違反が報告される
