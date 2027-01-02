Feature: slide_convert

  Slidev のスライドを、PowerPoint のファイル（PPTX）に変換するツールです。v-slidev が、スライドを PPTX で出力するときに使用します。

  @PV-MCP-SLIDE_CONVERT-002
  Rule: slide_convert は、スライドデッキを、文字の編集とリンクの表示ができ、使用したフォントを埋め込んだ PPTX に変換する

    @system-integration @PV-MCP-SLIDE_CONVERT-002-001
    Scenario: クリックすると項目を表示するスライドを、クリックの回数に応じて複数のスライドに変換する
      Given Slidev のプロジェクトに、3 枚のスライドがある
      And 2 枚目のスライドが、クリックを 1 回すると項目を表示する
      When エージェントが、スライドを PPTX に変換する
      Then PPTX が作成される
      And 作成された PPTX のパスが返る
      And PPTX のスライドが 4 枚になる
      And 1 枚目、2 枚目のクリック前、2 枚目のクリック後、3 枚目のスライドが、この順に並ぶ
      And 各スライドの見出しが、画像ではなく文字として PPTX に含まれる

    @system-integration @PV-MCP-SLIDE_CONVERT-002-002
    Scenario: リンクをスライドに設定すると、PPTX の同じ文字からリンク先を開ける
      Given スライドの文字「Spec」に、https://example.com へのリンクがある
      When エージェントが、スライドを PPTX に変換する
      Then PPTX の文字「Spec」に、https://example.com へのリンクが設定される

    @system-integration @PV-MCP-SLIDE_CONVERT-002-003
    Scenario: routerMode に hash を指定したスライドデッキも、すべてのスライドを変換する
      Given Slidev のプロジェクトに、3 枚のスライドがある
      And slides.md に、routerMode: hash が指定されている
      When エージェントが、スライドを PPTX に変換する
      Then PPTX のスライドが 3 枚になる
      And PPTX の見出しが、slides.md と同じ順に並ぶ

    @system-integration @PV-MCP-SLIDE_CONVERT-002-004
    Scenario: スライドによって使用するフォントが異なっていても、すべてのフォントを PPTX に埋め込む
      Given 1 枚目のスライドが、本文のフォントだけを使用している
      And 2 枚目のスライドが、見出しのフォントも使用している
      When エージェントが、スライドを PPTX に変換する
      Then PPTX に、本文と見出しの両方のフォントが埋め込まれる

    @system @PV-MCP-SLIDE_CONVERT-002-005
    Scenario: 2 枚のスライドデッキを変換すると、slides.md と同じ順の 2 枚の PPTX を作成する
      Given Slidev のプロジェクトに、見出しが「売上の概要」のスライドと「今後の予定」のスライドが、この順にある
      When エージェントが、スライドを PPTX に変換する
      Then PPTX のスライドが 2 枚になる
      And PPTX の見出しが、「売上の概要」、「今後の予定」の順に並ぶ

  @PV-MCP-SLIDE_CONVERT-001
  Rule: slide_convert は、data-pptx-animation で指定したアニメーションを PPTX に設定する

    @system-integration @PV-MCP-SLIDE_CONVERT-001-001
    Scenario: data-pptx-animation を指定した要素があると、指定したアニメーションを PPTX に設定する
      Given スライドの 3 つの要素に、data-pptx-animation の fade-in・zoom-in・fly-in が 1 つずつ指定されている
      When エージェントが、スライドを PPTX に変換する
      Then PPTX の 3 つの要素に、指定した種類のアニメーションが設定される

    @system @PV-MCP-SLIDE_CONVERT-001-002
    Scenario: 1 枚目の要素に fly-in を指定すると、PPTX の 1 枚目にアニメーションを設定する
      Given 1 枚目のスライドの要素に、data-pptx-animation の fly-in が指定されている
      When エージェントが、スライドを PPTX に変換する
      Then PPTX の 1 枚目に、fly-in のアニメーションが設定される

  @PV-MCP-SLIDE_CONVERT-012
  Rule: slide_convert は、data-pptx-animation を指定していないスライドを、CSS アニメーションを無効にして変換する

    @system-integration @PV-MCP-SLIDE_CONVERT-012-001
    Scenario: 章の見出しのスライドに CSS アニメーションがあっても、CSS アニメーションの無いスライドと同じ見た目に変換する
      Given Slidev のプロジェクトの章の見出しのスライドに、CSS アニメーションがある
      And CSS アニメーションだけが無い、同じ内容の Slidev のプロジェクトがある
      When エージェントが、2 つのプロジェクトのスライドを PPTX に変換する
      Then 章の見出しのスライドの見た目が、2 つの PPTX で一致する

    @system @PV-MCP-SLIDE_CONVERT-012-002
    Scenario: 2 枚目に CSS アニメーションだけがあると、PPTX の 2 枚目にアニメーションを設定しない
      Given 2 枚目のスライドに、CSS アニメーションのある要素がある
      And 2 枚目のスライドに、data-pptx-animation の指定が無い
      When エージェントが、スライドを PPTX に変換する
      Then PPTX の 2 枚目に、アニメーションが設定されない

  @PV-MCP-SLIDE_CONVERT-003
  Rule: slide_convert は、スライドの切り替え効果に、指定した種類・時間・単位を設定し、指定を省略するとフェードを 500 ミリ秒で設定する

    @component-integration @PV-MCP-SLIDE_CONVERT-003-001
    Scenario: 切り替え効果の指定を省略すると、すべてのスライドにフェードを設定する
      Given Slidev のプロジェクトに、3 枚のスライドがある
      When エージェントが、切り替え効果を指定せずに、スライドを PPTX に変換する
      Then PPTX のすべてのスライドに、500 ミリ秒のフェードが設定される

    @component-integration @PV-MCP-SLIDE_CONVERT-003-002
    Scenario: 変形の効果を文字の単位で指定すると、指定した時間の変形を設定する
      Given Slidev のプロジェクトに、3 枚のスライドがある
      When エージェントが、文字の単位で 800 ミリ秒の変形を指定して、スライドを PPTX に変換する
      Then PPTX のすべてのスライドに、文字の単位で 800 ミリ秒の変形が設定される

  @PV-MCP-SLIDE_CONVERT-004
  Rule: slide_convert は、出力先のパスを省略すると、Slidev のプロジェクトの pptx/ に、slides.md のタイトルを名前にした PPTX を作成する

    @component-integration @PV-MCP-SLIDE_CONVERT-004-001
    Scenario: タイトルがファイル名に使用できない文字を含むと、その文字を _ に変換した名前で作成する
      Given slides.md のタイトルが、「四半期/報告」になっている
      When エージェントが、出力先を指定せずに、スライドを PPTX に変換する
      Then Slidev のプロジェクトの pptx/ に、「四半期_報告.pptx」が作成される
      And 作成された PPTX のパスが返る

  @PV-MCP-SLIDE_CONVERT-005
  Rule: slide_convert は、前回から変更していないスライドの変換の結果を再利用する

    @system-integration @PV-MCP-SLIDE_CONVERT-005-001
    Scenario: 1 枚の見出しを変更すると、変更したスライドだけを変換し、ほかのスライドは前回の結果を再利用する
      Given 3 枚のスライドが、PPTX に 1 回変換されている
      And 2 枚目のスライドの見出しが、変換の後に変更されている
      When エージェントが、スライドを PPTX に変換する
      Then 2 枚のスライドの変換の結果が再利用される
      And 1 枚のスライドが変換し直される
      And PPTX の内容が、前回の変換の結果を再利用せずに変換した PPTX と一致する

    @system @PV-MCP-SLIDE_CONVERT-005-002
    Scenario: 3 枚のうち 1 枚のスライドを変更すると、2 枚のスライドの変換の結果を再利用する
      Given 3 枚のスライドが、PPTX に 1 回変換されている
      And 3 枚目のスライドの本文が、変換の後に変更されている
      When エージェントが、スライドを PPTX に変換する
      Then 2 枚のスライドの変換の結果が再利用される
      And 1 枚のスライドが変換し直される
      And PPTX の 3 枚目が、変更後の本文になる

  @PV-MCP-SLIDE_CONVERT-011
  Rule: slide_convert は、前回の変換の後にスライドの本文・画像・テーマ・index.html が変更されると、変更を PPTX に反映する

    @system-integration @PV-MCP-SLIDE_CONVERT-011-001
    Scenario: public/ の画像ファイルを置き換えると、新しい画像を PPTX に含める
      Given スライドが、public/ の赤い画像を表示している
      And スライドが、PPTX に 1 回変換されている
      And スライドの画像が、変換の後、青い画像に置き換えられている
      When エージェントが、スライドを PPTX に変換する
      Then PPTX の画像が、青い画像になる

    @system-integration @PV-MCP-SLIDE_CONVERT-011-002
    Scenario: ローカルのテーマのレイアウトを編集すると、編集した見た目で変換する
      Given スライドが、ローカルのテーマのレイアウトを使用している
      And スライドが、PPTX に 1 回変換されている
      And テーマのレイアウトの見出しの色が、変換の後に変更されている
      When エージェントが、スライドを PPTX に変換する
      Then PPTX の見出しの文字の色が、変更後の色になる

    @system-integration @PV-MCP-SLIDE_CONVERT-011-003
    Scenario: index.html の文字の色を赤から青に変更すると、PPTX の文字の色が青になる
      Given index.html で、見出しの文字の色が赤に指定されている
      And スライドが、PPTX に 1 回変換されている
      And index.html の見出しの文字の色が、変換の後、青に変更されている
      When エージェントが、スライドを PPTX に変換する
      Then PPTX の見出しの文字の色が、青になる

    @system @PV-MCP-SLIDE_CONVERT-011-004
    Scenario: 2 枚目のスライドの画像を置き換えると、PPTX の 2 枚目の画像も変更する
      Given 3 枚のスライドのうち、2 枚目だけが public/ の画像を表示している
      And スライドが、PPTX に 1 回変換されている
      And スライドの画像が、変換の後、別の画像に置き換えられている
      When エージェントが、スライドを PPTX に変換する
      Then PPTX の 2 枚目の画像が、置き換え後の画像になる

  @PV-MCP-SLIDE_CONVERT-006
  Rule: slide_convert は、cache に false を指定されると、前回の変換の結果を再利用せずに、すべてのスライドを変換する

    @system-integration @PV-MCP-SLIDE_CONVERT-006-001
    Scenario: スライドを追加してから、前回の変換の結果を再利用せずに変換すると、総数を表示するほかのスライドも変換し直す
      Given Slidev のプロジェクトに、3 枚のスライドがある
      And 1 枚目のスライドが、スライドの総数を表示している
      And スライドが、PPTX に 1 回変換されている
      And 4 枚目のスライドが、変換の後に追加されている
      When エージェントが、前回の変換の結果を再利用せずに、スライドを PPTX に変換する
      Then PPTX の 1 枚目に表示される総数が 4 になる
      And 4 枚のスライドが変換し直される
      And 前回の変換の結果は再利用されない

    @system @PV-MCP-SLIDE_CONVERT-006-002
    Scenario: 変更していない 3 枚のスライドを、前回の変換の結果を再利用せずに変換すると、3 枚とも変換し直す
      Given 3 枚のスライドが、PPTX に 1 回変換されている
      When エージェントが、前回の変換の結果を再利用せずに、スライドを PPTX に変換する
      Then 3 枚のスライドが変換し直される
      And 前回の変換の結果は再利用されない

  @PV-MCP-SLIDE_CONVERT-007
  Rule: slide_convert は、PPTX を作成できると、変換に失敗した要素・確認を省略した要素・保存の失敗を、成功の結果に含める

    @system-integration @PV-MCP-SLIDE_CONVERT-007-001
    Scenario: 変換できない要素があると、PPTX を作成し、その要素と理由を返す
      Given Slidev のプロジェクトに、3 枚のスライドがある
      And 2 枚目のスライドに、画像に変換できない要素が 1 つある
      When エージェントが、スライドを PPTX に変換する
      Then PPTX に、すべてのスライドが含まれる
      And 変換できない要素が 1 つ返る
      And 2 枚目のスライドの要素の位置と、変換できない理由が返る

    @system-integration @PV-MCP-SLIDE_CONVERT-007-002
    Scenario: 文の途中に文字と並べたアイコンの装飾があると、PPTX を作成し、装飾の位置と理由を返す
      Given スライドの文の途中に、アイコンの画像を背景に指定した装飾が、文字と同じ行に並んでいる
      When エージェントが、スライドを PPTX に変換する
      Then PPTX が作成される
      And PPTX に表示できない装飾が 1 つ返る
      And 装飾の位置と、PPTX に表示できない理由が返る

    @component-integration @PV-MCP-SLIDE_CONVERT-007-003
    Scenario: 前回の結果を再利用すると、要素の確認を省略したことを警告で返す
      Given 3 枚のスライドが、PPTX に 1 回変換されている
      And 1 回目の変換で、警告は返っていない
      When エージェントが、スライドを PPTX に変換する
      Then 3 枚のスライドの要素を確認していないことが、警告で返る

    @component-integration @PV-MCP-SLIDE_CONVERT-007-004
    Scenario: 変換の結果を保存できないと、PPTX を作成し、保存の失敗を警告で知らせる
      Given 変換の結果を保存するディレクトリを作成できない
      When エージェントが、スライドを PPTX に変換する
      Then PPTX が作成される
      And 変換の結果の保存に失敗したことが、警告で返る

    @system @PV-MCP-SLIDE_CONVERT-007-005
    Scenario: 1 枚目の要素を画像に変換できないと、PPTX を作成し、1 枚目の要素と理由を返す
      Given Slidev のプロジェクトに、2 枚のスライドがある
      And 1 枚目のスライドに、画像に変換できない要素が 1 つある
      When エージェントが、スライドを PPTX に変換する
      Then PPTX が作成される
      And 変換できない要素が 1 つ返る
      And 1 枚目のスライドの要素の位置と、変換できない理由が返る

  @PV-MCP-SLIDE_CONVERT-008
  Rule: slide_convert は、必要なソフトウェア・Slidev のプロジェクト・出力先に問題があると、PPTX を作成せずに、問題ごとの対処の方法をエラーで返す

    @component-integration @PV-MCP-SLIDE_CONVERT-008-001
    Scenario: 実行時依存をインストールできないと、PPTX を作成せずに、対処の方法を返す
      Given スライドの変換に必要な実行時依存が、インストールされていない
      And npm のレジストリに接続できない
      When エージェントが、スライドを PPTX に変換する
      Then 実行時依存をインストールできないことを伝えるエラーになる
      And ネットワークとプロキシの設定の確認が案内される
      And PPTX は作成されない

    @component-integration @PV-MCP-SLIDE_CONVERT-008-002
    Scenario: slides.md が存在しないディレクトリを指定すると、Slidev のプロジェクトの指定を案内する
      Given 指定するディレクトリに、slides.md が無い
      When エージェントが、slides.md の無いディレクトリを指定して、スライドを PPTX に変換する
      Then slides.md が無いことを伝えるエラーになる
      And slides.md のある Slidev のプロジェクトの指定が案内される
      And PPTX は作成されない

    @component-integration @PV-MCP-SLIDE_CONVERT-008-003
    Scenario: テーマを参照していない Slidev のプロジェクトを指定すると、Slidev のプロジェクトの同期を案内する
      Given Slidev のプロジェクトが、テーマを参照していない
      When エージェントが、スライドを PPTX に変換する
      Then テーマを参照していないことを伝えるエラーになる
      And Slidev のプロジェクトの同期が案内される
      And PPTX は作成されない

    @component-integration @PV-MCP-SLIDE_CONVERT-008-004
    Scenario: 出力先のパスに書き込めないと、出力先の変更を案内する
      Given PPTX の出力先に、同じ名前のディレクトリがある
      When エージェントが、スライドを PPTX に変換する
      Then 出力先に書き込めないことを伝えるエラーになる
      And 書き込める出力先の指定が案内される

  @PV-MCP-SLIDE_CONVERT-009
  Rule: slide_convert は、スライドの発表者ノートを PPTX のノートに設定する

    @system-integration @PV-MCP-SLIDE_CONVERT-009-001
    Scenario: 発表者ノートを記載すると、改行を含めて PPTX のノートに設定する
      Given Slidev のプロジェクトに、3 枚のスライドがある
      And 1 枚目のスライドに、「自己紹介をする」と「目的を話す」の 2 行の発表者ノートがある
      And 2 枚目のスライドに、発表者ノートが無い
      And 3 枚目のスライドに、「質問を受ける」の発表者ノートがある
      When エージェントが、スライドを PPTX に変換する
      Then PPTX の 1 枚目のノートが、「自己紹介をする」と「目的を話す」の 2 行になる
      And PPTX の 2 枚目のノートが空になる
      And PPTX の 3 枚目のノートが、「質問を受ける」になる

    @system-integration @PV-MCP-SLIDE_CONVERT-009-002
    Scenario: クリックすると項目を表示するスライドは、変換後のすべてのスライドに発表者ノートを設定する
      Given Slidev のプロジェクトに、クリックを 1 回すると項目を表示するスライドがある
      And 1 枚目のスライドに、「内訳を説明する」の発表者ノートがある
      When エージェントが、スライドを PPTX に変換する
      Then PPTX のクリック前のスライドのノートが、「内訳を説明する」になる
      And PPTX のクリック後のスライドのノートが、「内訳を説明する」になる

    @system-integration @PV-MCP-SLIDE_CONVERT-009-003
    Scenario: 発表者ノートに Slidev と Markdown の記法があると、記載した文字のまま PPTX のノートに設定する
      Given Slidev のプロジェクトに、2 枚のスライドがある
      And 1 枚目のスライドに、「[click] **内訳**を説明する」の発表者ノートがある
      When エージェントが、スライドを PPTX に変換する
      Then PPTX の 1 枚目のノートが、「[click] **内訳**を説明する」になる

    @system @PV-MCP-SLIDE_CONVERT-009-004
    Scenario: 2 枚のうち 1 枚のスライドに発表者ノートを記載すると、PPTX の 1 枚のスライドだけにノートを設定する
      Given Slidev のプロジェクトに、2 枚のスライドがある
      And 2 枚目のスライドだけに、「前年と比較する」の発表者ノートがある
      When エージェントが、スライドを PPTX に変換する
      Then PPTX の 1 枚目のノートが空になる
      And PPTX の 2 枚目のノートが、「前年と比較する」になる

  @PV-MCP-SLIDE_CONVERT-010
  Rule: slide_convert は、Slidev のプロジェクトの index.html と dist を変更しない

    @system-integration @PV-MCP-SLIDE_CONVERT-010-001
    Scenario: index.html と dist に利用者のファイルがあると、どちらも変更せずに PPTX を作成する
      Given Slidev のプロジェクトに、利用者の作成した index.html がある
      And dist に、利用者が作成したファイルだけがある
      When エージェントが、スライドを PPTX に変換する
      Then PPTX が作成される
      And index.html の内容は変更されない
      And dist のファイルが、利用者が作成したファイルだけになる

    @system-integration @PV-MCP-SLIDE_CONVERT-010-002
    Scenario: スライドのビルドに失敗しても、index.html と dist の利用者のファイルを変更しない
      Given Slidev のプロジェクトに、利用者の作成した index.html がある
      And dist に、利用者が作成したファイルだけがある
      And 1 枚目のスライドに、ビルドに失敗する記述がある
      When エージェントが、スライドを PPTX に変換する
      Then スライドのビルドに失敗したことを伝えるエラーになる
      And index.html の内容は変更されない
      And dist のファイルが、利用者が作成したファイルだけになる

    @system @PV-MCP-SLIDE_CONVERT-010-003
    Scenario: dist に以前のビルドの index.html があると、変更せずに PPTX を作成する
      Given dist に、利用者が以前にビルドした index.html がある
      When エージェントが、スライドを PPTX に変換する
      Then PPTX が作成される
      And dist のファイルは変更されない

  @PV-MCP-SLIDE_CONVERT-013
  Rule: slide_convert は、スライドに表示される Slidev のプロジェクトの画像を、PPTX に画像として含める

    @system-integration @PV-MCP-SLIDE_CONVERT-013-001
    Scenario: draw.io の図の SVG を本文に配置すると、PPTX の図に、「受注の登録」の文字を表示する
      Given スライドの本文に、draw.io の図の SVG がある
      And 図に、「受注の登録」の文字がある
      When エージェントが、スライドを PPTX に変換する
      Then PPTX が作成される
      And PPTX のスライドの図に、「受注の登録」の文字が表示される

    @system-integration @PV-MCP-SLIDE_CONVERT-013-002
    Scenario: draw.io の図の SVG を、画像を全面に表示するレイアウトで表示すると、PPTX の図に、「受注の登録」の文字を表示する
      Given 画像を全面に表示するレイアウトのスライドに、draw.io の図の SVG が指定されている
      And 図に、「受注の登録」の文字がある
      When エージェントが、スライドを PPTX に変換する
      Then PPTX が作成される
      And PPTX のスライドの図に、「受注の登録」の文字が表示される

    @system @PV-MCP-SLIDE_CONVERT-013-003
    Scenario: 3 枚のうち 2 枚目だけに draw.io の図の SVG を配置すると、PPTX の 2 枚目だけに、画像を含める
      Given Slidev のプロジェクトに、3 枚のスライドがある
      And 2 枚目のスライドだけに、draw.io の図の SVG がある
      And 図に、「受注の登録」の文字がある
      When エージェントが、スライドを PPTX に変換する
      Then PPTX のスライドが 3 枚になる
      And PPTX の 2 枚目だけに、図の画像が含まれる

    @system-integration @PV-MCP-SLIDE_CONVERT-013-004
    Scenario: 表紙の背景の写真に半透明の黒を重ねると、PPTX の表紙に、半透明の黒を重ねた写真を表示する
      Given 表紙のスライドの背景に、写真が指定されている
      And 表紙のレイアウトが、背景の写真に半透明の黒を重ねる
      When エージェントが、スライドを PPTX に変換する
      Then PPTX が作成される
      And PPTX の表紙に、半透明の黒を重ねた写真が表示される

    @system-integration @PV-MCP-SLIDE_CONVERT-013-005
    Scenario: 本文の写真に、外側ほど濃い半透明の黒を重ねると、PPTX の写真に、外側ほど濃い半透明の黒を表示する
      Given スライドの本文に、写真を背景に指定した領域がある
      And 領域の写真に、外側ほど濃い半透明の黒が重なっている
      When エージェントが、スライドを PPTX に変換する
      Then PPTX の写真に、外側ほど濃い半透明の黒が表示される

    @system @PV-MCP-SLIDE_CONVERT-013-006
    Scenario: 3 枚のうち 2 枚目だけに、半透明の黒を重ねた写真を配置すると、PPTX の 2 枚目だけに、半透明の黒を重ねた写真を含める
      Given Slidev のプロジェクトに、3 枚のスライドがある
      And 2 枚目のスライドだけに、半透明の黒を重ねた写真がある
      When エージェントが、スライドを PPTX に変換する
      Then PPTX のスライドが 3 枚になる
      And PPTX の 2 枚目だけに、半透明の黒を重ねた写真が含まれる

    @system-integration @PV-MCP-SLIDE_CONVERT-013-007
    Scenario: 見出しの装飾に写真を指定すると、PPTX の見出しの装飾に、写真を表示する
      Given スライドの見出しに、写真を背景に指定した装飾がある
      When エージェントが、スライドを PPTX に変換する
      Then PPTX の見出しの装飾に、写真が表示される

    @system-integration @PV-MCP-SLIDE_CONVERT-013-008
    Scenario: 装飾の写真に半透明の黒を重ねると、PPTX の装飾に、半透明の黒を重ねた写真を表示する
      Given スライドの本文に、写真を背景に指定した装飾がある
      And 装飾の写真に、半透明の黒が重なっている
      When エージェントが、スライドを PPTX に変換する
      Then PPTX が作成される
      And PPTX の装飾に、半透明の黒を重ねた写真が表示される

    @system-integration @PV-MCP-SLIDE_CONVERT-013-009
    Scenario: 記号の無い箇条書きの項目の先頭にアイコンの装飾を指定すると、PPTX の項目の文字の左に、アイコンを表示する
      Given スライドの本文に、記号の無い箇条書きがある
      And 箇条書きの項目の先頭に、アイコンの画像を背景に指定した装飾がある
      And 項目の文字が、2 行に折り返している
      When エージェントが、スライドを PPTX に変換する
      Then PPTX の項目の文字の左に、アイコンが表示される
      And 項目の 1 行目と 2 行目の文字の左端が、アイコンの右でそろう

    @system @PV-MCP-SLIDE_CONVERT-013-010
    Scenario: 3 枚のうち 2 枚目だけに写真の装飾を配置すると、PPTX の 2 枚目だけに、写真を含める
      Given Slidev のプロジェクトに、3 枚のスライドがある
      And 2 枚目のスライドだけに、写真を背景に指定した装飾がある
      When エージェントが、スライドを PPTX に変換する
      Then PPTX のスライドが 3 枚になる
      And PPTX の 2 枚目だけに、写真が含まれる
