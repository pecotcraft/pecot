Feature: check-features

  @req-check-features-001
  Rule: 要件の識別子は、Rule にだけ、`@req-<.feature のファイル名>-<番号>` の形で 1 つ付与でき、識別子はリポで一意にする

    @component-integration
    Scenario: `@req-a-001` を付与した Rule が 1 つだけなら、配下に Scenario が 2 つあっても検査を通る
      Given 一時のリポの `a.feature` に `@req-a-001` の Rule が 1 つだけあり、その配下に Scenario と Scenario Outline が 1 つずつある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs --root "$FIXTURE" "$FIXTURE/plugins/alpha/features/a.feature"
        """
      Then コマンドがエラーを表示せずに終了する

    @component-integration
    Scenario: 別々の .feature の Rule が同じ番号を使っても、検査が成功する
      Given 一時のリポの plugins の `a.feature` の Rule に `@req-a-001` があり、libs の `b.feature` の Rule に `@req-b-001` がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs --root "$FIXTURE" "$FIXTURE/plugins/alpha/features/a.feature"
        """
      Then コマンドがエラーを表示せずに終了する

    @component-integration
    Scenario: 識別子のファイル名が、Rule のある .feature の名前と違うと止まる
      Given 一時のリポの `a.feature` の Rule に `@req-b-001` がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs --root "$FIXTURE" "$FIXTURE/plugins/alpha/features/a.feature"
        """
      Then `@req-b-001` の行に `requirement id must be @req-a-<number>` と出力し、失敗する

    @component-integration
    Scenario: 名前が同じ 2 つの .feature の Rule の識別子が重なると、両方の場所を表示して止まる
      Given 一時のリポの plugins の `a.feature` と libs の `a.feature` の Rule に、同じ `@req-a-003` がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs --root "$FIXTURE" "$FIXTURE/plugins/alpha/features/a.feature"
        """
      Then コマンドが失敗し、重なる Rule の 2 つの場所を示す次のメッセージを表示する
        """
        $FIXTURE/plugins/alpha/features/a.feature:3: requirement id '@req-a-003' is also used at $FIXTURE/libs/beta/features/a.feature:3
        """

    @component-integration
    Scenario: 英小文字・数字・`_`・`-` のほかの文字を名前に含む .feature の識別子で止まる
      Given 一時のリポの `W-foo.feature` の Rule に `@req-W-foo-001` がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs --root "$FIXTURE" "$FIXTURE/plugins/alpha/features/W-foo.feature"
        """
      Then `@req-W-foo-001` の行に `requirement id needs a .feature name of a-z, 0-9, _ and -` と出力し、失敗する

    @component-integration
    Scenario: 形式の誤った識別子で止まり、`@req-a-1000` では止まらない
      Given `a.feature` の Rule に `@req-a-7`・`@req-a-0007`・`@REQ-a-007`・`@req-007`・`@req-a-1000` を 1 つずつ付与している
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs --root "$FIXTURE" "$FIXTURE/plugins/alpha/features/a.feature"
        """
      Then `@req-a-7`・`@req-a-0007`・`@REQ-a-007`・`@req-007` の行に `requirement id must be @req-a-<number>` と出力し、失敗する
      And `@req-a-1000` の行には出力が無い

    @component-integration
    Scenario: Rule の外の識別子と、1 つの Rule の 2 つ目の識別子で止まる
      Given Feature・Scenario・Examples に `@req-` のタグがあり、1 つの Rule に `@req-a-011` と `@req-a-012` がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs --root "$FIXTURE" "$FIXTURE/plugins/alpha/features/a.feature"
        """
      Then Feature・Scenario・Examples の行に `requirement id belongs on a Rule` と出力する
      And その Rule の行に `requirement id must be 1 per Rule` と出力し、失敗する

  @req-check-features-002
  Rule: .feature の Scenario は、テストレベルのタグに ISTQB の名前だけを使用する

    @component-integration
    Scenario: タグ @system の Scenario は、check-features を通過する
      Given テストレベルのタグが @system の 1 つだけの Scenario を含む .feature がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs "$FIXTURE/sample.feature"
        """
      Then コマンドがエラーを表示せずに終了する

    @component-integration
    Scenario: タグ @e2e の Scenario は、check-features で失敗する
      Given テストレベルのタグが @e2e だけの Scenario を含む .feature がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs "$FIXTURE/sample.feature"
        """
      Then コマンドが失敗し、次のメッセージを表示する
        """
        scenario needs exactly 1 test level tag of @component, @component-integration, @system-integration, @system; found none
        """

    @component-integration
    Scenario: タグ @eval と @component の Scenario は、check-features で失敗する
      Given タグが @component と @eval の Scenario を含む .feature がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs "$FIXTURE/sample.feature"
        """
      Then コマンドが失敗し、次のメッセージを表示する
        """
        @eval is allowed only with @system
        """

  @req-check-features-003
  Rule: テスト環境のリポとボードにつなぐ Scenario（@github）は、タグが @system-integration でなければ check-features で失敗する

    @component-integration
    Scenario: タグ @github と @system の Scenario は、check-features で失敗する
      Given タグ @github と @system を持つ Scenario の .feature がある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs "$FIXTURE/sample.feature"
        """
      Then コマンドが失敗し、次のメッセージを表示する
        """
        @github is allowed only with @system-integration
        """

  @req-check-features-004
  Rule: check-features は、もし `.feature` に説明文があるなら、Rule と Scenario が無くても成功する

    @component-integration
    Scenario: `project_list.feature` に Rule が無くても、説明文があると、check-features が成功する
      Given `project_list.feature` に、`Feature: project_list` と説明文だけがある
      When 開発者が次のコマンドを実行する
        """
        node .githooks/pre-commit/check-features.mjs "$FIXTURE/project_list.feature"
        """
      Then 終了コードが 0 になる

  @req-check-features-005
  Rule: check-features は、When に doc string が無いシナリオの commit を許可する

    @system-integration
    Scenario: 「購入者が注文を取り消す」とだけ記載した When があると、commit を作成する
      Given `.feature` のシナリオに、テストレベルのタグと、Given・When・Then がある
      And そのシナリオの When に、「購入者が注文を取り消す」とだけ記載している
      When 開発者が、その `.feature` を commit する
      Then commit が作成される

  @req-check-features-006
  Rule: check-features は、`*` で始まる step を、直前の step と同じ種類として扱う

    @system-integration
    Scenario: 買い物かごの商品を `*` で列挙した Given があると、commit を作成する
      Given `.feature` のシナリオの Given の後に、買い物かごの商品を `*` で列挙した step が 2 つある
      When 開発者が、その `.feature` を commit する
      Then commit が作成される

  @req-check-features-007
  Rule: check-features は、Given か When が無いシナリオの commit を許可する

    @system-integration
    Scenario: 「出題者がゲームを始める」から始まるシナリオがあると、commit を作成する
      Given `.feature` に、When の「出題者がゲームを始める」と、Then の「出題者が回答者の参加を待つ」だけのシナリオがある
      When 開発者が、その `.feature` を commit する
      Then commit が作成される

    @system-integration
    Scenario: 「忍者が 1 人だけ生きている」の次に結果を記載したシナリオがあると、commit を作成する
      Given `.feature` に、Given の「忍者が 1 人だけ生きている」と、Then の「その忍者が生き続ける」だけのシナリオがある
      When 開発者が、その `.feature` を commit する
      Then commit が作成される
