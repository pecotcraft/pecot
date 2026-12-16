---
template: "pecot-template://comment/plan"
owner: ""
repo: ""
issue_number: null
comment_id: null
---

<!--
読者: 承認者（実装の前に、ルールとシナリオで振る舞いに合意する）と、次のセッションの実装者。形は Cucumber の Example Mapping に従い、Story・Rule・シナリオ・Question で書く。末尾の「例:」の形で書く。

書き方:
- 見出しは Story・Rules・Questions の 3 つの h2 にする。Rule と質問は h3、シナリオは h4 にする。折りたたみ（`<details>`）は使わない
- Story には、誰が何をしたいかと、今それができない理由を書く
- Rules には、シナリオを書く。Rule ごとに、`Rule 1.` の番号を付けた h3 を立てる。番号は、計画の中で 1 から通す
  - Rule の下に、Rule を説明するシナリオごとに、`Scenario:` で始まる h4 を立て、名前の後ろにテストレベルを `（システムテスト）` の形で書く。シナリオには番号を付けない
  - テストレベル（コンポーネントテスト・コンポーネント統合テスト・システム統合テスト・システムテスト）を 1 つ書く
    - システムテストとシステム統合テストのシナリオは、Rule の下にだけ書く。テストレベルごとの決まりは `skills/w-help/references/plan-clarify.md` の「テストレベルごとの決まり」にある
  - h4 の下に、Given・When・Then の語を行の頭に置き、その後ろに文を続けた箇条書きで書く。条件や結果が複数あれば、同じ語で始まる行を 1 つずつ足す。シナリオのテストを作成するシナリオは、実装でこの箇条書きを `.feature` のシナリオに写す
    - シナリオのテストを作成するかは、実装の Step で、そのシナリオの振る舞いを変えるものの種類から決める（`skills/w-help/references/plan-clarify.md` の「変更するものの種類ごとのシナリオとテスト」）
  - When の入力は、1 行ならインラインコードで文に入れ、複数行なら文の下にコードブロックで書く
  - Given は、そのシナリオだけを読んで分かるように、シナリオごとに書く
  - テストレベルがシステムテストのシナリオは、w-help の参照「CUJ の実行方法」（`skills/w-help/references/cuj-run.md`）の CUJ の定義に従い、Given に事前条件を、When に誰が製品の起点を操作するかを、Then に利用者が観測する期待結果を書く
  - Given・When・Then には、利用者から見た振る舞いだけを書く。テストを実行する場所や手段は書かない
  - シナリオを書かない Issue は、「なし」とシナリオを書かない理由を書く
- Questions には、決定のカードで聞いて答えの出た質問を書く。質問ごとに `Q1.` の番号を付けた h3 を立てる
  - h3 の見出しにはカードの問いを、その下には選ばれた案の名前と説明を、カードの文のまま写す。理由や言い換えは足さない
  - すべての質問に答えが出てから投稿する。質問が無ければ「なし」と書く
- 利用者の判断が要る点は、利用者に聞いて決めてから書く

例:

## Story

利用者は、`mytool list` の一覧を表計算ソフトで開きたい。`mytool export` は JSON しか書き出せないので、利用者は JSON を自分で CSV に変換している。

## Rules

### Rule 1. --format csv を指定すると、一覧を CSV で書き出す

#### Scenario: 値にカンマと改行を含む行も、CSV の 1 つのセルに収まる（システムテスト）

- **Given** 一覧に、値にカンマと改行を含む行がある
- **When** 利用者が `mytool export --format csv > out.csv` を実行する
- **Then** out.csv の見出しの行が、`mytool list` の列と同じになる
- **Then** カンマと改行を含む値が、1 つのセルに収まる

### Rule 2. 形式は csv と json だけを受け付ける

#### Scenario: xml を指定すると、ファイルを出力せずにエラーになる（コンポーネントテスト）

- **Given** 一覧に行が 1 つ以上ある
- **When** 利用者が `mytool export --format xml` を実行する
- **Then** 「csv か json を指定してください」と表示される
- **Then** ファイルは出力されない

### Rule 3. --format を省くと、これまでどおり JSON で書き出す

#### Scenario: --format を省くと、変更前と同じ JSON を出力する（システムテスト）

- **Given** 変更前の版の `mytool export` の出力が、before.json に保存されている
- **When** 利用者が `mytool export > out.json` を実行する
- **Then** out.json の中身が、before.json と一致する

## Questions

### Q1. 列の見出しを、`mytool list` の表示と同じ名前にしますか

同じ名前にする。CSV の列の見出しを、`mytool list` の表の見出しと同じ語にします。

### Q2. 列の順を、設定で変えられるようにしますか

変えない。列の順は `mytool list` の表示と同じに固定し、設定の項目は足しません。
-->

## Story

<誰が、何をしたいか。今それができない理由>

## Rules

<Rule 1 からの Rule の h3 と、その下のシナリオの h4 と、Given・When・Then の箇条書き。シナリオを書かない Issue は「なし」と、シナリオを書かない理由>

## Questions

<Q1 からの、カードの問いの h3 と、その下の選ばれた案の名前と説明。質問が無ければ「なし」>
