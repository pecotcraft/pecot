Feature: evidence_create

  スクリーンショットとログを、作業エビデンスの Excel ファイルにまとめるツールです。v-evidence が、エビデンスを作成するときに使用します。

  @req-evidence_create-001
  Rule: evidence_create は、仕様 JSON に記述された順でスクリーンショットを並べ、タイトル・ヘッダー・見出し・注記を記載した作業エビデンスの xlsx を書き出す

    @system
    Scenario: ファイル名の順と異なる順で 3 枚の画像を記述すると、記述した順に No.1 から並んだ xlsx を書き出す
      Given 仕様 JSON に、`03-logout.png`・`01-login.png`・`02-submit.png` の 3 枚の画像がこの順に記述されている
      And 2 件目の画像だけに見出し「ログイン画面を表示」が記述され、1 件目と 3 件目の見出しは省略されている
      And 仕様 JSON に、タイトルと作成日、追加のヘッダーの作成者と環境が記述されている
      When 利用者が `input_path` に仕様 JSON、`out_path` に `evidence.xlsx` の絶対パスを指定して `evidence_create` を呼び出す
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then `evidence.xlsx` が作成され、応答の `outPath` がそのパスに、`items` が 3 になる
      And シートに、タイトル、作成日、作成者、環境、`No.1 03-logout`、`No.2 ログイン画面を表示`、`No.3 02-submit` が、この順に記載される
      And 3 枚の画像が、元のファイルと同じ内容で、記述した順に貼り付けられる

    @system-integration
    Scenario: xlsx を LibreOffice で PDF に変換すると、タイトル・ヘッダー・見出しが記述した順に表示される
      Given 仕様 JSON に、追加のヘッダー 2 件と、見出しのある 3 枚の画像が記述されている
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then その xlsx を LibreOffice で PDF に変換すると、タイトル、ヘッダーの項目名、3 件の見出しが、記述した順に表示される
      And 同じ PDF に、ヘッダーの値が、記述した順に表示される

  @req-evidence_create-002
  Rule: 画像の寸法と見出しの長さによらず、xlsx のタイトルと見出しの帯、ヘッダーの表、画像の枠は、A4 の用紙の幅に収まる

    @system-integration
    Scenario: 寸法の異なる 4 枚の画像と長い見出しがあっても、帯・ヘッダーの表・画像の枠が用紙の幅に収まる
      Given 仕様 JSON に、1920×1080・3840×200・200×150・400×3000 の 4 枚の画像と、追加のヘッダー 2 件が記述されている
      And 1 件目の見出しは全角で 60 字以上あり、1 件目の画像には吹き出しと赤枠の注記がある
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then その xlsx を LibreOffice で PDF に変換すると、帯、ヘッダーの表、4 枚の画像とその枠、吹き出しと赤枠の線が表示される
      And 帯、ヘッダーの表、画像の枠が、用紙の左右の余白の内側に収まる
      And 帯は、途中で途切れず、1920×1080 の画像の表示の幅以上になる

  @req-evidence_create-003
  Rule: evidence_create は、赤枠と矢印の注記を、仕様 JSON の相対座標が指す画像の位置に描画する

    @system-integration
    Scenario: 画像の端に接する赤枠と矢印も、相対座標が指す位置に描画される
      Given 仕様 JSON の 1 枚目の画像に、赤枠・吹き出し・矢印の注記が 1 つずつ記述されている
      And 2 枚目の画像に、右端に接する赤枠、下端に接する赤枠、右端を指す矢印が記述されている
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then その xlsx を LibreOffice で PDF に変換すると、赤枠 3 つと矢印 2 つが、それぞれの相対座標が指す位置に表示される
      And 同じ PDF で、吹き出しの枠と文言が画像の右の余白に表示され、枠から出る矢印の先が指し先にある

  @req-evidence_create-004
  Rule: 吹き出しの注記は、画像の右の余白に、互いに重ならないように配置する

    @component
    Scenario: 注記の枠は画像の右端より右にあり、画像に重ならない
      Given 表示幅 960px の画像に、指し先 (0.44, 0.33) の吹き出しの注記が 1 つある
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 注記の枠の左端は画像の右端より右にあり、枠の縦の中心は指し先の高さにそろう

    @component
    Scenario: 長い文言は枠の幅で折り返し、枠の高さが行数に合わせて増える
      Given 枠の幅に 1 行で収まらない文言の注記がある
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 枠の幅は変わらず、枠の高さが 2 行以上の文言を収める高さになる

    @component
    Scenario: 指し先の高さが近い 3 つの注記は、指し先の上からの順に間隔を空けて縦に並ぶ
      Given 1 枚の画像に、指し先の高さが近い吹き出しの注記が 3 つある
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 3 つの枠は互いに重ならず、指し先の高さの順に上から並ぶ

    @component
    Scenario: 最後の注記の枠の下端が画像の下端より下にあるときは、次の項目が注記より下から始まる
      Given 画像の下端の近くを指す吹き出しの注記が並び、最後の枠の下端が画像の下端より下にある
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 次の項目のキャプションの行は、最後の枠の下端より下にある

  @req-evidence_create-005
  Rule: 矢印は、anchor を含む highlight があればその右端の中央を指し、無ければ anchor を指す

    @component
    Scenario: 矢印は注記の枠の左辺から出て、矢尻が指し先にある
      Given 指し先（`anchor`）が (0.44, 0.33) の吹き出しの注記がある
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 枠の左辺の中点から指し先へ向かう矢尻付きの線が描画される

    @component
    Scenario: anchor が highlight の内側にあると、矢印は highlight の右端の中央を指す
      Given 表示の大きさが 960×540px の画像に、赤枠（`highlight`）の box `{x: 0.30, y: 0.28, w: 0.22, h: 0.09}` がある
      And 同じ画像に、anchor (0.44, 0.33) の注釈がある
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 矢尻は highlight の右端の縦の中央（画像の左上から 499px, 176px）にある

    @component
    Scenario: anchor が入れ子の highlight の内側にあると、矢印は内側の highlight の右端の中央を指す
      Given 表示の大きさが 960×540px の画像に、外側の highlight の box `{x: 0.10, y: 0.10, w: 0.60, h: 0.50}` がある
      And その内側に、highlight の box `{x: 0.30, y: 0.28, w: 0.22, h: 0.09}` がある
      And 同じ画像に、anchor (0.44, 0.33) の注釈がある
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 矢尻は、面積の小さい内側の highlight の右端の縦の中央（画像の左上から 499px, 176px）にある

    @component
    Scenario: anchor が highlight の外側にあると、矢印は anchor を指す
      Given 表示の大きさが 960×540px の画像に、highlight の box `{x: 0.30, y: 0.28, w: 0.22, h: 0.09}` がある
      And 同じ画像に、anchor (0.60, 0.33) の注釈がある
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 矢尻は anchor（画像の左上から 576px, 178px）にある

  @req-evidence_create-006
  Rule: 項目の SQL やコマンドは、別シート「実行コマンド」に記載して項目の見出しと相互にリンクし、本文のシートの配置は変えない

    @component
    Scenario: 項目ごとに、先頭の行に No. と見出しを記載し、その下に SQL を 1 行 1 セルで記載する
      Given 仕様 JSON の 2 件目の項目の `command` に、3 行の SQL が記述されている
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 「実行コマンド」シートの先頭の行に `No.2` と 2 件目の見出しが記載される
      And その下の 3 行に、SQL が 1 行ずつ 1 つのセルに記載される

    @component
    Scenario: 複数の項目の SQL は、No. の順に、空白行で区切って「実行コマンド」シートに並ぶ
      Given 仕様 JSON の 1 件目と 3 件目の項目の `command` に SQL が記述されている
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 「実行コマンド」シートに、No.1 の SQL、1 行の空白行、No.3 の SQL の順に並ぶ

    @component
    Scenario: どの項目にも SQL を記述しない仕様からは、「実行コマンド」シートを作成しない
      Given 仕様 JSON のどの項目にも `command` が無い
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then xlsx のシートは本文のシートの 1 枚だけになり、本文のシートにリンクは配置されない

    @component
    Scenario: 見出しの下のリンクは SQL の位置へ移動し、「実行コマンド」シートのリンクは項目の見出しの位置に戻る
      Given 仕様 JSON の 2 件目の項目の `command` に SQL が記述されている
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 本文のシートの 2 件目の見出しの帯のすぐ下の行で、左のセルに「実行コマンド」のリンクが配置され、「実行コマンド」シートの No.2 の行へ移動する
      And 「実行コマンド」シートの No.2 の行の左のセルに「項目へ戻る」のリンクが配置され、本文のシートの 2 件目の見出しへ移動する

    @component
    Scenario: SQL を記述した項目も、見出し・画像・注釈の配置は SQL を記述しない項目と同じになる
      Given 同じ画像と注釈の仕様 JSON が 2 つあり、一方だけ項目の `command` に SQL が記述されている
      When 利用者がそれぞれの仕様 JSON から `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/<仕様 JSON の名前>.json", "out_path": "/work/<仕様 JSON の名前>.xlsx"}
        """
      Then 2 つの配置で、見出しの行・画像の位置・注釈の図形が一致する

  @req-evidence_create-007
  Rule: 貼り付けられない画像があっても、貼り付けられる画像が 1 枚以上あれば、evidence_create は残りの画像で xlsx を書き出し、除外した画像のパスと理由を応答の skipped で返す

    @component-integration
    Scenario: 存在しない画像があると、残りの画像で xlsx を書き出し、存在しない画像を skipped で返す
      Given 仕様 JSON に、存在する画像と存在しない画像が 1 枚ずつ記述されている
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 存在する画像だけを貼り付けた xlsx が作成され、応答の `items` が 1 になる
      And 応答の `skipped` に、存在しない画像のパスと理由 `not-found` がある

  @req-evidence_create-008
  Rule: evidence_create は、もし xlsx を作成する前の textlint の検査でタイトル・見出し・吹き出しに違反があるなら、xlsx を作成せずに、違反をすべて返す

    @component-integration
    Scenario: タイトル・見出し・吹き出しの文言が違反していると、3 件の違反をすべて返す
      Given 仕様 JSON のタイトル・見出し・吹き出しの文言に、textlint の規則に違反する語が 1 つずつある
      And 1 件目の画像に、赤枠と吹き出しの注記がこの順に記述されている
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then `text-violation` のエラーになり、`violations` に 3 件の違反がある
      And 3 件の違反の `item` は、`title`・`items[0].caption`・`items[0].annotations[1].text` になる
      And xlsx は作成されない

  @req-evidence_create-009
  Rule: 仕様 JSON を読み込めないか、記述に誤りがあると、evidence_create は原因を示すエラーを返す

    @component-integration
    Scenario: input_path のファイルが無いと、input-not-found のエラーを返す
      Given `input_path` に指定したファイルが存在しない
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then `input-not-found` のエラーになる

    @component-integration
    Scenario: input_path のファイルが JSON として不正だと、invalid-json のエラーを返す
      Given `input_path` に指定したファイルの内容が、JSON の途中までしかない
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then `invalid-json` のエラーになる

    @component
    Scenario: 吹き出しの注記に box を記述した仕様は、検証エラーになる
      Given 吹き出しの注記に box を記述した仕様 JSON がある
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then `invalid-spec` になり、`items[0].annotations[0].box` が未知のキーとして列挙される

  @req-evidence_create-010
  Rule: evidence_create は、項目に指定されたログのファイルの全行を、元のファイルと同じ文字列で xlsx の別シートに記載する

    @component-integration
    Scenario: CSV のログを指定すると、CSV の列ごとにセルを使用した表を記載する
      Given 仕様 JSON の 1 件目の項目に、CSV のログ `result.csv` が指定されている
      And `result.csv` に、`007`、`1234567890123456789`、`=1+1` と、カンマと改行を含む値がある
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 「ログ1」シートに、`result.csv` の見出しの行と全行の値が、列ごとに 1 つのセルに記載される
      And どの値も、数値や数式に変換されず、`result.csv` と同じ文字列になる
      And 表の見出しの行に、Excel のフィルターが設定される
      And 応答の `logs` が 1 になる

    @component-integration
    Scenario: 文章のログを指定すると、行番号と行の内容を、左右の列に記載する
      Given 仕様 JSON の 1 件目の項目に、文章のログ `app.log` が指定されている
      And `app.log` に、空行と、行頭に空白のある行と、ANSI の色指定を含む行がある
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 「ログ1」シートの左の列に、1 から始まる行番号が記載される
      And その右の列に、`app.log` の全行が、1 行ずつ 1 つのセルに、元の行と同じ文字列で記載される

    @component-integration
    Scenario: 表として読み取れない CSV は、文章のログと同じ形で全行を記載する
      Given 仕様 JSON の 1 件目の項目に、引用符が閉じていない CSV のログが指定されている
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 「ログ1」シートに、そのログの全行が、行番号と一緒に記載される

    @component-integration
    Scenario: Shift_JIS のログの日本語を、元のファイルと同じ文字で記載する
      Given 仕様 JSON の 1 件目の項目に、日本語を含む Shift_JIS の CSV のログが指定されている
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 「ログ1」シートに、日本語の値が元のファイルと同じ文字で記載される

    @component-integration
    Scenario: 1 シートの行数の上限を超えるログは、続きのシートにも記載する
      Given 仕様 JSON の 1 件目の項目に、1,048,576 行を超えるログが指定されている
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 「ログ1」シートに収まらない行が、「ログ1 (2)」シートに記載される
      And 「ログ1 (2)」シートの先頭にも、ファイルの情報と表の見出しが記載される
      And 2 枚のシートのログの行を順に連結すると、元のファイルの全行と一致する

    @component-integration
    Scenario: 1 セルの文字数の上限を超える値は、同じ行の右端の列に続きを記載する
      Given 仕様 JSON の 1 件目の項目に、CSV のログが指定されている
      And `message` の列に、32,767 文字を超える値がある
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 表の右端に「message（続き）」の列が追加され、上限を超えた文字が同じ行に記載される
      And 元のセルと続きのセルの文字列を順に連結すると、元の値と一致する

  @req-evidence_create-011
  Rule: ログのシートの先頭に、元のファイルを特定するためのファイル名・取得日時・行数・SHA-256 を記載する

    @component-integration
    Scenario: 取得日時を指定すると、ファイル名・取得日時・行数・SHA-256 を記載する
      Given 仕様 JSON の 1 件目の項目に、CSV のログ `result.csv` と、取得日時 `2026-12-26 15:04` が指定されている
      And `result.csv` は、値の中の改行も数えると 4 行ある
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 「ログ1」シートの先頭に、ファイル名 `result.csv`、取得日時 `2026-12-26 15:04`、行数 `4` が記載される
      And SHA-256 の値が、`result.csv` から計算した値と一致する

    @component-integration
    Scenario: 取得日時を指定しないと、代わりにファイルの更新日時を記載する
      Given 仕様 JSON の 1 件目の項目に、ログ `app.log` が、取得日時なしで指定されている
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 「ログ1」シートの先頭に、「取得日時」ではなく「ファイルの更新日時」として、`app.log` の更新日時が時差と一緒に記載される

  @req-evidence_create-012
  Rule: 項目の見出しとログのシートを、相互にリンクする

    @component-integration
    Scenario: 見出しの下のリンクはログのシートへ移動し、ログのシートのリンクは項目の見出しに戻る
      Given 仕様 JSON の 2 件目の項目に、SQL とログ `result.csv` が指定されている
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 2 件目の見出しのすぐ下の行で、「実行コマンド」のリンクの右のセルに「ログ: result.csv」のリンクが配置され、「ログ1」シートへ移動する
      And 「ログ1」シートの先頭の行に、`No.2` と 2 件目の見出しが記載される
      And その左のセルに「項目へ戻る」のリンクが配置され、本文のシートの 2 件目の見出しへ移動する

    @component-integration
    Scenario: SQL の無い項目に 2 つのログを指定すると、リンクが 2 行に並び、画像はその下に配置される
      Given 仕様 JSON の 1 件目の項目に、SQL は無く、`result.csv` と `app.log` の 2 つのログが指定されている
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 1 件目の見出しの下の 2 行の、左から 2 番目のセルに、「ログ1」シートと「ログ2」シートへ移動するリンクが 1 つずつ配置される
      And 画像は、2 つのリンクの行より下に配置される

  @req-evidence_create-013
  Rule: 読み込めないログがあっても、貼り付けられる画像が 1 枚以上あれば、evidence_create は xlsx を作成し、除外したログのパスと理由を応答の skipped で返す

    @component-integration
    Scenario: 存在しないログと、文字コードを判定できないログは、理由と一緒に skipped で返す
      Given 仕様 JSON の 1 件目の項目に、存在する画像が指定されている
      And 同じ項目に、存在しないログと、文字コードを判定できないログが指定されている
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 画像を貼り付けた xlsx が作成され、ログのシートとリンクは作成されない
      And 応答の `skipped` に、存在しないログのパスと理由 `not-found` がある
      And 応答の `skipped` に、文字コードを判定できないログのパスと理由 `unsupported-format` がある

    @component-integration
    Scenario: 画像を除外した項目のログも、画像と一緒に除外して skipped で返す
      Given 仕様 JSON の 1 件目の項目に、存在する画像が指定されている
      And 2 件目の項目に、存在しない画像と、読み込めるログ `app.log` が指定されている
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 1 件目の項目だけの xlsx が作成される
      And 応答の `skipped` に、2 件目の画像のパスと、`app.log` のパスと理由 `image-skipped` がある

  @req-evidence_create-014
  Rule: evidence_create は、もし出力先のディレクトリが存在しないなら、ディレクトリを作成して xlsx を書き出す

    @component-integration
    Scenario: 存在しない 2 階層のディレクトリを out_path に指定すると、ディレクトリと xlsx を作成する
      Given 仕様 JSON に、存在する画像が 1 枚記述されている
      And `/work` に、`evidence` のディレクトリが存在しない
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence/login/evidence.xlsx"}
        """
      Then `/work/evidence/login/evidence.xlsx` が作成される
      And 応答の `outPath` が `/work/evidence/login/evidence.xlsx` になる

  @req-evidence_create-015
  Rule: evidence_create は、もし貼り付けられる画像が 0 枚なら、出力先のファイルを作成・変更せずにエラーを返す

    @component-integration
    Scenario: 存在しない画像と WebP の画像だけを指定すると、xlsx を作成せずに `no-valid-images` のエラーを返す
      Given 仕様 JSON に、存在しない画像と WebP の画像が 1 枚ずつ記述されている
      And `/work` に、`evidence.xlsx` が存在しない
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 結果の `isError` が `true`、`kind` が `no-valid-images` になる
      And xlsx は作成されない

    @component-integration
    Scenario: 存在しない画像と WebP の画像だけを指定し、出力先に前回の xlsx があると、前回の xlsx を変更せずに `no-valid-images` のエラーを返す
      Given 仕様 JSON に、存在しない画像と WebP の画像が 1 枚ずつ記述されている
      And `/work/evidence.xlsx` に、前回作成した xlsx がある
      When 利用者が `evidence_create` で xlsx を作成する
        """
        {"input_path": "/work/spec.json", "out_path": "/work/evidence.xlsx"}
        """
      Then 結果の `isError` が `true`、`kind` が `no-valid-images` になる
      And `/work/evidence.xlsx` の内容が、前回作成した xlsx と同じになる
