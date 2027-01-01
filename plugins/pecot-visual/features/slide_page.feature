Feature: slide_page

  選択したレイアウトから、Slidev のページのファイルを作成するツールです。v-slidev が、スライドにページを追加するときに使用します。

  @req-slide_page-001
  Rule: slide_page は、指定したレイアウトの見本から、pages/ の直下にページを作成し、レイアウトの仕様を返す。slides.md は変更しない

    @system @scenario-slide_page-001
    Scenario: レイアウトとファイル名を指定すると、見本のページを作成し、レイアウトの仕様を返す
      Given テーマに、見本のあるレイアウトがある
      When エージェントが、レイアウトを指定してページを作成する
      Then 指定した名前のページが、pages/ の直下に、レイアウトの見本と同じ内容で作成される
      And 作成されたページのパスが返る
      And レイアウトの仕様の全文が返る
      And slides.md の内容は変更されない

    @component-integration @scenario-slide_page-002
    Scenario: Slidev のプロジェクトに pages/ が無いと、pages/ を作成してページを作成する
      Given テーマに、見本のあるレイアウトがある
      And Slidev のプロジェクトに、pages/ が無い
      When エージェントが、レイアウトを指定してページを作成する
      Then 指定した名前のページが、pages/ の直下に、レイアウトの見本と同じ内容で作成される

    @component-integration @scenario-slide_page-003
    Scenario: 見本を YAML の複数行の文字列で記述したレイアウトでも、見本のページを作成する
      Given レイアウトの見本が、末尾の改行を含めない形式の、YAML の複数行の文字列で記述されている
      When エージェントが、レイアウトを指定してページを作成する
      Then 指定した名前のページが、pages/ の直下に、レイアウトの見本と同じ内容で作成される

  @req-slide_page-002
  Rule: slide_page は、レイアウトの仕様が参照する共通の仕様を、すべて返す。その共通の仕様が存在しないと、ページを作成せずにエラーを返す

    @component-integration @scenario-slide_page-004
    Scenario: 共通の仕様の名前を 1 行の配列で記述したレイアウトでも、共通の仕様を返す
      Given レイアウトの仕様に、共通の仕様の名前が 1 行の配列で記述されている
      When エージェントが、レイアウトを指定してページを作成する
      Then 共通の仕様の全文が返る

    @component-integration @scenario-slide_page-005
    Scenario: 参照する共通の仕様がテーマに存在しないと、ページを作成せずに、共通の仕様の追加を案内する
      Given レイアウトの仕様が、共通の仕様を参照している
      And テーマに、共通の仕様が無い
      When エージェントが、レイアウトを指定してページを作成する
      Then 共通の仕様が無いことを伝えるエラーになる
      And テーマへの共通の仕様の追加が案内される
      And ページは作成されない

  @req-slide_page-003
  Rule: slide_page は、同じ名前のページが存在するとエラーを返し、force に true を指定したときだけ、ページを上書きする

    @component-integration @scenario-slide_page-006
    Scenario: 同じ名前のページが存在すると、ページを変更せずに、ページが既に存在することを伝えるエラーを返す
      Given テーマに、見本のあるレイアウトがある
      And Slidev のプロジェクトに、利用者が編集した同じ名前のページがある
      When エージェントが、レイアウトを指定してページを作成する
      Then ページが既に存在することを伝えるエラーになる
      And ページの上書きか、別のファイル名の指定が案内される
      And Slidev のプロジェクトのファイルは変更されない

    @component-integration @scenario-slide_page-007
    Scenario: ページの上書きを指定すると、同じ名前のページを見本の内容で上書きする
      Given テーマに、見本のあるレイアウトがある
      And Slidev のプロジェクトに、利用者が編集した同じ名前のページがある
      When エージェントが、ページの上書きを指定してページを作成する
      Then 指定した名前のページが、レイアウトの見本と同じ内容になる

  @req-slide_page-004
  Rule: slide_page は、dir・layout・file の指定に問題があると、ページを作成せずに、問題ごとの対処の方法をエラーで返す

    @component-integration @scenario-slide_page-008
    Scenario: テーマに存在しないレイアウトを指定すると、選択できるレイアウトの一覧を返す
      Given 指定するレイアウトが、テーマに無い
      When エージェントが、テーマに無いレイアウトを指定してページを作成する
      Then レイアウトが存在しないことを伝えるエラーになる
      And テーマのすべての提示カテゴリが返る
      And 選択できるすべてのレイアウトが返る
      And ページは作成されない

    @component-integration @scenario-slide_page-009
    Scenario: 数字で始まるファイル名を指定すると、英字で始まるファイル名の指定を案内する
      Given テーマに、見本のあるレイアウトがある
      When エージェントが、ファイル名「01-sales」を指定してページを作成する
      Then ファイル名が数字で始まることを伝えるエラーになる
      And 数字で始まらない英語のファイル名の指定が案内される
      And ページは作成されない

    @component-integration @scenario-slide_page-010
    Scenario: パスの区切りを含むファイル名を指定すると、pages/ の外にファイルを作成せずにエラーを返す
      Given テーマに、見本のあるレイアウトがある
      When エージェントが、ファイル名「../sales」を指定してページを作成する
      Then ファイル名にパスの区切りがあることを伝えるエラーになる
      And pages/ の直下だけにページを作成できることが案内される
      And ページは作成されない

    @component-integration @scenario-slide_page-011
    Scenario: 存在しないディレクトリを指定すると、Slidev のプロジェクトの指定を案内する
      Given 指定するディレクトリが存在しない
      When エージェントが、存在しないディレクトリを指定して、ページを作成する
      Then ディレクトリが存在しないことを伝えるエラーになる
      And 作成済みの Slidev のプロジェクトの指定が案内される
      And 指定したディレクトリは作成されない

    @component-integration @scenario-slide_page-012
    Scenario: slides.md が存在しないディレクトリを指定すると、Slidev のプロジェクトの指定を案内する
      Given 指定するディレクトリに、slides.md が無い
      When エージェントが、slides.md の無いディレクトリを指定して、ページを作成する
      Then slides.md が無いことを伝えるエラーになる
      And 作成済みの Slidev のプロジェクトの指定が案内される
      And ページは作成されない
