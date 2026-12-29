Feature: interface-spec validate

  @req-interface-spec-validate-001
  Rule: `interface-spec validate` は、インタフェース定義書の誤りを、誤りのある場所とともに、すべて報告する

    @system
    Scenario: 誤りの無いインタフェース定義書では、何も出力せずに成功する
      Given 2 つの製品のインタフェース定義書に、誤りが無い
      When 開発者が `interface-spec validate --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/docs-site/src/cli.ts validate --root "$FIXTURE"
        """
      Then 何も出力せず、終了コードが 0 になる

    @system
    Scenario: 1 つの項目に 3 つの誤りがあると、3 つとも報告する
      Given `authored.yaml` の項目 `PW-ISSUE-CREATE` が、`prerequisites` の 1 番目の文と `on_error` を空にしている
      And 同じ項目の要件 `PW-ISSUE-CREATE-02` が、`statement` を空にしている
      When 開発者が `interface-spec validate --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/docs-site/src/cli.ts validate --root "$FIXTURE"
        """
      Then `authored.yaml` のパスと `PW-ISSUE-CREATE: prerequisites[0]: is empty` を含む行を出力する
      And `PW-ISSUE-CREATE: on_error: is empty` を含む行を出力する
      And `PW-ISSUE-CREATE-02: statement: is empty` を含む行を出力する
      And 終了コードが 1 になる

    @system
    Scenario: 項目 `PW-ISSUE-CREATE` に廃止した `summary` があると、`PW-ISSUE-CREATE` と `summary` を含む行を出力する
      Given `authored.yaml` の項目 `PW-ISSUE-CREATE` に、`summary` がある
      When 開発者が `interface-spec validate --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/docs-site/src/cli.ts validate --root "$FIXTURE"
        """
      Then `PW-ISSUE-CREATE` と `summary` を含む行が出力される
      And 終了コードが 1 になる

  @req-interface-spec-validate-002
  Rule: `interface-spec validate` は、開発者が記述する `authored.yaml` と、コードから書き出した `generated.json` の間の、項目の過不足を報告する。`entries` に `partial` を指定した製品では、不足を報告しない

    @system
    Scenario: `generated.json` にある項目が `authored.yaml` に無いと、不足を報告する
      Given `generated.json` に項目 `PW-ISSUE-QUICK` があり、`authored.yaml` に無い
      When 開発者が `interface-spec validate --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/docs-site/src/cli.ts validate --root "$FIXTURE"
        """
      Then `PW-ISSUE-QUICK: entry is missing (present in generated.json)` を含む行を出力する
      And 終了コードが 1 になる

    @system
    Scenario: `authored.yaml` にある項目が `generated.json` に無いと、削除を求める
      Given `authored.yaml` に項目 `PW-ISSUE-OLD` があり、`generated.json` に無い
      When 開発者が `interface-spec validate --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/docs-site/src/cli.ts validate --root "$FIXTURE"
        """
      Then `PW-ISSUE-OLD: entry is not in generated.json (remove it)` を含む行を出力する
      And 終了コードが 1 になる

    @system
    Scenario: 製品が `entries` に `partial` を指定していると、項目の不足を報告しない
      Given `targets.json` が、製品の `entries` に `partial` を指定している
      And `generated.json` に項目 `PW-ISSUE-QUICK` があり、`authored.yaml` に無い
      And 製品のソースが、`authored.yaml` に記載の無い環境変数を読み取っている
      When 開発者が `interface-spec validate --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/docs-site/src/cli.ts validate --root "$FIXTURE"
        """
      Then 何も出力せず、終了コードが 0 になる

  @req-interface-spec-validate-003
  Rule: `interface-spec validate` は、製品のソースが読み取る環境変数のうち、インタフェース定義書に記載の無いものを報告する

    @system
    Scenario: ソースが読み取る環境変数の記載が `authored.yaml` に無いと、環境変数とソースのファイルを報告する
      Given 製品のソース `cli/src/aws.ts` が、環境変数 `AWS_REGION` を読み取っている
      And `authored.yaml` の `environment` に、`AWS_REGION` が無い
      When 開発者が `interface-spec validate --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/docs-site/src/cli.ts validate --root "$FIXTURE"
        """
      Then `environment: AWS_REGION is read by cli/src/aws.ts but not listed` を含む行を出力する
      And 終了コードが 1 になる

    @system
    Scenario: 環境変数の名前を変数で指定して読み取る行は、名前を確認できないので報告する
      Given 製品のソース `cli/src/aws.ts` の 1 行目が、名前を変数で指定して環境変数を読み取っている
      And その行の前に、`interface-env:` のコメントが無い
      When 開発者が `interface-spec validate --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/docs-site/src/cli.ts validate --root "$FIXTURE"
        """
      Then `plugins/pecot-tools/cli/src/aws.ts:1: environment: reads an environment variable by a name` を含む行を出力する
      And 終了コードが 1 になる

  @req-interface-spec-validate-004
  Rule: `interface-spec validate` は、ツールの名前が、`generated.json` の `names` に指定した語の並びに合わないと報告する

    @system
    Scenario: 語の数が足りない名前と、指定に無い語を使用した名前を報告する
      Given `generated.json` の `names` が、3 語以上の名前と、2 語目に使用できる語を指定している
      And `generated.json` に、2 語の名前 `aws_s3` のツールと、2 語目が指定に無い `s4` のツールがある
      When 開発者が `interface-spec validate --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/docs-site/src/cli.ts validate --root "$FIXTURE"
        """
      Then `name: "aws_s3" has 2 word(s) but names expects 3 or more` を含む行を出力する
      And `name: word 2 "s4" is not in names.positions[1]` を含む行を出力する
      And 終了コードが 1 になる

  @req-interface-spec-validate-005
  Rule: `interface-spec validate` は、ツールが環境を変更するかどうかの記載が、1 つの項目の中で食い違うと報告する

    @system
    Scenario: 書き込みの `effects` を持つ項目が、MCP の `readOnlyHint` を `true` にしていると報告する
      Given 項目 `PT-AWS-S3-CP` の `effects` に、`kind` が `write` の行がある
      And 同じ項目が、`annotations.readOnlyHint` を `true` にしている
      When 開発者が `interface-spec validate --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/docs-site/src/cli.ts validate --root "$FIXTURE"
        """
      Then `PT-AWS-S3-CP: effects has kind "write" but annotations.readOnlyHint is true` を含む行を出力する
      And 終了コードが 1 になる

    @system
    Scenario: 読み取りだけの語を名前に持つツールが、書き込みの `effects` を持つと報告する
      Given `generated.json` の `names` が、`create` を読み取りだけの語に指定している
      And ツール `issue create` の項目 `PW-ISSUE-CREATE` の `effects` に、`kind` が `write` の行がある
      When 開発者が `interface-spec validate --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/docs-site/src/cli.ts validate --root "$FIXTURE"
        """
      Then `PW-ISSUE-CREATE: effects[0]: has kind "write" but "create" is a read-only word in names` を含む行を出力する
      And 終了コードが 1 になる

  @req-interface-spec-validate-006
  Rule: `interface-spec validate` は、もしツール・スキル・action・ワークフローの `.feature` に説明文が無いなら、その機能の名前を報告する

    @system
    Scenario: `issue_quick.feature` の `Feature:` の下に説明文が無いと、`issue_quick` を含む行を出力する
      Given `generated.json` と `authored.yaml` に、ツール `issue_quick` がある
      And `issue_quick.feature` の `Feature:` の下に、説明文が無い
      When 開発者が `interface-spec validate --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/docs-site/src/cli.ts validate --root "$FIXTURE"
        """
      Then `Feature 'issue_quick' has no description` を含む行が出力される
      And 終了コードが 1 になる

    @system
    Scenario: ワークフロー `pecot-sample` の `.feature` が無いと、`pecot-sample` を含む行を出力する
      Given `actions/workflows/` に、`pecot-sample.yml` がある
      And Feature の名前が `pecot-sample` の `.feature` が無い
      When 開発者が `interface-spec validate --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/docs-site/src/cli.ts validate --root "$FIXTURE"
        """
      Then `Feature 'pecot-sample' has no description` を含む行が出力される
      And 終了コードが 1 になる

    @system
    Scenario: スキル `w-sample` の `.feature` に説明文が無いと、`w-sample` を含む行を出力する
      Given `plugins/pecot-workflow/skills/w-sample/` に、`SKILL.md` がある
      And `w-sample.feature` の `Feature:` の下に、説明文が無い
      When 開発者が `interface-spec validate --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/docs-site/src/cli.ts validate --root "$FIXTURE"
        """
      Then `Feature 'w-sample' has no description` を含む行が出力される
      And 終了コードが 1 になる

  @req-interface-spec-validate-007
  Rule: `interface-spec validate` は、もしスキルの説明文に `SKILL.md` の `description` と同じ文があるなら、そのスキルの名前を報告する

    @system
    Scenario: `w-sample` の説明文と `description` に「Epic を作成します。」があると、`w-sample` を含む行を出力する
      Given `w-sample` の `SKILL.md` の `description` に、「Epic を作成します。」がある
      And `w-sample.feature` の説明文に、「Epic を作成します。」がある
      When 開発者が `interface-spec validate --root <リポジトリ>` を実行する
        """
        pnpm exec tsx libs/docs-site/src/cli.ts validate --root "$FIXTURE"
        """
      Then `Feature 'w-sample' repeats a sentence of the SKILL.md description` を含む行が出力される
      And 終了コードが 1 になる
