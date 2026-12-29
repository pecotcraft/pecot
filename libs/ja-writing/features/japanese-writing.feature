Feature: japanese-writing

  @req-japanese-writing-001
  Rule: 要件を記述するときは、IPA の「機能要件の合意形成ガイド」にある用語を使用する

  @req-japanese-writing-002
  Rule: 見出し・表の列名と行名・箇条書きの先頭の太字に、公式の日本語の文書の項目名と本文に無い日本語の語句があると、書き手が言い換えられるように、その語句を報告する

    @component-integration
    Scenario: 見出しがガイドにある用語であれば、エラーにならない
      Given 文書に、見出しの「取消処理」と「帳票」がある
      When 利用者が次のコマンドを実行する
        """
        pnpm exec textlint --ignore-path /dev/null <文書>
        """
      Then heading-terms の報告が無い

    @system
    Scenario: 見出しに公式の文書に無い語句があると、その語句を報告する
      Given 文書に、見出し「落ちたケース」と見出し「取消処理」がある
      When 利用者が次のコマンドを実行する
        """
        pnpm exec textlint --ignore-path /dev/null <文書>
        """
      Then 見出し「落ちたケース」の語句「落ちたケース」が報告される
      And 見出し「取消処理」には、項目名の報告が出ない

  @req-japanese-writing-003
  Rule: japanese-writing は、項目名の語を、Kubernetes・MDN・Python・VS Code の日本語の文書と IPA のガイドで使用されている語句と比べる

    @system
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

    @system-integration
    Scenario: 見出し「取消処理」と「落ちたケース」のうち「取消処理」だけが PDF にあると、「落ちたケース」だけを報告する
      Given 項目名と比べる文書の定義に、「取消処理」の行がある PDF のファイルがある
      And 開発者が `bash libs/ja-writing/bin/setup-resources.sh heading-terms` を実行した
      And `guide.md` に、見出し「取消処理」と「落ちたケース」がある
      When 利用者が次のコマンドを実行する
        """
        pnpm exec textlint --ignore-path /dev/null guide.md
        """
      Then 見出し「落ちたケース」が報告される
      And 見出し「取消処理」が報告されない

  @req-japanese-writing-004
  Rule: 名詞を修飾する節の動詞に必要な「何が」「何を」「何に」が、節と修飾される名詞のどちらにも記載されていないと、読み手が対象を推測しなくて済むように、その節と記載されていないものを報告する

    @system
    Scenario: 「何を」の無い節は報告し、「何を」のある節は報告しない
      Given 文書に、箇条書きの項目「試す依頼」と「ワークフローをトリガーするイベント」がある
      When 利用者が次のコマンドを実行する
        """
        pnpm exec textlint --ignore-path /dev/null <文書>
        """
      Then 「試す依頼」に、動詞「試す」の「何を」が記載されていないことが報告される
      And 「ワークフローをトリガーするイベント」には、節の報告が出ない

  @req-japanese-writing-005
  Rule: 日本語 WordNet で意味が 9 つ以上ある動詞は、書き手が意味の定まる語に置き換えられるように、その動詞と意味の数を報告し、その動詞の最初の報告に意味の一覧を表示する

    @system
    Scenario: 意味が 9 つ以上ある動詞は報告し、言い換えた文は報告しない
      Given 文書に、文「このリポの開発環境も、wt1〜wt8 をやめて base だけにした。」がある
      And 同じ文書に、文「このリポジトリの開発環境も、worktree の wt1〜wt8 を削除し、base だけにした。」がある
      When 利用者が次のコマンドを実行する
        """
        pnpm exec textlint --ignore-path /dev/null <文書>
        """
      Then 1 つ目の文の「やめて」に、動詞「やめる」の意味の数と一覧が報告される
      And 2 つ目の文には、動詞の報告が出ない

  @req-japanese-writing-006
  Rule: コードブロックの中の語と、節と動詞の確認でのインラインコードの中の語は、報告しない

    @system
    Scenario: コードブロックの中の語句は報告しない
      Given 文書に、コードブロックの中の行「試す依頼」と「落ちたケース」だけがある
      When 利用者が次のコマンドを実行する
        """
        pnpm exec textlint --ignore-path /dev/null <文書>
        """
      Then 報告が出ない

    @system
    Scenario: インラインコードを含む節は、インラインコードを名詞として報告する
      Given 文書に、箇条書きの項目「組み立てに使う `cmake` などのパッケージ」がある
      When 利用者が次のコマンドを実行する
        """
        pnpm exec textlint --ignore-path /dev/null <文書>
        """
      Then 「組み立てに使う `cmake`」に、動詞「使う」の「何を」が記載されていないことが報告される
