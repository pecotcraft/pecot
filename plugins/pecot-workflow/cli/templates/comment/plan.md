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
- 見出しは Story・Rules・Questions の 3 つの h2 にする。Rules と Questions の下には h3 を立てる。折りたたみ（`<details>`）は使わない
- Story には、誰が何をしたいかと、今それができない理由を書く
- Rules には、合意したシナリオを書く。Rule ごとに h3 を立て、その下に、その Rule を説明する Example を、Example ごとに Gherkin のコードブロックで書く。コードブロックは、そのまま `.feature` の Example になる
  - Example ごとに、層のタグ（`@unit`・`@integration`・`@e2e`）を 1 つ付ける。Then がエージェントの判断で決まる Example は `@e2e @eval` にする
  - Given は、その Example だけを読んで分かるように、Example ごとに書く
  - `@e2e` の Example は、w-help の参照「CUJ の流し方」（`skills/w-help/references/cuj-run.md`）の CUJ の定義に従い、Given に誰が・流す先を、When に製品の起点を、Then に利用者が観測する結果を書く
  - 流す先は、外へ書き込む Example ならプロジェクトの指示にある検証用の場所を、指示に無ければ作業中のリポを書く。外へ書き込まない Example は手元にする。外へ書き込むとは、Issue・PR・ブランチ・ボード・リリースなど、リポの外から見えるものを作成・変更することを指す
  - 発見を省いた Issue は、「なし」と省いた理由を書く
- Questions には、答えの出た質問ごとに h3 を立て、その下に答えと理由を書く。採用しなかった案も、質問と答えの形で書く。すべての質問に答えが出てから投稿する。質問が無ければ「なし」と書く
- 利用者の判断が要る点は、利用者に聞いて決めてから書く

例:

## Story

利用者は、`mytool list` の一覧を表計算ソフトで開きたい。`mytool export` は JSON しか書き出せないので、利用者は JSON を自分で CSV に変換している。

## Rules

### --format csv を指定すると、一覧を CSV で書き出す

```gherkin
@e2e
Example: カンマと改行を含む値を、1 つのセルに書き出す
  Given 利用者が devcontainer の端末で mytool を使っている
  And 流す先は手元である
  And カンマと改行を含む値を持つ行がある
  When 利用者が次のコマンドを打つ
    """
    mytool export --format csv > out.csv
    """
  Then out.csv の 1 行目が mytool list と同じ列の見出しになる
  And カンマと改行を含む値が 1 つのセルに戻る
```

### 形式の名前は csv か json に限る

```gherkin
@unit
Example: xml を指定すると、書き出さずに止まる
  Given 行が 1 つ以上ある
  When export を形式 xml で呼び出す
  Then 「csv か json を指定してください」で止まり、ファイルを書かない
```

### --format を省くと、今までどおり JSON を書き出す

```gherkin
@e2e
Example: 変更前と同じ JSON を書き出す
  Given 利用者が devcontainer の端末で mytool を使っている
  And 流す先は手元である
  And 変更前のブランチで書き出した JSON がある
  When 利用者が次のコマンドを打つ
    """
    mytool export > out.json
    """
  Then out.json が変更前の JSON と同じ内容になる
```

## Questions

### 列の見出しは、`mytool list` の表示と同じ名前にしますか

同じ名前にする。利用者が一覧と見比べるため。

### 列の順を、設定で変えられるようにしますか

変えない。利用者が 2 つの順を覚えることになるため。
-->

## Story

<誰が、何をしたいか。今それができない理由>

## Rules

<Rule ごとの h3 と、その下の Example ごとの Gherkin のコードブロック。発見を省いた Issue は「なし」と、省いた理由>

## Questions

<答えの出た質問ごとの h3 と、その下の答えと理由。質問が無ければ「なし」>
