@component
Feature: エビデンスの xlsx の「実行コマンド」シート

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
      Then 本文のシートの 2 件目の見出しの帯のすぐ下の行で、左のセルに「実行コマンドへ」のリンクが配置され、「実行コマンド」シートの No.2 の行へ移動する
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
