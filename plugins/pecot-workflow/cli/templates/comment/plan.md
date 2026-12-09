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
- 見出しは Story・Rules・Questions の 3 つの h2 にする。Rule と質問は h3、Example は h4 にする。折りたたみ（`<details>`）は使わない
- Story には、誰が何をしたいかと、今それができない理由を書く
- Rules には、合意したシナリオを書く。Rule ごとに `R1.` の番号を付けた h3 を立てる。その下に、Rule を説明する Example ごとに、`E1.` の番号と層のタグを付けた h4 と、Given・When・Then の箇条書きを書く
  - 番号は、計画の中で 1 から通す
  - 箇条書きは `- **Given** <文>` の形にし、同じ種類が続く行は `**And**` にする。実装では、この箇条書きを `.feature` の Example に写す
  - When の入力は、1 行ならインラインコードで文に入れ、複数行なら箇条書きの下にコードブロックで書く
  - 層のタグ（`@unit`・`@integration`・`@e2e`）を 1 つ付ける。Then がエージェントの判断で決まる Example は `@e2e @eval` にする
  - Given は、その Example だけを読んで分かるように、Example ごとに書く
  - `@e2e` の Example は、w-help の参照「CUJ の流し方」（`skills/w-help/references/cuj-run.md`）の CUJ の定義に従い、Given に誰が・流す先を、When に製品の起点を、Then に利用者が観測する結果を書く
  - 流す先は、外へ書き込む Example ならプロジェクトの指示にある検証用の場所を、指示に無ければ作業中のリポを書く。外へ書き込まない Example は手元にする。外へ書き込むとは、Issue・PR・ブランチ・ボード・リリースなど、リポの外から見えるものを作成・変更することを指す
  - 発見を省いた Issue は、「なし」と省いた理由を書く
- Questions には、答えの出た質問ごとに `Q1.` の番号を付けた h3 を立て、その下に答えと理由を書く。採用しなかった案も、質問と答えの形で書く。すべての質問に答えが出てから投稿する。質問が無ければ「なし」と書く
- 利用者の判断が要る点は、利用者に聞いて決めてから書く

例:

## Story

利用者は、`mytool list` の一覧を表計算ソフトで開きたい。`mytool export` は JSON しか書き出せないので、利用者は JSON を自分で CSV に変換している。

## Rules

### R1. --format csv を指定すると、一覧を CSV で書き出す

#### E1. カンマと改行を含む値を、1 つのセルに書き出す `@e2e`

- **Given** 利用者が devcontainer の端末で mytool を使っている
- **And** 流す先は手元である
- **And** カンマと改行を含む値を持つ行がある
- **When** 利用者が `mytool export --format csv > out.csv` を打つ
- **Then** out.csv の 1 行目が `mytool list` と同じ列の見出しになる
- **And** カンマと改行を含む値が 1 つのセルに戻る

### R2. 形式の名前は csv か json に限る

#### E2. xml を指定すると、書き出さずに止まる `@unit`

- **Given** 行が 1 つ以上ある
- **When** export を形式 xml で呼び出す
- **Then** 「csv か json を指定してください」で止まり、ファイルを書かない

### R3. --format を省くと、今までどおり JSON を書き出す

#### E3. 変更前と同じ JSON を書き出す `@e2e`

- **Given** 利用者が devcontainer の端末で mytool を使っている
- **And** 流す先は手元である
- **And** 変更前のブランチで書き出した JSON がある
- **When** 利用者が `mytool export > out.json` を打つ
- **Then** out.json が変更前の JSON と同じ内容になる

## Questions

### Q1. 列の見出しは、`mytool list` の表示と同じ名前にしますか

同じ名前にする。利用者が一覧と見比べるため。

### Q2. 列の順を、設定で変えられるようにしますか

変えない。利用者が 2 つの順を覚えることになるため。
-->

## Story

<誰が、何をしたいか。今それができない理由>

## Rules

<R1 からの Rule の h3 と、その下の E1 からの Example の h4 と Given・When・Then の箇条書き。発見を省いた Issue は「なし」と、省いた理由>

## Questions

<Q1 からの答えの出た質問の h3 と、その下の答えと理由。質問が無ければ「なし」>
