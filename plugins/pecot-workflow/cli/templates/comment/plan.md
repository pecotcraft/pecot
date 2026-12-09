---
template: "pecot-template://comment/plan"
owner: ""
repo: ""
issue_number: null
comment_id: null
---

<!--
読者: 承認者（実装の前に、ルールと例で振る舞いに合意する）と、次のセッションの実装者。形は Cucumber の Example Mapping（Story・Rule・Example・Question）に従う。末尾の「例:」の形で書く。

書き方:
- 見出しは 5 つの h2 だけにする。h3 と折りたたみ（`<details>`）は使わない
- Story には、誰が何をしたいかと、今それができない理由を書く
- Rules には、合意したシナリオを `.feature` ごとに書く。`.feature` のパスの行の下に、Feature の全文を Gherkin のコードブロックで書く。このコードブロックが、そのまま `.feature` になる
  - Feature の下に Rule を、Rule の下にその Rule を説明する Example を並べる
  - Example ごとに、層のタグ（`@unit`・`@integration`・`@e2e`）を 1 つ付ける。Then がエージェントの判断で決まる Example は `@e2e @eval` にする
  - エージェントの読み込みと流す先の Given は、Rule の `Background` にまとめる
  - `@e2e` の Example は、w-help の参照「CUJ の流し方」（`skills/w-help/references/cuj-run.md`）の CUJ の定義に従い、Background に誰が・流す先を、When に製品の起点を、Then に利用者が観測する結果を書く
  - 流す先は、外へ書き込む Example ならプロジェクトの指示にある検証用の場所を、指示に無ければ作業中のリポを書く。外へ書き込まない Example は手元にする。外へ書き込むとは、Issue・PR・ブランチ・ボード・リリースなど、リポの外から見えるものを作成・変更することを指す
  - 発見を省いた Issue は、「なし」と省いた理由を書く
- Approach には、ルールごとの方針、採用しなかった案と理由、変更するファイルの一覧を書く。Example は繰り返さない
- Questions には、未解決の質問と、前提にした仮定と事実を書く。答えの出た質問は Rules か Approach に反映し、Q と A の行は残さない。無ければ「なし」と書く
- Verification には、テストの commit と失敗の確認・実装・パスの確認の 3 段で、打つコマンドと PR の Verified に載せる出力を書く
  - 合格の基準は Rules の Then にあるので、重ねて書かない
  - 今の振る舞いを保つ Example は、テストの commit の段で、失敗の代わりにパスを確かめる
  - 発見を省いた Issue は、今のテストがパスし続けることを確かめるコマンドを書く
  - セッションの git の決まりが push 先のブランチを決めているときは、最後の段落に push するブランチ（Issue にリンクしたブランチ）を書く。計画の承認が、その push の許可になる
- 利用者の判断が要る点は、利用者に聞いて決めてから書く

例:

## Story — 利用者が、一覧を表計算ソフトで開ける CSV に書き出せる

利用者は、`mytool list` の一覧を表計算ソフトで開きたい。`mytool export` は JSON しか書き出せないので、利用者は JSON を自分で CSV に変換している。

## Rules — 3 つのルールを 3 つの例で確かめ、1 つの .feature に記述する

`tests/features/export.feature`（新規）

```gherkin
Feature: mytool export
  利用者は、一覧を表計算ソフトで開ける形で書き出したい

  Rule: --format csv を指定すると、一覧を CSV で書き出す

    Background:
      Given 利用者が devcontainer の端末で mytool を使っている
      And 流す先は手元である

    @e2e
    Example: カンマと改行を含む値を、1 つのセルに書き出す
      Given カンマと改行を含む値を持つ行がある
      When 利用者が次のコマンドを打つ
        """
        mytool export --format csv > out.csv
        """
      Then out.csv の 1 行目が mytool list と同じ列の見出しになる
      And カンマと改行を含む値が 1 つのセルに戻る

  Rule: 形式の名前は csv か json に限る

    @unit
    Example: xml を指定すると、書き出さずに止まる
      Given 行が 1 つ以上ある
      When export を形式 xml で呼び出す
      Then 「csv か json を指定してください」で止まり、ファイルを書かない

  Rule: --format を省くと、今までどおり JSON を書き出す

    Background:
      Given 利用者が devcontainer の端末で mytool を使っている
      And 流す先は手元である

    @e2e
    Example: 変更前と同じ JSON を書き出す
      Given 変更前のブランチで書き出した JSON がある
      When 利用者が次のコマンドを打つ
        """
        mytool export > out.json
        """
      Then out.json が変更前の JSON と同じ内容になる
```

## Approach — 形式ごとの書き手を足し、入口は形式の名前で書き手を選ぶ

- CSV のルール: CSV の書き手を足す。標準ライブラリの `csv` モジュールで書き、カンマ・改行・ダブルクォートのエスケープを自前で書かない。列の順は `mytool list` の表示と同じにする
- 形式の名前のルール: 入口で `--format` の値を確かめ、`json`（既定）と `csv` 以外は止める
- 既定の JSON のルール: JSON を書き出す処理を、出力を変えずに書き手のファイルへ移す
- 採用しなかった案: 設定で列の順を変える案。利用者が 2 つの順を覚えることになる

変更するファイル

- `tests/features/export.feature`（新規）と step 定義
- `src/export.py`
- `src/writers/csv.py`（新規）
- `src/writers/json.py`（新規）

## Questions — 未解決の質問は無く、前提が 1 つある

- 表計算ソフトは devcontainer に入っていない。表計算ソフトが読む形（RFC 4180）かは、書き出したファイルを Python の `csv` モジュールで読み戻して確かめる

## Verification — テストを先に commit し、2 件の失敗と 1 件のパスを確認する

1. `tests/features/export.feature` と step 定義を commit し、`cucumber-js tests/features/export.feature` で、CSV と形式の名前の 2 件の失敗と、既定の JSON の 1 件のパスを確かめる
2. Approach のとおりに実装する
3. 1 と同じコマンドで 3 件のパスを確かめ、1 と 3 の出力を PR の Verified に載せる

push するブランチは `claude/42-export-csv`（Issue にリンクしたブランチ）にする。
-->

## Story — <誰が何をしたいかの要約>

<誰が、何をしたいか。今それができない理由>

## Rules — <ルールと例の数と、記述する .feature の数>

<`.feature` のパスの行と、Feature の全文の Gherkin のコードブロック。発見を省いた Issue は「なし」と、省いた理由>

## Approach — <方針の要約>

<ルールごとの方針、採用しなかった案と理由、変更するファイルの一覧>

## Questions — <未解決の質問と前提の数>

<未解決の質問と、前提にした仮定と事実。無ければ「なし」>

## Verification — <テストファーストの順序の要約>

<テストの commit と失敗の確認・実装・パスの確認の 3 段で、打つコマンドと PR の Verified に載せる出力。push するブランチ>
