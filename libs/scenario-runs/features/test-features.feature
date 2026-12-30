Feature: test-features

  @req-test-features-001
  Rule: テスト環境につなぐ target は、同じ project の `test-features` の対象外のシステムテストとシステム統合テストのシナリオを、eval を除いてすべて実行する

    @component
    Scenario: 記録の無い @eval があっても、test-features-github は claude plugin eval を呼ばない
      Given 記録の無い @eval の Scenario と、@eval の無い @system の Scenario が 1 つずつある
      When 開発者が次のコマンドでシナリオを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-github
        """
      Then @eval の無い Scenario だけが実行される
      And `claude plugin eval` は呼ばれない

    @system
    Scenario: テスト環境につなぐ target は @system の Scenario だけを実行する
      Given タグ @system の Scenario と、失敗する @component-integration の Scenario が 1 つずつある
      When 開発者が次のコマンドを実行する
        """
        node libs/scenario-runs/bin/test-features.mjs --features "$FIXTURE"
        """
      Then 1 つの Scenario だけが実行され、パスする

    @system
    Scenario: テスト環境につなぐ target は @system-integration の Scenario も実行する
      Given タグ @system の Scenario と、タグ @system-integration の Scenario が 1 つずつある
      When 開発者が次のコマンドを実行する
        """
        node libs/scenario-runs/bin/test-features.mjs --features "$FIXTURE"
        """
      Then 2 つの Scenario が実行され、パスする

    @component-integration
    Scenario: ci に `@github` のある Scenario と無い Scenario があると、`ci:test-features-github` は `@github` のある Scenario だけを実行する
      Given ci に、`@github` のある `@system-integration` の Scenario と、`@github` の無い `@system-integration` の Scenario がある
      When 開発者が、次のコマンドの target を、.feature と設定のファイルだけ試しのものに替えて実行する
        """
        pnpm exec nx run ci:test-features-github
        """
      Then `@github` のある Scenario だけが実行される

    @component-integration
    Scenario: ci に `@github` のある Scenario と無い Scenario があると、`ci:test-features` は `@github` の無い Scenario だけを実行する
      Given ci に、`@github` のある `@system-integration` の Scenario と、`@github` の無い `@system-integration` の Scenario がある
      When 開発者が、次のコマンドの target を、.feature と設定のファイルだけ試しのものに替えて実行する
        """
        pnpm exec nx run ci:test-features
        """
      Then `@github` の無い Scenario だけが実行される

    @component-integration
    Scenario: ci 以外の project がテスト環境につなぐ target を持つと、その `test-features` は `@system` の Scenario を実行しない
      Given タグ @component-integration の Scenario と、失敗する @system の Scenario が 1 つずつある
      When 開発者が、次の target のどれかを持つ、ci 以外の各 project で、test-features のコマンドを設定のファイルだけ試しのものに替えて実行する
        """
        test-features-github
        test-features-aws
        """
      Then どの project でも、1 つの Scenario だけが実行され、パスする

    @component-integration
    Scenario: ci 以外の project がテスト環境につなぐ target を持つと、その `test-features` は `@system-integration` の Scenario を実行しない
      Given タグ @component-integration の Scenario と、失敗する @system-integration の Scenario が 1 つずつある
      When 開発者が、次の target のどれかを持つ、ci 以外の各 project で、test-features のコマンドを設定のファイルだけ試しのものに替えて実行する
        """
        test-features-github
        test-features-aws
        """
      Then どの project でも、1 つの Scenario だけが実行され、パスする

  @req-test-features-002
  Rule: テスト環境につなぐ target は、実行するシナリオの内容を変更していなければ、`.feature` を変更していても、前回の結果を使用する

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

  @req-test-features-003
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

  @req-test-features-004
  Rule: test-features-eval は、main から変更されたスキルの eval だけを、ブランチごとに 1 度実行する。実行済みの eval は、開発者が再実行を指定したときだけ実行する。開発者がシナリオか全件を指定したときは、指定されたものを実行する

    @system
    Scenario: スキルのディレクトリの外だけを変更したブランチでは、@eval を 1 本も選ばない
      Given main から `libs/workflow-core` と `cli/templates` のファイルだけを変更したブランチがある
      When 開発者が eval のコマンドを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval
        """
      Then 選ばれる @eval は 0 本になる
      And `claude plugin eval` は呼ばれない

    @system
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

    @system-integration
    Scenario: 分岐の後に main で変更されたスキルの eval は選ばない
      Given main から分岐したブランチで、w-pr のスキルを変更してコミットしている
      And 分岐の後に、main で w-active のスキルを変更してコミットしている
      When 開発者が eval のコマンドを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval
        """
      Then 選ばれる eval は、w-pr の 1 本だけになる

    @system-integration
    Scenario: コミットしていないスキルの変更も、main からの変更として扱う
      Given main から分岐したブランチの作業ツリーで、w-pr のスキルに未追跡のファイルを追加している
      When 開発者が eval のコマンドを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval
        """
      Then 選ばれる eval は、w-pr の 1 本だけになる

    @component
    Scenario: シナリオを指定すると、スキルを変更していなくても、そのシナリオを実行する
      Given main から、どのスキルも変更していないブランチがある
      When 開発者が eval のコマンドを実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- plugins/pecot-workflow/features/w-pr.feature:4
        """
      Then w-pr の @eval の 1 本だけが選ばれる

  @req-test-features-005
  Rule: eval は、インストール済みの版ではなく、作業ツリーのプラグインを評価する。モデルを固定して 3 回実行し、3 回とも、すべての採点に合格したときだけ合格にする。1 回のコマンドの費用には上限がある

    @component
    Scenario: eval のコマンドは、固定のモデルと費用の上限を claude plugin eval に渡す
      Given @eval の Scenario が 1 つ選ばれる
      When 開発者が次のコマンドで w-pr の @eval を判定する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- plugins/pecot-workflow/features/w-pr.feature:4
        """
      Then `claude plugin eval` の引数に `--model claude-sonnet-5-5` と `--judge-model claude-sonnet-5-5` がある
      And `claude plugin eval` の引数に `--ablation none`・`--runs 3`・`--threshold 1` がある
      And `claude plugin eval` の引数に `--max-cost-usd 5` がある

    @component
    Scenario: eval の記録に、プラグイン無しの通過率を書かない
      Given `claude plugin eval` が 3 回のうち 2 回の合格を返す
      When 開発者が次のコマンドで w-pr の @eval を判定する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- plugins/pecot-workflow/features/w-pr.feature:4
        """
      Then 記録の結果が failed になる
      And 記録に `without_plugin_pass_rate` の欄が無い

    @component-integration
    Scenario: 作業ツリーで変更したスキルの文で評価する
      Given 作業ツリーで、w-pr の SKILL.md を、コミットせずに変更している
      When 開発者が次のコマンドで w-pr の eval を実行し、プラグインを読み込む
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- plugins/pecot-workflow/features/w-pr.feature:7
        """
      Then `claude plugin eval` に渡すプラグインの SKILL.md が、作業ツリーの内容と一致する

  @req-test-features-006
  Rule: eval のシナリオは、Given で評価の前の状態を、When で利用者の依頼を、Then で採点の基準を指定する。Then は、決まった形の文なら機械で、採点の定義を付けていればその定義で、ほかはモデルで採点する。形に誤りのあるシナリオは、評価の前に失敗とする

    @component
    Scenario: 「スキルを呼び出す」の形の Then は、ツールの呼び出しの記録で採点する
      Given eval のシナリオの Then に「子のセッションが w-pr スキルを呼び出す」と記載している
      When 開発者が次のコマンドで eval を実行し、採点の基準を求める
        """
        node libs/scenario-runs/bin/test-features.mjs --eval --features "$FIXTURE"
        """
      Then 採点の基準は、Skill ツールで w-pr を呼び出したかを確かめる機械の採点になる

    @component
    Scenario: 採点の定義を付けた Then は、その定義で採点する
      Given eval のシナリオの Then に、正規表現 `Closes #7` の採点の定義を付けている
      When 開発者が次のコマンドで eval を実行し、採点の基準を求める
        """
        node libs/scenario-runs/bin/test-features.mjs --eval --features "$FIXTURE"
        """
      Then 採点の基準は、Then に付けた正規表現の採点になる

    @component
    Scenario: 決まった形でも、定義を付けてもいない Then は、Then の文を基準にしてモデルで採点する
      Given eval のシナリオの Then に「返信に、PR の URL と、CI を待つことが書かれている」と記載している
      When 開発者が次のコマンドで eval を実行し、採点の基準を求める
        """
        node libs/scenario-runs/bin/test-features.mjs --eval --features "$FIXTURE"
        """
      Then 採点の基準は、Then の文を基準にしたモデルの採点になる

    @component-integration
    Scenario: 依頼の文の無い eval のシナリオは、評価の前に失敗する
      Given When に依頼の文を付けていない eval のシナリオがある
      When 開発者が次のコマンドを実行する
        """
        node libs/scenario-runs/bin/test-features.mjs --eval --features "$FIXTURE"
        """
      Then コマンドは失敗する
      And `claude plugin eval` は起動されない

  @req-test-features-007
  Rule: eval は、評価するスキルの gh と pecot-workflow の MCP サーバが GitHub へ送る要求に、シナリオで用意した応答を返す。用意していない要求は失敗にする

    @component
    Scenario: PR の REST のパスに対する、REST の pulls の項目の応答
      Given Scenario の mock の github に、PR #21 の REST の形の fixture がある
      When 開発者が次のコマンドで gh api を実行する
        """
        gh api --hostname github.com repos/example-org/example-app/pulls/21
        """
      Then 応答は REST の pulls の項目 `state`・`merged`・`mergeable`・`head.sha` を含む

    @component
    Scenario: check-runs のパスに対する、ページの配列の応答
      Given Scenario の mock の github に、PR #21 の head の commit で成功した check の fixture がある
      When 開発者が次のコマンドで gh api を実行する
        """
        gh api --hostname github.com --paginate --slurp "repos/example-org/example-app/commits/<head の SHA>/check-runs?filter=latest&per_page=100"
        """
      Then 応答は JSON の配列になり、配列の各要素は 1 ページの応答になる

    @component
    Scenario: 同じパスへの複数回の呼び出しに対する、fixture の順番の応答
      Given Scenario の mock の github に、PR #21 の fixture が 2 つある
      And 1 つ目の fixture の PR は open で、2 つ目の fixture の PR は merged になっている
      When 開発者が次のコマンドで gh api を 3 回実行する
        """
        gh api --hostname github.com repos/example-org/example-app/pulls/21
        """
      Then 1 回目の応答は open で、2 回目と 3 回目の応答は merged になる

    @component
    Scenario: mock に fixture が存在しないパスに対する、エラーの応答
      Given Scenario の mock の github に、PR #21 の fixture だけがある
      When 開発者が次のコマンドで gh api を実行する
        """
        gh api --hostname github.com repos/example-org/example-app/pulls/22
        """
      Then gh は GitHub に問い合わせず、終了コード 1 で終了する
      And stderr に、`gh:` で始まる行を出力する

    @component
    Scenario: eval の子の PATH の先頭が mock の gh のディレクトリになる
      Given @eval の Scenario に、mock の github のディレクトリがある
      When scenario-runs が次のケースで claude plugin eval を起動する
        """
        w-pr
        """
      Then 子の環境の `PATH` の先頭が mock の gh のディレクトリになる
      And 子の環境の `EVAL_GH_MOCKS` が Scenario の mock の github のディレクトリを指す

    @component-integration
    Scenario: pr_wait を mock の github の fixture で呼び出すと、CI_PASSED を返す
      Given Scenario の mock の github に、PR #21 と、空の timeline の fixture がある
      And Scenario の mock の github に、PR #21 の head の commit で成功した check の fixture がある
      When 開発者が、GitHub の API の接続先を mock の github にして、pr_wait を次の入力で呼び出す
        """
        {"mode": "ci", "pr_ref": "https://github.com/example-org/example-app/pull/21"}
        """
      Then 結果の `outcome` は `CI_PASSED` になる

  @req-test-features-008
  Rule: eval は、評価するスキルが書き込める一時ディレクトリを作成し、実行の後に削除する

    @component
    Scenario: 子の TMPDIR をキャッシュのディレクトリの下に作成する
      Given 親の TMPDIR が `/tmp` で、`XDG_CACHE_HOME` が設定されていない
      When 開発者が次のコマンドで eval を実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- plugins/pecot-workflow/features/w-pr.feature:4
        """
      Then 子の環境変数の TMPDIR が `~/.cache/pecot/eval/` の下のディレクトリになる
      And 実行の後に、そのディレクトリが削除されている

    @component
    Scenario: `XDG_CACHE_HOME` が絶対パスなら、その下に子の TMPDIR を作成する
      Given `XDG_CACHE_HOME` に絶対パスの `/var/cache/dev` を設定している
      When 開発者が次のコマンドで eval を実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- plugins/pecot-workflow/features/w-pr.feature:4
        """
      Then 子の環境変数の TMPDIR が `/var/cache/dev/pecot/eval/` の下のディレクトリになる

    @component
    Scenario: キャッシュのディレクトリの下に `pecot/eval/` が無ければ、`pecot/eval/` を作成する
      Given キャッシュのディレクトリの下に `pecot/eval/` が無い
      When 開発者が次のコマンドで eval を実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- plugins/pecot-workflow/features/w-pr.feature:4
        """
      Then `pecot/eval/` が作成されている
      And `claude plugin eval` が起動される

    @component
    Scenario: `pecot/eval/` の下で、更新から 24 時間が経過した一時ディレクトリを削除する
      Given `pecot/eval/` の下に、24 時間より前に更新したディレクトリと、1 時間前に更新したディレクトリがある
      When 開発者が次のコマンドで eval を実行する
        """
        pnpm exec nx run pecot-workflow:test-features-eval -- plugins/pecot-workflow/features/w-pr.feature:4
        """
      Then 24 時間より前に更新したディレクトリが削除されている
      And 1 時間前に更新したディレクトリが残っている

  @req-test-features-009
  Rule: テスト環境につなぐ target は、もし GitHub Actions の実行が失敗し、結論がシナリオの期待と異なるなら、失敗した step のログを job と step の名前とともに出力する

    @system
    Scenario: 結論が success になるはずの pecot-board-sync.yml の実行が failure になると、「Sync the board」の step のログを出力する
      Given シナリオに、`pecot-board-sync.yml` の実行の結論が success になることを確認する step がある
      And テスト環境のリポの `pecot-board-sync.yml` が、`sync` の job の `Sync the board` の step で失敗する状態になっている
      And `Sync the board` の step が「error: could not write 1 Issue to the board」を出力する
      When 開発者が次のコマンドで、実行の結論を確認するシナリオを実行する
        """
        pnpm exec nx run pecot-actions:test-features-github
        """
      Then 失敗した job の名前 `sync` と、step の名前 `Sync the board` が出力される
      And `Sync the board` の step のログの「error: could not write 1 Issue to the board」が出力される

  @req-test-features-010
  Rule: テスト環境につなぐ target は、もし失敗した step のログを GitHub から取得できないなら、ログを取得できない理由を出力する

    @system
    Scenario: ログの取得に GitHub が 404 を返すと、実行の結論と「HTTP 404」を出力する
      Given シナリオに、`pecot-board-sync.yml` の実行の結論が success になることを確認する step がある
      And テスト環境のリポの `pecot-board-sync.yml` が、`sync` の job の `Sync the board` の step で失敗する状態になっている
      And GitHub が、`pecot-board-sync.yml` の実行の job のログの取得に 404 を返す
      When 開発者が次のコマンドで、実行の結論を確認するシナリオを実行する
        """
        pnpm exec nx run pecot-actions:test-features-github
        """
      Then 実行の結論の failure が出力される
      And ログを取得できない理由として「HTTP 404」が出力される
