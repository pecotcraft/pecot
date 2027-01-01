Feature: interface-spec validate

  @req-interface-spec-validate-001
  Rule: `interface-spec validate` は、インタフェース定義書の誤りを、誤りのある場所とともに、すべて報告する

    @system @scenario-interface-spec-validate-001
    Scenario: 2 つの製品のインタフェース定義書に誤りが無いと、誤りを 1 件も報告しない
      Given 2 つの製品のインタフェース定義書に、誤りが無い
      When 開発者が、インタフェース定義書を検証する
      Then 検証が成功する
      And 誤りが 1 件も報告されない

    @system @scenario-interface-spec-validate-002
    Scenario: `issue create` の項目に 3 つの誤りがあると、3 つとも報告する
      Given `issue create` の項目で、1 番目の前提条件が空になっている
      And `issue create` の項目で、エラーのときの対処が空になっている
      And `issue create` の要件 `PW-ISSUE-CREATE-02` の文が、空になっている
      When 開発者が、インタフェース定義書を検証する
      Then `issue create` の項目の場所とともに、1 番目の前提条件の空欄が報告される
      And `issue create` の項目の場所とともに、エラーのときの対処の空欄が報告される
      And `PW-ISSUE-CREATE-02` の場所とともに、要件の文の空欄が報告される
      And 検証が失敗する

    @system @scenario-interface-spec-validate-003
    Scenario: `issue create` の項目に廃止した概要があると、`issue create` の項目に概要があることを報告する
      Given `issue create` の項目に、廃止した概要がある
      When 開発者が、インタフェース定義書を検証する
      Then `issue create` の項目の場所とともに、廃止した概要の記載が報告される
      And 検証が失敗する

  @req-interface-spec-validate-002
  Rule: `interface-spec validate` は、開発者が記述する `authored.yaml` と、コードから書き出した `generated.json` の間の、項目の過不足を報告する。`entries` に `partial` を指定した製品では、不足を報告しない

    @system @scenario-interface-spec-validate-004
    Scenario: コードから書き出した項目 `PW-ISSUE-QUICK` が、開発者が記述する定義書に無いと、不足を報告する
      Given コードから書き出した項目の一覧に、`PW-ISSUE-QUICK` がある
      And 開発者が記述する定義書に、`PW-ISSUE-QUICK` が無い
      When 開発者が、インタフェース定義書を検証する
      Then 開発者が記述する定義書に `PW-ISSUE-QUICK` が不足していることが報告される
      And 検証が失敗する

    @system @scenario-interface-spec-validate-005
    Scenario: 開発者が記述する定義書の項目 `PW-ISSUE-OLD` が、コードから書き出した項目の一覧に無いと、削除を求める
      Given 開発者が記述する定義書に、`PW-ISSUE-OLD` がある
      And コードから書き出した項目の一覧に、`PW-ISSUE-OLD` が無い
      When 開発者が、インタフェース定義書を検証する
      Then 開発者が記述する定義書からの `PW-ISSUE-OLD` の削除が求められる
      And 検証が失敗する

    @system @scenario-interface-spec-validate-006
    Scenario: 項目の不足の報告を無効にした製品で、開発者が記述する定義書に `PW-ISSUE-QUICK` が無いと、不足を報告しない
      Given 製品で、項目の不足の報告が無効になっている
      And コードから書き出した項目の一覧に、`PW-ISSUE-QUICK` がある
      And 開発者が記述する定義書に、`PW-ISSUE-QUICK` が無い
      And 製品のソースが、定義書に記載の無い環境変数を読み取っている
      When 開発者が、インタフェース定義書を検証する
      Then 検証が成功する
      And 誤りが 1 件も報告されない

  @req-interface-spec-validate-003
  Rule: `interface-spec validate` は、製品のソースが読み取る環境変数のうち、インタフェース定義書に記載の無いものを報告する

    @system @scenario-interface-spec-validate-007
    Scenario: ソースが読み取る環境変数 `AWS_REGION` がインタフェース定義書に無いと、環境変数とソースのファイルを報告する
      Given pecot-tools のソースのファイルが、環境変数 `AWS_REGION` を読み取っている
      And pecot-tools のインタフェース定義書に、環境変数 `AWS_REGION` が無い
      When 開発者が、インタフェース定義書を検証する
      Then `AWS_REGION` の記載の不足が、`AWS_REGION` を読み取るソースのファイルとともに報告される
      And 検証が失敗する

    @system @scenario-interface-spec-validate-008
    Scenario: ソースの 1 行目が名前を変数で指定して環境変数を読み取っていると、名前を確認できないことを報告する
      Given pecot-tools のソースの 1 行目が、名前を変数で指定して環境変数を読み取っている
      And pecot-tools のソースに、読み取る環境変数の名前を示すコメントが無い
      When 開発者が、インタフェース定義書を検証する
      Then 環境変数の名前を確認できないことが、ソースのファイルと行番号 1 とともに報告される
      And 検証が失敗する

  @req-interface-spec-validate-004
  Rule: `interface-spec validate` は、ツールの名前が、`generated.json` の `names` に指定した語の並びに合わないと報告する

    @system @scenario-interface-spec-validate-009
    Scenario: 語の数が足りない `aws_s3` と、指定に無い語を使用した `aws_s4_ls` があると、2 つの名前の誤りを報告する
      Given ツールの名前の語の並びに、3 語以上の指定がある
      And ツールの名前の語の並びに、2 語目に使用できる語の指定がある
      And pecot-tools に、2 語の名前のツール `aws_s3` がある
      And pecot-tools に、2 語目が指定に無い `s4` のツール `aws_s4_ls` がある
      When 開発者が、インタフェース定義書を検証する
      Then `aws_s3` の語の数の不足が報告される
      And 2 語目の `s4` が指定に無いことが報告される
      And 検証が失敗する

  @req-interface-spec-validate-005
  Rule: `interface-spec validate` は、ツールが環境を変更するかどうかの記載が、1 つの項目の中で食い違うと報告する

    @system @scenario-interface-spec-validate-010
    Scenario: 環境を変更する記載がある `aws_s3_cp` の項目に、読み取り専用の記載があると、食い違いを報告する
      Given `aws_s3_cp` の項目に、環境を変更する記載がある
      And `aws_s3_cp` の項目に、読み取り専用の記載がある
      When 開発者が、インタフェース定義書を検証する
      Then `aws_s3_cp` の項目で、環境を変更する記載と読み取り専用の記載の食い違いが報告される
      And 検証が失敗する

    @system @scenario-interface-spec-validate-011
    Scenario: 読み取りだけの語 `create` を名前に持つ `issue create` の項目に、環境を変更する記載があると、食い違いを報告する
      Given ツールの名前の語の並びに、`create` を読み取りだけの語にする指定がある
      And `issue create` の項目に、環境を変更する記載がある
      When 開発者が、インタフェース定義書を検証する
      Then `issue create` の項目で、環境を変更する記載と読み取りだけの語 `create` の食い違いが報告される
      And 検証が失敗する

  @req-interface-spec-validate-006
  Rule: `interface-spec validate` は、もしツール・スキル・action・ワークフローの `.feature` に説明文が無いなら、その機能の名前を報告する

    @system @scenario-interface-spec-validate-012
    Scenario: ツール `issue_quick` の `.feature` に説明文が無いと、`issue_quick` を報告する
      Given pecot-workflow に、ツール `issue_quick` がある
      And `issue_quick` の `.feature` に、説明文が無い
      When 開発者が、インタフェース定義書を検証する
      Then `issue_quick` の説明文の不足が報告される
      And 検証が失敗する

    @system @scenario-interface-spec-validate-013
    Scenario: ワークフロー `pecot-sample` の `.feature` が無いと、`pecot-sample` を報告する
      Given pecot-actions に、ワークフロー `pecot-sample` がある
      And pecot-actions に、`pecot-sample` の `.feature` が無い
      When 開発者が、インタフェース定義書を検証する
      Then `pecot-sample` の説明文の不足が報告される
      And 検証が失敗する

    @system @scenario-interface-spec-validate-014
    Scenario: スキル `w-sample` の `.feature` に説明文が無いと、`w-sample` を報告する
      Given pecot-workflow に、スキル `w-sample` がある
      And `w-sample` の `.feature` に、説明文が無い
      When 開発者が、インタフェース定義書を検証する
      Then `w-sample` の説明文の不足が報告される
      And 検証が失敗する

  @req-interface-spec-validate-007
  Rule: `interface-spec validate` は、もしスキルの説明文に `SKILL.md` の `description` と同じ文があるなら、そのスキルの名前を報告する

    @system @scenario-interface-spec-validate-015
    Scenario: `w-sample` の説明文と `description` に「Epic を作成します。」があると、`w-sample` を報告する
      Given `w-sample` の `SKILL.md` の `description` に、「Epic を作成します。」がある
      And `w-sample` の説明文に、「Epic を作成します。」がある
      When 開発者が、インタフェース定義書を検証する
      Then `w-sample` の説明文と `description` の、文の重複が報告される
      And 検証が失敗する

  @req-interface-spec-validate-008
  Rule: `interface-spec validate` の結果は、git が追跡しているリポジトリ内のファイルだけで決まる

    @system-integration @scenario-interface-spec-validate-016
    Scenario: git に追加していないファイルが、定義書に記載の無い環境変数を読み取っていると、誤りを報告しない
      Given 検証の対象に、git に追加していないファイルがある
      And そのファイルが、定義書に記載の無い環境変数を読み取っている
      When 開発者が、インタフェース定義書を検証する
      Then 検証が成功する
      And 誤りが 1 件も報告されない

    @system-integration @scenario-interface-spec-validate-017
    Scenario: git が追跡しているソースのファイルを作業ツリーから削除していると、誤りを報告しない
      Given git が追跡しているプラグインのソースのファイルが、作業ツリーに無い
      When 開発者が、インタフェース定義書を検証する
      Then 検証が成功する
      And 誤りが 1 件も報告されない

    @system @scenario-interface-spec-validate-018
    Scenario: プラグインの外にある共有ライブラリのファイルが、定義書に記載の無い環境変数を読み取っていると、その環境変数を報告する
      Given 検証の対象に、プラグインの外にある共有ライブラリのファイルがある
      And その共有ライブラリのファイルが、定義書に記載の無い環境変数を読み取っている
      When 開発者が、インタフェース定義書を検証する
      Then その環境変数の記載の不足が、共有ライブラリのファイルの場所とともに報告される
      And 検証が失敗する

  @req-interface-spec-validate-009
  Rule: `interface-spec validate` は、もし検査できないなら、成功と指摘のどちらにもせず、エラーとして終了する

    @system @scenario-interface-spec-validate-019
    Scenario: リポジトリの外部のファイルを検証の対象に指定していると、検証できずに、エラーで終了する
      Given 検証の対象に、リポジトリの外部のファイルの指定がある
      When 開発者が、インタフェース定義書を検証する
      Then 検証の対象がリポジトリの外部にあることが報告される
      And 検証できずに、エラーで終了する

    @system-integration @scenario-interface-spec-validate-020
    Scenario: git のリポジトリでないディレクトリの定義書を検証すると、検証できずに、エラーで終了する
      Given git のリポジトリでないディレクトリに、プラグインのソースとインタフェース定義書がある
      When 開発者が、インタフェース定義書を検証する
      Then git からファイルの一覧を取得できないことが報告される
      And 検証できずに、エラーで終了する
