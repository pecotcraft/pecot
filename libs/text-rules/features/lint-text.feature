Feature: lintText

  @req-lint-text-001
  Rule: lintText は、スライドの項目を検査するとき、行の先頭の記号を Markdown の記法として扱わない

    @component-integration @scenario-lint-text-001
    Scenario: スライドの項目が `- 概要を説明します` だと、違反を報告しない
      Given スライドの項目が、`- 概要を説明します` になっている
      When スライドの検査が、項目を text-rules で検査する
      Then 違反が 1 件も報告されない

    @component-integration @scenario-lint-text-002
    Scenario: スライドの本文が `- 概要を説明します` だと、箇条書きの文体の違反を報告する
      Given スライドの本文が、`- 概要を説明します` になっている
      When スライドの検査が、本文を text-rules で検査する
      Then 箇条書きの文体の違反だけが報告される

  @req-lint-text-002
  Rule: lintText は、検査する文章に含まれるコード・HTML のタグの属性・HTML のコメントの中の違反を報告しない

  @req-lint-text-003
  Rule: lintText は、文の長さに URL を含めない

  @req-lint-text-004
  Rule: lintText は、箇条書きの項目と段落を、句点がなくても、それぞれ 1 つの文として検査する

  @req-lint-text-005
  Rule: lintText は、文末に句点がないことを違反にしない
