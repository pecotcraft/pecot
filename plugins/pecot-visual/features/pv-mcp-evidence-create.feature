Feature: evidence_create

  スクリーンショットとログを、作業エビデンスの Excel ファイルにまとめるツールです。v-evidence が、エビデンスを作成するときに使用します。

  @PV-MCP-EVIDENCE_CREATE-001
  Rule: evidence_create は、仕様 JSON に記述された順でスクリーンショットを並べ、タイトル・ヘッダー・見出し・注記を記載した作業エビデンスの xlsx を書き出す

    @system @PV-MCP-EVIDENCE_CREATE-001-001
    Scenario: ファイル名の順と異なる順で 3 枚の画像を指定すると、指定した順に No.1 から並べた xlsx を作成する
      Given エビデンスの画像に、`03-logout.png`・`01-login.png`・`02-submit.png` の 3 枚が、この順に指定されている
      And 2 件目の画像だけに、見出しが指定されている
      And エビデンスのヘッダーに、作成者と環境が追加されている
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 3 件の項目がある xlsx が作成される
      And 作成した xlsx のパスが返る
      And シートに、タイトル・作成日・作成者・環境が、この順に記載される
      And 3 件の見出しに、No.1 からの番号が、指定した順に記載される
      And 見出しを省略した画像の見出しに、拡張子を除いたファイル名が記載される
      And 3 枚の画像が、元のファイルと同じ内容で、指定した順に貼り付けられる

    @system-integration @PV-MCP-EVIDENCE_CREATE-001-002
    Scenario: 作成した xlsx を開くと、タイトル・ヘッダー・見出しが、指定した順に表示される
      Given エビデンスに、追加のヘッダー 2 件と、見出しのある 3 枚の画像が指定されている
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then xlsx を開くと、タイトル・ヘッダーの項目名・3 件の見出しが、指定した順に表示される
      And ヘッダーの値が、指定した順に表示される

  @PV-MCP-EVIDENCE_CREATE-002
  Rule: 画像の寸法と見出しの長さによらず、xlsx のタイトルと見出しの帯、ヘッダーの表、画像の枠は、A4 の用紙の幅に収まる

    @system-integration @PV-MCP-EVIDENCE_CREATE-002-001
    Scenario: 寸法の異なる 4 枚の画像と長い見出しがあっても、帯・ヘッダーの表・画像の枠が用紙の幅に収まる
      Given エビデンスに、追加のヘッダー 2 件と、全画面・横長・小型・縦長の 4 枚の画像が指定されている
      And 1 件目の画像に、長い見出しが指定されている
      And 1 件目の画像に、吹き出しと赤枠の注記が指定されている
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then xlsx を開くと、帯・ヘッダーの表・4 枚の画像とその枠・注記の線が表示される
      And 帯・ヘッダーの表・画像の枠が、用紙の左右の余白の内側に収まる
      And 帯が、途中で途切れない
      And 帯の幅が、全画面の画像の表示の幅以上になる

  @PV-MCP-EVIDENCE_CREATE-003
  Rule: evidence_create は、赤枠と矢印の注記を、仕様 JSON の相対座標が指す画像の位置に描画する

    @system-integration @PV-MCP-EVIDENCE_CREATE-003-001
    Scenario: 画像の端に接する赤枠と矢印も、指定した位置に描画される
      Given 1 枚目の画像に、赤枠・吹き出し・矢印の注記が 1 つずつ指定されている
      And 2 枚目の画像に、右端に接する赤枠、下端に接する赤枠、右端を指す矢印が指定されている
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then xlsx を開くと、3 つの赤枠と 2 つの矢印が、指定した位置に表示される
      And 吹き出しの文言が、画像の右の余白に表示される
      And 吹き出しの枠から出る矢印の先が、注記の指し先にある

  @PV-MCP-EVIDENCE_CREATE-004
  Rule: 吹き出しの注記は、画像の右の余白に、互いに重ならないように配置する

    @component @PV-MCP-EVIDENCE_CREATE-004-001
    Scenario: 注記の枠は画像の右端より右にあり、画像に重ならない
      Given 画像に、吹き出しの注記が 1 つある
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 注記の枠の左端が、画像の右端より右にある
      And 注記の枠の縦の中央が、指し先の高さにそろう

    @component @PV-MCP-EVIDENCE_CREATE-004-002
    Scenario: 長い文言は枠の幅で折り返し、枠の高さが行数に合わせて増える
      Given 画像に、短い文言の注記と、枠の幅に 1 行で収まらない文言の注記がある
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 2 つの注記の枠の幅が同じになる
      And 1 行で収まらない文言の注記の枠が、2 行以上の文言を収める高さになる

    @component @PV-MCP-EVIDENCE_CREATE-004-003
    Scenario: 指し先の高さが近い 3 つの注記は、指し先の上からの順に間隔を空けて縦に並ぶ
      Given 画像に、指し先の高さが近い吹き出しの注記が 3 つある
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 3 つの注記の枠が、互いに重ならない
      And 3 つの注記の枠が、指し先の高さの順に上から並ぶ

    @component @PV-MCP-EVIDENCE_CREATE-004-004
    Scenario: 最後の注記の枠の下端が画像の下端より下にあるときは、次の項目が注記より下から始まる
      Given 1 件目の項目の画像に、画像の下端の近くを指す吹き出しの注記が並んでいる
      And 2 件目の項目に、注記の無い画像が指定されている
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 最後の注記の枠の下端が、画像の下端より下にある
      And 2 件目の項目の見出しの行が、最後の注記の枠の下端より下にある

  @PV-MCP-EVIDENCE_CREATE-005
  Rule: 矢印は、anchor を含む highlight があればその右端の中央を指し、無ければ anchor を指す

    @component @PV-MCP-EVIDENCE_CREATE-005-001
    Scenario: 矢印は注記の枠の左辺から出て、矢尻が指し先にある
      Given 画像に、吹き出しの注記が 1 つある
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 矢印が、注記の枠の左辺の中央から出る
      And 矢尻が、注記の指し先にある

    @component @PV-MCP-EVIDENCE_CREATE-005-002
    Scenario: 指し先が赤枠の内側にあると、矢印は赤枠の右端の中央を指す
      Given 画像に、赤枠がある
      And 同じ画像に、赤枠の内側を指す吹き出しの注記がある
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 矢尻が、赤枠の右端の縦の中央にある

    @component @PV-MCP-EVIDENCE_CREATE-005-003
    Scenario: 指し先が入れ子の赤枠の内側にあると、矢印は内側の赤枠の右端の中央を指す
      Given 画像に、大きい赤枠がある
      And 大きい赤枠の内側に、小さい赤枠がある
      And 同じ画像に、小さい赤枠の内側を指す吹き出しの注記がある
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 矢尻が、小さい赤枠の右端の縦の中央にある

    @component @PV-MCP-EVIDENCE_CREATE-005-004
    Scenario: 指し先が赤枠の外側にあると、矢印は指し先を指す
      Given 画像に、赤枠がある
      And 同じ画像に、赤枠の外側を指す吹き出しの注記がある
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 矢尻が、注記の指し先にある

  @PV-MCP-EVIDENCE_CREATE-006
  Rule: 項目の SQL やコマンドは、別シート「実行コマンド」に記載して項目の見出しと相互にリンクし、本文のシートの配置は変えない

    @component @PV-MCP-EVIDENCE_CREATE-006-001
    Scenario: 項目ごとに、先頭の行に No. と見出しを記載し、その下に SQL を 1 行 1 セルで記載する
      Given 3 件の項目のうち、2 件目の項目に、3 行の SQL が指定されている
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 「実行コマンド」シートの先頭の行に、2 件目の項目の番号と見出しが記載される
      And その下の 3 行に、SQL が 1 行ずつ 1 つのセルに記載される

    @component @PV-MCP-EVIDENCE_CREATE-006-002
    Scenario: 複数の項目の SQL は、No. の順に、空白行で区切って「実行コマンド」シートに並ぶ
      Given 3 件の項目のうち、1 件目と 3 件目の項目に、SQL が指定されている
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 「実行コマンド」シートに、1 件目の項目の SQL と 3 件目の項目の SQL が、この順に記載される
      And 2 つの項目の SQL が、1 行の空白行で区切られる

    @component @PV-MCP-EVIDENCE_CREATE-006-003
    Scenario: どの項目にも SQL を指定しないと、「実行コマンド」シートを作成しない
      Given どの項目にも、SQL が指定されていない
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then xlsx のシートが、本文のシートの 1 枚だけになる
      And 本文のシートに、リンクは配置されない

    @component @PV-MCP-EVIDENCE_CREATE-006-004
    Scenario: 見出しの下のリンクは SQL の位置へ移動し、「実行コマンド」シートのリンクは項目の見出しの位置に戻る
      Given 2 件の項目のうち、2 件目の項目に、SQL が指定されている
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 2 件目の項目の見出しのすぐ下の行に、「実行コマンド」のリンクが配置される
      And 「実行コマンド」のリンクが、「実行コマンド」シートの 2 件目の項目の行へ移動する
      And 「実行コマンド」シートの先頭の行に、「項目へ戻る」のリンクが配置される
      And 「実行コマンド」シートの「項目へ戻る」のリンクが、2 件目の項目の見出しへ移動する

    @component @PV-MCP-EVIDENCE_CREATE-006-005
    Scenario: SQL を指定した項目も、見出し・画像・注記の配置は SQL を指定しない項目と同じになる
      Given 画像と注記が同じ 2 つのエビデンスがあり、一方の項目だけに SQL が指定されている
      When 利用者が、2 つのエビデンスをそれぞれ xlsx にまとめる
      Then 2 つの xlsx で、見出しの行が一致する
      And 2 つの xlsx で、画像の位置が一致する
      And 2 つの xlsx で、注記の図形が一致する

  @PV-MCP-EVIDENCE_CREATE-007
  Rule: 貼り付けられない画像があっても、貼り付けられる画像が 1 枚以上あれば、evidence_create は残りの画像で xlsx を書き出し、除外した画像のパスと理由を応答の skipped で返す

    @component-integration @PV-MCP-EVIDENCE_CREATE-007-001
    Scenario: 存在しない画像があると、残りの画像で xlsx を書き出し、存在しない画像のパスと理由を返す
      Given エビデンスの画像に、ログイン画面の画像と、存在しない画像が指定されている
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then ログイン画面の画像だけを貼り付けた xlsx が作成される
      And 存在しない画像のパスが、除外した画像として返る
      And 除外した理由として、ファイルの不在が返る

  @PV-MCP-EVIDENCE_CREATE-008
  Rule: evidence_create は、もし xlsx を作成する前の textlint の検査でタイトル・見出し・吹き出しに違反があるなら、xlsx を作成せずに、違反をすべて返す

    @component-integration @PV-MCP-EVIDENCE_CREATE-008-001
    Scenario: タイトル・見出し・吹き出しの文言が違反していると、3 件の違反をすべて返す
      Given エビデンスのタイトル・画像の見出し・吹き出しの文言に、textlint の規則に違反する語が 1 つずつある
      And 同じ画像の 1 番目の注記は赤枠で、吹き出しは 2 番目の注記になっている
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 文章が textlint の規則に違反していることを伝えるエラーになる
      And タイトル・画像の見出し・2 番目の注記の文言の、3 件の違反が返る
      And xlsx は作成されない

  @PV-MCP-EVIDENCE_CREATE-009
  Rule: 仕様 JSON を読み込めないか、記述に誤りがあると、evidence_create は原因を示すエラーを返す

    @component-integration @PV-MCP-EVIDENCE_CREATE-009-001
    Scenario: 仕様 JSON のファイルが無いと、ファイルが無いことをエラーで返す
      Given エビデンスの仕様 JSON のファイルが存在しない
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 仕様 JSON のファイルが無いことを伝えるエラーになる

    @component-integration @PV-MCP-EVIDENCE_CREATE-009-002
    Scenario: 仕様 JSON の内容が途中までしかないと、構文の誤りをエラーで返す
      Given エビデンスの仕様 JSON の内容が、途中までしかない
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 仕様 JSON の構文に誤りがあることを伝えるエラーになる

    @component @PV-MCP-EVIDENCE_CREATE-009-003
    Scenario: 吹き出しの注記に、赤枠の範囲の項目を記述すると、使用できない項目をエラーで返す
      Given 仕様 JSON の吹き出しの注記に、赤枠だけで使用できる項目が記述されている
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 仕様 JSON の記述の誤りとして、吹き出しの注記で使用できない項目の位置と名前が返る

  @PV-MCP-EVIDENCE_CREATE-010
  Rule: evidence_create は、項目に指定されたログのファイルの全行を、元のファイルと同じ文字列で xlsx の別シートに記載する

    @component-integration @PV-MCP-EVIDENCE_CREATE-010-001
    Scenario: CSV のログを指定すると、CSV の列ごとにセルを使用した表を記載する
      Given 項目に、CSV のログが指定されている
      And そのログに、数値か数式に見える値と、カンマと改行を含む値がある
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 「ログ1」シートに、CSV の見出しの行と全行の値が、列ごとに 1 つのセルに記載される
      And どの値も、数値や数式に変換されず、元のファイルと同じ文字列になる
      And 表の見出しの行に、Excel のフィルターが設定される
      And 記載したログの件数として、1 件が返る

    @component-integration @PV-MCP-EVIDENCE_CREATE-010-002
    Scenario: 文章のログを指定すると、行番号と行の内容を、左右の列に記載する
      Given 項目に、文章のログが指定されている
      And そのログに、空行と、行頭に空白のある行と、文字の色の指定を含む行がある
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 「ログ1」シートの左の列に、1 から始まる行番号が記載される
      And その右の列に、ログの全行が、1 行ずつ 1 つのセルに、元の行と同じ文字列で記載される

    @component-integration @PV-MCP-EVIDENCE_CREATE-010-003
    Scenario: 表として読み取れない CSV は、文章のログと同じ形で全行を記載する
      Given 項目に、引用符が閉じていない CSV のログが指定されている
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 「ログ1」シートに、ログの全行が、行番号と一緒に記載される

    @component-integration @PV-MCP-EVIDENCE_CREATE-010-004
    Scenario: Shift_JIS のログの日本語を、元のファイルと同じ文字で記載する
      Given 項目に、日本語を含む Shift_JIS の CSV のログが指定されている
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 「ログ1」シートに、日本語の値が元のファイルと同じ文字で記載される

    @component-integration @PV-MCP-EVIDENCE_CREATE-010-005
    Scenario: 1 シートの行数の上限を超えるログは、続きのシートにも記載する
      Given 項目に、Excel の 1 シートの行数の上限を超えるログが指定されている
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 「ログ1」シートに収まらない行が、「ログ1 (2)」シートに記載される
      And 「ログ1 (2)」シートの先頭にも、ログのファイルの情報が記載される
      And 「ログ1 (2)」シートにも、表の見出しの行が記載される
      And 2 枚のシートのログの行を順に連結すると、元のファイルの全行と一致する

    @component-integration @PV-MCP-EVIDENCE_CREATE-010-006
    Scenario: 1 セルの文字数の上限を超える値は、同じ行の右端の列に続きを記載する
      Given 項目に、CSV のログが指定されている
      And そのログに、Excel の 1 セルの文字数の上限を超える値がある
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 表の右端に、続きを記載する列が追加される
      And 上限を超えた文字が、同じ行の続きの列に記載される
      And 元のセルと続きのセルの文字列を順に連結すると、元の値と一致する

  @PV-MCP-EVIDENCE_CREATE-011
  Rule: ログのシートの先頭に、元のファイルを特定するためのファイル名・取得日時・行数・SHA-256 を記載する

    @component-integration @PV-MCP-EVIDENCE_CREATE-011-001
    Scenario: 取得日時を指定すると、ファイル名・取得日時・行数・SHA-256 を記載する
      Given 項目に、CSV のログと、ログの取得日時が指定されている
      And そのログは、値の中の改行も数えると 4 行ある
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 「ログ1」シートの先頭に、ログのファイル名と、指定した取得日時が記載される
      And 「ログ1」シートの先頭に、ログの行数の 4 が記載される
      And 「ログ1」シートの先頭に、ログのファイルから計算した値と同じ SHA-256 が記載される

    @component-integration @PV-MCP-EVIDENCE_CREATE-011-002
    Scenario: 取得日時を指定しないと、代わりにファイルの更新日時を記載する
      Given 項目に、取得日時を省略して、ログが指定されている
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 「ログ1」シートの先頭に、ログのファイルの更新日時が、時差と一緒に記載される
      And 「ログ1」シートの先頭に、取得日時は記載されない

  @PV-MCP-EVIDENCE_CREATE-012
  Rule: 項目の見出しとログのシートを、相互にリンクする

    @component-integration @PV-MCP-EVIDENCE_CREATE-012-001
    Scenario: 見出しの下のリンクはログのシートへ移動し、ログのシートのリンクは項目の見出しに戻る
      Given 2 件の項目のうち、2 件目の項目に、SQL とログが指定されている
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 2 件目の項目の見出しのすぐ下の行に、「実行コマンド」のリンクと、ログのファイル名のリンクが、左からこの順に配置される
      And ログのファイル名のリンクが、「ログ1」シートへ移動する
      And 「ログ1」シートの先頭の行に、2 件目の項目の番号と見出しが記載される
      And 「ログ1」シートの先頭の行に、「項目へ戻る」のリンクが配置される
      And 「ログ1」シートの「項目へ戻る」のリンクが、2 件目の項目の見出しへ移動する

    @component-integration @PV-MCP-EVIDENCE_CREATE-012-002
    Scenario: SQL の無い項目に 2 つのログを指定すると、リンクが 2 行に並び、画像はその下に配置される
      Given 項目に、SQL は無く、2 つのログが指定されている
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 見出しの下の 2 行に、「ログ1」シートと「ログ2」シートへ移動するリンクが、1 つずつ配置される
      And 画像が、2 つのリンクの行より下に配置される

  @PV-MCP-EVIDENCE_CREATE-013
  Rule: 読み込めないログがあっても、貼り付けられる画像が 1 枚以上あれば、evidence_create は xlsx を作成し、除外したログのパスと理由を応答の skipped で返す

    @component-integration @PV-MCP-EVIDENCE_CREATE-013-001
    Scenario: 存在しないログと、文字コードを判定できないログは、除外したログのパスと理由を返す
      Given 1 件目の項目に、画像が指定されている
      And 同じ項目に、存在しないログと、文字コードを判定できないログが指定されている
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 1 件目の項目の画像を貼り付けた xlsx が作成される
      And xlsx のシートが、本文のシートの 1 枚だけになる
      And 本文のシートに、リンクは配置されない
      And 存在しないログのパスが、ファイルが無いという理由と一緒に返る
      And 文字コードを判定できないログのパスが、対応していない形式という理由と一緒に返る

    @component-integration @PV-MCP-EVIDENCE_CREATE-013-002
    Scenario: 画像を除外した項目のログも、画像と一緒に除外してパスと理由を返す
      Given 1 件目の項目に、画像が指定されている
      And 2 件目の項目に、存在しない画像と、読み込めるログが指定されている
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 1 件目の項目だけの xlsx が作成される
      And 2 件目の項目の画像のパスが、ファイルが無いという理由と一緒に返る
      And 2 件目の項目のログのパスが、画像を除外したという理由と一緒に返る

  @PV-MCP-EVIDENCE_CREATE-014
  Rule: evidence_create は、もし出力先のディレクトリが存在しないなら、ディレクトリを作成して xlsx を書き出す

    @component-integration @PV-MCP-EVIDENCE_CREATE-014-001
    Scenario: 出力先に、存在しない 2 階層のディレクトリを指定すると、ディレクトリと xlsx を作成する
      Given エビデンスの画像に、画像が 1 枚指定されている
      And 出力先のディレクトリが存在しない
      When 利用者が、存在しない 2 階層のディレクトリを出力先に指定して、画像を作業のエビデンスの xlsx にまとめる
      Then 指定した出力先に、xlsx が作成される
      And 作成した xlsx のパスが返る

  @PV-MCP-EVIDENCE_CREATE-015
  Rule: evidence_create は、もし貼り付けられる画像が 0 枚なら、出力先のファイルを作成・変更せずにエラーを返す

    @component-integration @PV-MCP-EVIDENCE_CREATE-015-001
    Scenario: 存在しない画像と WebP の画像だけを指定すると、xlsx を作成せずにエラーを返す
      Given エビデンスの画像に、存在しない画像と WebP の画像が 1 枚ずつ指定されている
      And 出力先に、xlsx が存在しない
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 貼り付けられる画像が無いことを伝えるエラーになる
      And xlsx は作成されない

    @component-integration @PV-MCP-EVIDENCE_CREATE-015-002
    Scenario: 貼り付けられる画像が無く、出力先に前回の xlsx があると、前回の xlsx を変更せずにエラーを返す
      Given エビデンスの画像に、存在しない画像と WebP の画像が 1 枚ずつ指定されている
      And 出力先に、前回作成した xlsx がある
      When 利用者が、画像を作業のエビデンスの xlsx にまとめる
      Then 貼り付けられる画像が無いことを伝えるエラーになる
      And 前回作成した xlsx の内容は変わらない

  @PV-MCP-EVIDENCE_CREATE-016
  Rule: evidence_create は、`.pecotv/.gitignore` が無い間、`.pecotv` の下にファイルを作成すると、`.pecotv` の下のファイルを git の管理の対象から外す

    @component-integration @PV-MCP-EVIDENCE_CREATE-016-001
    Scenario: スクリーンショットを `.pecotv` の下の xlsx にまとめると、仕様 JSON と xlsx が `git status` に表示されない
        Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
        And Git リポジトリに、`.pecotv/.gitignore` が無い
        And Git リポジトリの `.pecotv/work/evidence` に、エビデンスの仕様 JSON がある
        When エージェントが、スクリーンショットを、同じディレクトリの xlsx にまとめる
        Then 仕様 JSON と xlsx が、`git status` に表示されない
