Feature: file_brief

  編集したスライドのレイアウトの規約を、エージェントに通知するツールです。エージェントがファイルを編集した後に、hook が使用します。

  @req-file_brief-001
  Rule: file_brief は、Slidev のプロジェクトの pages/ のページを編集すると、ページの layout に対応する参照の YAML から、規約の節を原文のまま 3500 バイトまで返す

    @system @scenario-file_brief-001
    Scenario: ページを編集すると、レイアウトの仕様の YAML のパスと、規約の節を通知する
        Given テーマのレイアウトの仕様の YAML に、規約の節が記述されている
        And 同じ YAML に、規約ではない節も記述されている
        When エージェントが、そのレイアウトのページを作成する
        And フックが、ページのレイアウトの規約を取得する
        Then レイアウトの仕様の YAML のパスが、エージェントに通知される
        And 規約の節が、YAML の記述と同じ文字列でエージェントに通知される
        And 規約ではない節は通知されない
        And ページの内容は変わらない
        And レイアウトの仕様の YAML の内容は変わらない

    @component-integration @scenario-file_brief-002
    Scenario: 箇条書きに字下げが無く、途中に行頭からのコメントがあっても、節のすべての項目を通知する
        Given レイアウトの仕様の YAML の規約の節に、字下げの無い箇条書きの項目が 2 つある
        And 2 つの項目の間に、行頭からのコメントがある
        And その節の後ろに、行頭からのコメントと、別の規約の節が続く
        When エージェントが、そのレイアウトのページを作成する
        And フックが、ページのレイアウトの規約を取得する
        Then 2 つの項目とその間のコメントが、YAML の記述と同じ文字列でエージェントに通知される
        And 別の規約の節も通知される
        And 別の規約の節の直前のコメントは通知されない

    @component-integration @scenario-file_brief-003
    Scenario: レイアウトの仕様の YAML に節を追加すると、次のページの編集から、追加した節も通知する
        Given レイアウトの仕様の YAML に、規約の節が 1 つだけ記述されている
        And フックが、そのレイアウトのページの編集で、規約の節を 1 回取得している
        And その後に、MCP サーバを再起動せずに、同じ YAML に別の規約の節が追加されている
        When エージェントが、同じページをもう一度編集する
        And フックが、ページのレイアウトの規約を取得する
        Then 前からある節と追加された節の両方が、エージェントに通知される

    @component-integration @scenario-file_brief-004
    Scenario: 規約の節が 3500 バイトを超えると、上限に収まる行までを通知し、省略した行数を知らせる
        Given レイアウトの仕様の YAML に、3500 バイトを超える規約の節が記述されている
        When エージェントが、そのレイアウトのページを作成する
        And フックが、ページのレイアウトの規約を取得する
        Then レイアウトの仕様の YAML のパスが、エージェントに通知される
        And 3500 バイトに収まる行までが、YAML の記述と同じ文字列でエージェントに通知される
        And 通知の最後の行に、省略した行数が記載される

    @component-integration @scenario-file_brief-005
    Scenario: 別のレイアウトの仕様の YAML に構文の誤りがあっても、編集したページのレイアウトの規約を通知する
        Given 別のレイアウトの仕様の YAML に、構文の誤りがある
        And 編集するページのレイアウトの仕様の YAML に、規約の節が記述されている
        When エージェントが、そのレイアウトのページを作成する
        And フックが、ページのレイアウトの規約を取得する
        Then 編集したページのレイアウトの規約の節が、エージェントに通知される

  @req-file_brief-002
  Rule: file_brief は、編集したファイルに対応する規約が無いと、空のオブジェクトを返す

    @component-integration @scenario-file_brief-006
    Scenario: slides.md を編集すると、エージェントに何も通知しない
        Given Slidev のプロジェクトがある
        When エージェントが、`slides.md` を編集する
        And フックが、ページのレイアウトの規約を取得する
        Then エージェントに何も通知されない

    @component-integration @scenario-file_brief-007
    Scenario: レイアウトの指定が無いページを編集すると、エージェントに何も通知しない
        Given Slidev のプロジェクトに、レイアウトを指定していないページがある
        When エージェントが、そのページを編集する
        And フックが、ページのレイアウトの規約を取得する
        Then エージェントに何も通知されない

    @component-integration @scenario-file_brief-008
    Scenario: 仕様の YAML が無いレイアウトのページを編集すると、エージェントに何も通知しない
        Given Slidev のプロジェクトに、仕様の YAML が無いレイアウトのページがある
        When エージェントが、そのページを編集する
        And フックが、ページのレイアウトの規約を取得する
        Then エージェントに何も通知されない

  @req-file_brief-003
  Rule: file_brief は、規約を取得できないと、エラーにせず、規約を取得できないことと理由を返す

    @component-integration @scenario-file_brief-009
    Scenario: テーマがインストールされていないと、規約を取得できないことを通知し、Slidev のプロジェクトの同期を案内する
        Given Slidev のプロジェクトに、テーマがインストールされていない
        When エージェントが、ページを編集する
        And フックが、ページのレイアウトの規約を取得する
        Then エラーは返らない
        And 規約を取得できないことが、エージェントに通知される
        And テーマがインストールされていないことが、理由として通知される
        And Slidev のプロジェクトの同期が、エージェントに案内される

    @component-integration @scenario-file_brief-010
    Scenario: レイアウトの仕様の YAML に構文の誤りがあると、YAML のパスと誤りの内容を通知する
        Given レイアウトの仕様の YAML に、構文の誤りがある
        When エージェントが、そのレイアウトのページを作成する
        And フックが、ページのレイアウトの規約を取得する
        Then エラーは返らない
        And 規約を取得できないことが、エージェントに通知される
        And 誤りのある YAML のパスが、エージェントに通知される
        And YAML の誤りの内容が、エージェントに通知される

    @component-integration @scenario-file_brief-011
    Scenario: ページのフロントマターに構文の誤りがあると、行番号と誤りの内容を通知する
        Given Slidev のプロジェクトに、ページがある
        When エージェントが、ページの見出しに、コロンと空白を引用符なしで記述する
        And フックが、ページのレイアウトの規約を取得する
        Then エラーは返らない
        And 規約を取得できないことが、エージェントに通知される
        And 誤りのあるページのパスが、エージェントに通知される
        And 誤りの行番号と内容が、エージェントに通知される
