@component
Feature: evidence_create

  Rule: 吹き出しの注記は、画像の右の余白に配置する

    Scenario: 注記の枠は画像の右端より右にあり、画像に重ならない
      Given 表示幅 960px の画像に、指し先 (0.44, 0.33) の吹き出しの注記が 1 つある
      When xlsx の配置を決める
        """
        buildEvidenceLayout
        """
      Then 注記の枠の左端は画像の右端より右にあり、枠の縦の中心は指し先の高さにそろう

    Scenario: 長い文言は枠の幅で折り返し、枠の高さが行数に合わせて増える
      Given 枠の幅に 1 行で収まらない文言の注記がある
      When xlsx の配置を決める
        """
        buildEvidenceLayout
        """
      Then 枠の幅は変わらず、枠の高さが 2 行以上の文言を収める高さになる

  Rule: 矢印は、anchor を含む highlight があればその右端の中央を指し、無ければ anchor を指す

    Scenario: 矢印は注記の枠の左辺から出て、矢尻が指し先にある
      Given 指し先 (0.44, 0.33) の吹き出しの注記がある
      When xlsx を生成する
        """
        buildEvidenceLayout と buildDrawingXml
        """
      Then 枠の左辺の中点から指し先へ向かう矢尻付きの線が描画される

    Scenario: anchor が highlight の内側にあると、矢印は highlight の右端の中央を指す
      Given 表示の大きさが 960×540px の画像に、highlight の box {x: 0.30, y: 0.28, w: 0.22, h: 0.09} がある
      And 同じ画像に、anchor (0.44, 0.33) の注釈がある
      When xlsx を生成する
        """
        buildEvidenceLayout と buildDrawingXml
        """
      Then 矢尻は highlight の右端の縦の中央（画像の左上から 499px, 176px）にある

    Scenario: anchor が入れ子の highlight の内側にあると、矢印は内側の highlight の右端の中央を指す
      Given 表示の大きさが 960×540px の画像に、外側の highlight の box {x: 0.10, y: 0.10, w: 0.60, h: 0.50} がある
      And その内側に、highlight の box {x: 0.30, y: 0.28, w: 0.22, h: 0.09} がある
      And 同じ画像に、anchor (0.44, 0.33) の注釈がある
      When xlsx を生成する
        """
        buildEvidenceLayout と buildDrawingXml
        """
      Then 矢尻は、面積の小さい内側の highlight の右端の縦の中央（画像の左上から 499px, 176px）にある

    Scenario: anchor が highlight の右辺の上にあると、矢印は highlight の右端の中央を指す
      Given 表示の大きさが 960×540px の画像に、highlight の box {x: 0.30, y: 0.28, w: 0.22, h: 0.09} がある
      And 同じ画像に、anchor (0.52, 0.30) の注釈がある
      When xlsx を生成する
        """
        buildEvidenceLayout と buildDrawingXml
        """
      Then 矢尻は highlight の右端の縦の中央（画像の左上から 499px, 176px）にある

    Scenario: anchor を含む同じ面積の highlight が 2 つあると、矢印は spec で先にある highlight の右端の中央を指す
      Given 表示の大きさが 960×540px の画像に、highlight の box {x: 0.30, y: 0.28, w: 0.22, h: 0.09} がある
      And その後に、同じ面積の highlight の box {x: 0.40, y: 0.30, w: 0.22, h: 0.09} がある
      And 同じ画像に、anchor (0.44, 0.33) の注釈がある
      When xlsx を生成する
        """
        buildEvidenceLayout と buildDrawingXml
        """
      Then 矢尻は highlight の右端の縦の中央（画像の左上から 499px, 176px）にある

    Scenario: anchor が highlight の外側にあると、矢印は anchor を指す
      Given 表示の大きさが 960×540px の画像に、highlight の box {x: 0.30, y: 0.28, w: 0.22, h: 0.09} がある
      And 同じ画像に、anchor (0.60, 0.33) の注釈がある
      When xlsx を生成する
        """
        buildEvidenceLayout と buildDrawingXml
        """
      Then 矢尻は anchor（画像の左上から 576px, 178px）にある

  Rule: 同じ画像の複数の注記は、余白の中で重ならない

    Scenario: 指し先の高さが近い 3 つの注記は、指し先の上からの順に間隔を空けて縦に並ぶ
      Given 1 枚の画像に、指し先の高さが近い吹き出しの注記が 3 つある
      When xlsx の配置を決める
        """
        buildEvidenceLayout
        """
      Then 3 つの枠は互いに重ならず、指し先の高さの順に上から並ぶ

    Scenario: 最後の注記の枠の下端が画像の下端より下にあるときは、次の項目が注記より下から始まる
      Given 画像の下端の近くを指す吹き出しの注記が並び、最後の枠の下端が画像の下端より下にある
      When xlsx の配置を決める
        """
        buildEvidenceLayout
        """
      Then 次の項目のキャプションの行は、最後の枠の下端より下にある

  Rule: 吹き出しの注記の位置と寸法は、ツールが決める

    Scenario: 吹き出しの注記に box を記述した仕様は、検証エラーになる
      Given 吹き出しの注記に box を記述した仕様 JSON がある
      When evidence_create を実行する
        """
        executeEvidenceCreate
        """
      Then invalid-spec になり、items[0].annotations[0].box が未知のキーとして列挙される

  Rule: 項目に SQL やコマンドを記述すると、別シート「実行コマンド」に載せる

    Scenario: 項目ごとに、先頭の行に No. と見出しを記載し、その下に SQL を 1 行 1 セルで記載する
      Given 仕様 JSON の 2 件目の項目の `command` に、3 行の SQL が記述されている
      When xlsx を生成する
        """
        buildEvidenceLayout と buildWorkbookParts
        """
      Then 「実行コマンド」シートの先頭の行に `No.2` と 2 件目の見出しが記載される
      And その下の 3 行に、SQL が 1 行ずつ 1 つのセルに記載される

    Scenario: 複数の項目の SQL は、No. の順に、空白行で区切って「実行コマンド」シートに並ぶ
      Given 仕様 JSON の 1 件目と 3 件目の項目の `command` に SQL が記述されている
      When xlsx を生成する
        """
        buildEvidenceLayout と buildWorkbookParts
        """
      Then 「実行コマンド」シートに、No.1 の SQL、1 行の空白行、No.3 の SQL の順に並ぶ

    Scenario: 「実行コマンド」シートのセルのフォントは等幅フォントになり、テキストを折り返さない
      Given 仕様 JSON の項目の `command` に SQL が記述されている
      When xlsx を生成する
        """
        buildEvidenceLayout と buildWorkbookParts
        """
      Then 「実行コマンド」シートのセルのフォントは、等幅の MS Gothic になる
      And 「実行コマンド」シートのセルには、折り返しの指定が無い

    Scenario: 先頭が = や - の行も文字列として扱い、行頭の空白がセルに残る
      Given 項目の `command` に、`=1` で始まる行、`-- 集計` で始まる行、行頭に空白 4 つがある行が記述されている
      When xlsx を生成する
        """
        buildEvidenceLayout と buildWorkbookParts
        """
      Then 3 行とも数式でない文字列のセルになり、セルの文字列は記述した行と同じになる
      And 行頭に空白がある行のセルの文字列には、`xml:space="preserve"` が指定される

  Rule: 項目の見出しと「実行コマンド」シートの SQL を、互いへ移動するリンクでつなぐ

    Scenario: 見出しの下のリンクは SQL の位置へ移動し、「実行コマンド」シートのリンクは項目の見出しの位置に戻る
      Given 仕様 JSON の 2 件目の項目の `command` に SQL が記述されている
      When xlsx を生成する
        """
        buildEvidenceLayout と buildWorkbookParts
        """
      Then 本文のシートの 2 件目の見出しの帯のすぐ下の行で、左のセルに「実行コマンド」のリンクが配置され、「実行コマンド」シートの No.2 の行へ移動する
      And 「実行コマンド」シートの No.2 の行の左のセルに「項目へ戻る」のリンクが配置され、本文のシートの 2 件目の見出しへ移動する

  Rule: 本文の見出し・画像・赤枠・注釈は変更しない

    Scenario: SQL を記述した項目も、見出し・画像・注釈の配置は SQL を記述しない項目と同じになる
      Given 同じ画像と注釈の仕様 JSON が 2 つあり、一方だけ項目の `command` に SQL が記述されている
      When それぞれの xlsx の配置を決める
        """
        parseEvidenceSpec と buildEvidenceLayout
        """
      Then 2 つの配置で、見出しの行・画像の位置・注釈の図形が一致する

    Scenario: どの項目にも SQL を記述しない仕様からは、「実行コマンド」シートを作成しない
      Given 仕様 JSON のどの項目にも `command` が無い
      When xlsx を生成する
        """
        buildEvidenceLayout と buildWorkbookParts
        """
      Then xlsx のシートは本文のシートの 1 枚だけになり、本文のシートにリンクは配置されない
