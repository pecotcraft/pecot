Feature: japanese-writing

  @req-japanese-writing-001
  Rule: 要件を記述するときは、IPA の「機能要件の合意形成ガイド」にある用語を使用する

  @req-japanese-writing-002
  Rule: 項目名が IPA の「機能要件の合意形成ガイド」にある用語であれば、項目名の確認でエラーにならない

    @component-integration
    Scenario: 見出しがガイドにある用語であれば、エラーにならない
      Given 文書に、見出しの「取消処理」と「帳票」がある
      When 利用者が次のコマンドを実行する
        """
        pnpm exec textlint --ignore-path /dev/null <文書>
        """
      Then heading-terms の報告が無い

  @req-japanese-writing-003
  Rule: 項目名の確認は、項目名の語を、Kubernetes・MDN・Python・VS Code の日本語の文書と IPA のガイドで使用されている語句と比べる

    @system-integration
    Scenario: Git リポジトリの Markdown・PO・JSON の文書から、項目名の一覧と本文の一覧を作成する
      Given Git リポジトリの Markdown の文書に、題「クラスターの管理」、見出し「1.2 ノードの追加」、HTML の見出し「イベントの一覧」、箇条書きの先頭の太字「ポッド」がある
      And 同じ文書に、表のセル「`kubectl` の設定」と「長い説明の文です。」、本文の行「クラスターを 復元する。」、コードブロックの行「# コードの中のコメント」がある
      And PO の文書に訳文「状態」と「失敗したすべてのテストを表示する。」が、JSON の文書に文字列「保存」と「ファイルを開きます。」がある
      And 定義に、そのリポジトリのコミットと、文書のパスを記載している
      When 開発者が次のコマンドを実行する
        """
        bash libs/ja-writing/bin/setup-resources.sh heading-terms
        """
      Then 導入先の項目名の一覧に、「クラスターの管理」「ノードの追加」「イベントの一覧」「ポッド」「kubectlの設定」「状態」「保存」がある
      And 項目名の一覧に、「長い説明の文です。」「失敗したすべてのテストを表示する。」「ファイルを開きます。」が無い
      And 本文の一覧に、「クラスターを復元する。」「#コードの中のコメント」「失敗したすべてのテストを表示する。」「ファイルを開きます。」の行がある

    @system-integration
    Scenario: URL で定義したテキストの文書は、句読点を含まない行を項目名の一覧にし、本文を文書ごとのファイルにも書き出す
      Given 「取消処理」の行と、「帳票の出力項目を、発注者と開発者が合意する。」の行がある、テキストのファイルがある
      And 定義に、文書の名前 `guide` と、そのファイルの URL と sha256 を記載している
      When 開発者が次のコマンドを実行する
        """
        bash libs/ja-writing/bin/setup-resources.sh heading-terms
        """
      Then 導入先の項目名の一覧に、「取消処理」があり、「帳票の出力項目を、発注者と開発者が合意する。」が無い
      And 本文の一覧と、導入先の `guide.txt` に、2 つの行がある
