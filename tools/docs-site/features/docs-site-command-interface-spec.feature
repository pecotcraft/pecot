Feature: インタフェース定義書の検査と要件の収集

  @DOCS_SITE-COMMAND-INTERFACE_SPEC-001
  Rule: `interface-spec validate` は、インタフェース定義書の誤りを、誤りのある場所とともに、すべて報告する

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-001-001
    Scenario: 2 つの製品のインタフェース定義書に誤りが無いと、誤りを 1 件も報告しない
      Given 2 つの製品のインタフェース定義書に、誤りが無い
      When 開発者が、インタフェース定義書を検証する
      Then 検証が成功する
      And 誤りが 1 件も報告されない

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-001-002
    Scenario: `issue create` の項目に 3 つの誤りがあると、3 つとも報告する
      Given `issue create` の項目で、1 番目の前提条件が空になっている
      And `issue create` の項目で、エラーのときの対処が空になっている
      And `issue create` の要件 `PW-ISSUE-CREATE-02` の文が、空になっている
      When 開発者が、インタフェース定義書を検証する
      Then `issue create` の項目の場所とともに、1 番目の前提条件の空欄が報告される
      And `issue create` の項目の場所とともに、エラーのときの対処の空欄が報告される
      And `PW-ISSUE-CREATE-02` の場所とともに、要件の文の空欄が報告される
      And 検証が失敗する

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-001-003
    Scenario: `issue create` の項目に廃止した概要があると、`issue create` の項目に概要があることを報告する
      Given `issue create` の項目に、廃止した概要がある
      When 開発者が、インタフェース定義書を検証する
      Then `issue create` の項目の場所とともに、廃止した概要の記載が報告される
      And 検証が失敗する

  @DOCS_SITE-COMMAND-INTERFACE_SPEC-002
  Rule: `interface-spec validate` は、開発者が記述する `authored.yaml` と、コードから書き出した `generated.json` の間の、項目の過不足を報告する。`entries` に `partial` を指定した製品では、不足を報告しない

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-002-001
    Scenario: コードから書き出した項目 `PW-ISSUE-QUICK` が、開発者が記述する定義書に無いと、不足を報告する
      Given コードから書き出した項目の一覧に、`PW-ISSUE-QUICK` がある
      And 開発者が記述する定義書に、`PW-ISSUE-QUICK` が無い
      When 開発者が、インタフェース定義書を検証する
      Then 開発者が記述する定義書に `PW-ISSUE-QUICK` が不足していることが報告される
      And 検証が失敗する

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-002-002
    Scenario: 開発者が記述する定義書の項目 `PW-ISSUE-OLD` が、コードから書き出した項目の一覧に無いと、削除を求める
      Given 開発者が記述する定義書に、`PW-ISSUE-OLD` がある
      And コードから書き出した項目の一覧に、`PW-ISSUE-OLD` が無い
      When 開発者が、インタフェース定義書を検証する
      Then 開発者が記述する定義書からの `PW-ISSUE-OLD` の削除が求められる
      And 検証が失敗する

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-002-003
    Scenario: 項目の不足の報告を無効にした製品で、開発者が記述する定義書に `PW-ISSUE-QUICK` が無いと、不足を報告しない
      Given 製品で、項目の不足の報告が無効になっている
      And コードから書き出した項目の一覧に、`PW-ISSUE-QUICK` がある
      And 開発者が記述する定義書に、`PW-ISSUE-QUICK` が無い
      And 製品のソースが、定義書に記載の無い環境変数を読み取っている
      When 開発者が、インタフェース定義書を検証する
      Then 検証が成功する
      And 誤りが 1 件も報告されない

  @DOCS_SITE-COMMAND-INTERFACE_SPEC-003
  Rule: `interface-spec validate` は、製品のソースが読み取る環境変数のうち、インタフェース定義書に記載の無いものを報告する

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-003-001
    Scenario: ソースが読み取る環境変数 `AWS_REGION` がインタフェース定義書に無いと、環境変数とソースのファイルを報告する
      Given pecot-tools のソースのファイルが、環境変数 `AWS_REGION` を読み取っている
      And pecot-tools のインタフェース定義書に、環境変数 `AWS_REGION` が無い
      When 開発者が、インタフェース定義書を検証する
      Then `AWS_REGION` の記載の不足が、`AWS_REGION` を読み取るソースのファイルとともに報告される
      And 検証が失敗する

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-003-002
    Scenario: ソースの 1 行目が名前を変数で指定して環境変数を読み取っていると、名前を確認できないことを報告する
      Given pecot-tools のソースの 1 行目が、名前を変数で指定して環境変数を読み取っている
      And pecot-tools のソースに、読み取る環境変数の名前を示すコメントが無い
      When 開発者が、インタフェース定義書を検証する
      Then 環境変数の名前を確認できないことが、ソースのファイルと行番号 1 とともに報告される
      And 検証が失敗する

  @DOCS_SITE-COMMAND-INTERFACE_SPEC-004
  Rule: `interface-spec validate` は、ツールの名前が、`generated.json` の `names` に指定した語の並びに合わないと報告する

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-004-001
    Scenario: 語の数が足りない `aws_s3` と、指定に無い語を使用した `aws_s4_ls` があると、2 つの名前の誤りを報告する
      Given ツールの名前の語の並びに、3 語以上の指定がある
      And ツールの名前の語の並びに、2 語目に使用できる語の指定がある
      And pecot-tools に、2 語の名前のツール `aws_s3` がある
      And pecot-tools に、2 語目が指定に無い `s4` のツール `aws_s4_ls` がある
      When 開発者が、インタフェース定義書を検証する
      Then `aws_s3` の語の数の不足が報告される
      And 2 語目の `s4` が指定に無いことが報告される
      And 検証が失敗する

  @DOCS_SITE-COMMAND-INTERFACE_SPEC-005
  Rule: `interface-spec validate` は、ツールが環境を変更するかどうかの記載が、1 つの項目の中で食い違うと報告する

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-005-001
    Scenario: 環境を変更する記載がある `aws_s3_cp` の項目に、読み取り専用の記載があると、食い違いを報告する
      Given `aws_s3_cp` の項目に、環境を変更する記載がある
      And `aws_s3_cp` の項目に、読み取り専用の記載がある
      When 開発者が、インタフェース定義書を検証する
      Then `aws_s3_cp` の項目で、環境を変更する記載と読み取り専用の記載の食い違いが報告される
      And 検証が失敗する

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-005-002
    Scenario: 読み取りだけの語 `create` を名前に持つ `issue create` の項目に、環境を変更する記載があると、食い違いを報告する
      Given ツールの名前の語の並びに、`create` を読み取りだけの語にする指定がある
      And `issue create` の項目に、環境を変更する記載がある
      When 開発者が、インタフェース定義書を検証する
      Then `issue create` の項目で、環境を変更する記載と読み取りだけの語 `create` の食い違いが報告される
      And 検証が失敗する

  @DOCS_SITE-COMMAND-INTERFACE_SPEC-006
  Rule: `interface-spec validate` は、もしツール・スキル・action・ワークフローの `.feature` に説明文が無いなら、その機能の名前を報告する

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-006-001
    Scenario: ツール `issue_quick` の `.feature` に説明文が無いと、`issue_quick` を報告する
      Given pecot-workflow に、ツール `issue_quick` がある
      And `issue_quick` の `.feature` に、説明文が無い
      When 開発者が、インタフェース定義書を検証する
      Then `issue_quick` の説明文の不足が報告される
      And 検証が失敗する

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-006-002
    Scenario: ワークフロー `pecot-sample` の `.feature` が無いと、`pecot-sample` を報告する
      Given pecot-actions に、ワークフロー `pecot-sample` がある
      And pecot-actions に、`pecot-sample` の `.feature` が無い
      When 開発者が、インタフェース定義書を検証する
      Then `pecot-sample` の説明文の不足が報告される
      And 検証が失敗する

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-006-003
    Scenario: スキル `w-sample` の `.feature` に説明文が無いと、`w-sample` を報告する
      Given pecot-workflow に、スキル `w-sample` がある
      And `w-sample` の `.feature` に、説明文が無い
      When 開発者が、インタフェース定義書を検証する
      Then `w-sample` の説明文の不足が報告される
      And 検証が失敗する

  @DOCS_SITE-COMMAND-INTERFACE_SPEC-007
  Rule: `interface-spec validate` は、もしスキルの説明文に `SKILL.md` の `description` と同じ文があるなら、そのスキルの名前を報告する

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-007-001
    Scenario: `w-sample` の説明文と `description` に「Epic を作成します。」があると、`w-sample` を報告する
      Given `w-sample` の `SKILL.md` の `description` に、「Epic を作成します。」がある
      And `w-sample` の説明文に、「Epic を作成します。」がある
      When 開発者が、インタフェース定義書を検証する
      Then `w-sample` の説明文と `description` の、文の重複が報告される
      And 検証が失敗する

  @DOCS_SITE-COMMAND-INTERFACE_SPEC-008
  Rule: `interface-spec validate` の結果は、git が追跡しているリポジトリ内のファイルだけで決まる

    @system-integration @DOCS_SITE-COMMAND-INTERFACE_SPEC-008-001
    Scenario: git に追加していないファイルが、定義書に記載の無い環境変数を読み取っていると、誤りを報告しない
      Given 検証の対象に、git に追加していないファイルがある
      And そのファイルが、定義書に記載の無い環境変数を読み取っている
      When 開発者が、インタフェース定義書を検証する
      Then 検証が成功する
      And 誤りが 1 件も報告されない

    @system-integration @DOCS_SITE-COMMAND-INTERFACE_SPEC-008-002
    Scenario: git が追跡しているソースのファイルを作業ツリーから削除していると、誤りを報告しない
      Given git が追跡しているプラグインのソースのファイルが、作業ツリーに無い
      When 開発者が、インタフェース定義書を検証する
      Then 検証が成功する
      And 誤りが 1 件も報告されない

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-008-003
    Scenario: プラグインの外にある共有ライブラリのファイルが、定義書に記載の無い環境変数を読み取っていると、その環境変数を報告する
      Given 検証の対象に、プラグインの外にある共有ライブラリのファイルがある
      And その共有ライブラリのファイルが、定義書に記載の無い環境変数を読み取っている
      When 開発者が、インタフェース定義書を検証する
      Then その環境変数の記載の不足が、共有ライブラリのファイルの場所とともに報告される
      And 検証が失敗する

  @DOCS_SITE-COMMAND-INTERFACE_SPEC-009
  Rule: `interface-spec validate` は、もし検査できないなら、成功と指摘のどちらにもせず、エラーとして終了する

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-009-001
    Scenario: リポジトリの外部のファイルを検証の対象に指定していると、検証できずに、エラーで終了する
      Given 検証の対象に、リポジトリの外部のファイルの指定がある
      When 開発者が、インタフェース定義書を検証する
      Then 検証の対象がリポジトリの外部にあることが報告される
      And 検証できずに、エラーで終了する

    @system-integration @DOCS_SITE-COMMAND-INTERFACE_SPEC-009-002
    Scenario: git のリポジトリでないディレクトリの定義書を検証すると、検証できずに、エラーで終了する
      Given git のリポジトリでないディレクトリに、プラグインのソースとインタフェース定義書がある
      When 開発者が、インタフェース定義書を検証する
      Then git からファイルの一覧を取得できないことが報告される
      And 検証できずに、エラーで終了する

  @DOCS_SITE-COMMAND-INTERFACE_SPEC-010
  Rule: `interface-spec links` は、テストに記載した ID のうち、インタフェース定義書に無いものを、ファイルと行番号とともに報告する

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-010-001
    Scenario: テストのすべての ID がインタフェース定義書にあると、誤りを 1 件も報告しない
      Given pecot-workflow のテストに、インタフェース定義書にある ID `PW-ISSUE-CREATE-01` がある
      And どのテストにも、ほかの ID が無い
      When 開発者が、テストに記載した ID を、インタフェース定義書と照合する
      Then 照合が成功する
      And 誤りが 1 件も報告されない

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-010-002
    Scenario: インタフェース定義書に無い ID と、ほかの製品の ID がテストにあると、2 つの ID を報告する
      Given pecot-tools のテストの 4 行目に、インタフェース定義書に無い ID `PT-AWS-S3-LS-99` がある
      And pecot-workflow のテストの 2 行目に、pecot-tools の ID `PT-COMMON-01` がある
      When 開発者が、テストに記載した ID を、インタフェース定義書と照合する
      Then `PT-AWS-S3-LS-99` が、pecot-tools のテストのファイルと行番号 4 とともに報告される
      And `PT-COMMON-01` が、pecot-workflow のテストのファイルと行番号 2 とともに報告される
      And 照合が失敗する

  @DOCS_SITE-COMMAND-INTERFACE_SPEC-011
  Rule: `interface-spec links` は、`targets.json` の `coverage` が `on` の製品では、どのテストにも記載の無いインタフェース定義書の ID も報告する

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-011-001
    Scenario: テストに記載の無い ID の報告を有効にした製品で、`PW-COMMON-01` がどのテストにも無いと、`PW-COMMON-01` を報告する
      Given pecot-workflow で、テストに記載の無い ID の報告が有効になっている
      And インタフェース定義書の ID `PW-COMMON-01` が、どのテストにも無い
      When 開発者が、テストに記載した ID を、インタフェース定義書と照合する
      Then `PW-COMMON-01` がどのテストにも無いことが報告される
      And 照合が失敗する

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-011-002
    Scenario: テストに記載の無い ID の報告を無効にした製品で、`PW-COMMON-01` がどのテストにも無いと、`PW-COMMON-01` を報告しない
      Given pecot-workflow で、テストに記載の無い ID の報告が無効になっている
      And インタフェース定義書の ID `PW-COMMON-01` が、どのテストにも無い
      When 開発者が、テストに記載した ID を、インタフェース定義書と照合する
      Then `PW-COMMON-01` が報告されない

  @DOCS_SITE-COMMAND-INTERFACE_SPEC-012
  Rule: `interface-spec links` の結果は、git が追跡しているリポジトリ内のファイルだけで決まる

    @system-integration @DOCS_SITE-COMMAND-INTERFACE_SPEC-012-001
    Scenario: git に追加していないテストのファイルに、定義書に記載の無い ID があると、誤りを報告しない
      Given 照合の対象に、git に追加していないテストのファイルがある
      And そのテストのファイルに、定義書に記載の無い ID がある
      When 開発者が、テストに記載した ID を、インタフェース定義書と照合する
      Then 照合が成功する
      And 誤りが 1 件も報告されない

  @DOCS_SITE-COMMAND-INTERFACE_SPEC-013
  Rule: `interface-spec links` は、もし検査できないなら、成功と指摘のどちらにもせず、エラーとして終了する

    @system-integration @DOCS_SITE-COMMAND-INTERFACE_SPEC-013-001
    Scenario: git のリポジトリでないディレクトリのテストを定義書と照合すると、照合できずに、エラーで終了する
      Given git のリポジトリでないディレクトリに、プラグインのテストとインタフェース定義書がある
      When 開発者が、テストに記載した ID を、インタフェース定義書と照合する
      Then git からファイルの一覧を取得できないことが報告される
      And 照合できずに、エラーで終了する

  @DOCS_SITE-COMMAND-INTERFACE_SPEC-014
  Rule: `interface-spec requirements` は、すべての project の識別子のある Rule を、Feature の名前とともに返す

    @system-integration @DOCS_SITE-COMMAND-INTERFACE_SPEC-014-001
    Scenario: プラグイン・ライブラリ・git の hook の project に識別子のある Rule があると、どの project の Rule も要件の一覧に表示する
      Given リポジトリに、pecot-workflow・pecot-actions・text-rules・githooks の 4 つの project がある
      And どの project にも、識別子のある Rule がある
      And どの project にも、識別子の無い Rule がある
      When 開発者が、要件の一覧を取得する
      Then 要件の一覧に、4 つの project の識別子のある Rule だけが表示される
      And どの要件にも、識別子・Rule の文・Feature の名前・Rule の場所が表示される

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-014-002
    Scenario: 2 つの Rule に同じ識別子があると、2 つの Rule の場所を報告する
      Given pecot-workflow の Rule と pecot-visual の Rule に、同じ識別子がある
      When 開発者が、要件の一覧を取得する
      Then 識別子の重複が、2 つの Rule の場所とともに報告される
      And 要件の一覧の取得が失敗する

    @system @DOCS_SITE-COMMAND-INTERFACE_SPEC-014-003
    Scenario: MCP のツールとスキルの名前がどちらも `issue_check` だと、名前の重複を報告する
      Given pecot-workflow に、名前が `issue_check` の MCP のツールがある
      And pecot-workflow に、名前が `issue_check` のスキルがある
      And 名前が `issue_check` の Feature に、識別子のある Rule がある
      When 開発者が、要件の一覧を取得する
      Then `issue_check` が MCP のツールとスキルの両方の名前であることが報告される
      And 要件の一覧の取得が失敗する
