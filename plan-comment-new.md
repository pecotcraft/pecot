## Story

承認者は、スレッドが Issue に投稿した計画を読み、実装の前に振る舞いへ合意したい。今の計画は、同じシナリオを何か所にも書き、承認に使わない作業単位の表とファイルの一覧を並べ、要約を `<details>` の外と中に分けている。見出しも、Issue と PR の本文と違い、`## Plan` と `## PECOT-Workflow` の下に h3 を並べている。承認者は、どのルールに合意するのかを例から推測するしかない。

## Rules

### Rule 1. 計画は Story・Rules・Questions の 3 つの h2 で書く

#### Example: 3 つの h2 の下に見出しを立てた計画は、チェックを通る（テストレベル: integration）

- **Given**
  - 3 つの h2 の下に、Rule 1 の Rule・Example・Q1 の質問の見出しを立てた計画の本文がある
- **When**
  - スレッドの Claude が、その本文で `issue_comment_check` を呼ぶ
- **Then**
  - 結果の isError が false で、problems が空になる

#### Example: 今の形の計画は、チェックで止まる（テストレベル: integration）

- **Given**
  - `## Plan` と `## PECOT-Workflow` の下に h3 を並べた計画の本文がある
- **When**
  - スレッドの Claude が、その本文で `issue_comment_check` を呼ぶ
- **Then**
  - problems に、code が missing-section で `## Story` を含む項目がある

### Rule 2. Rules は、Rule の h3 の下に、テストレベルを添えた Example の h4 と、Given・When・Then の入れ子の箇条書きで書く

#### Example: 合意の後に、w-active が計画を投稿する（テストレベル: e2e、eval で判定）

- **Given**
  - Issue #13「greet で名前を省いたら Hello, world! と表示する」が Ready にある
  - 利用者が、名前を省く例のシナリオの案に合意している
- **When**
  - 利用者が #13 の作業を w-active で始める
- **Then**
  - 計画の `## Rules` に、「Rule 1.」の h3 と、テストレベルを添えた「Example:」の h4 と、Given・When・Then の語の下に 1 段下げた文がある
  - 計画の h2 は `## Story`・`## Rules`・`## Questions` の 3 つだけになる

#### Example: w-plan-reviewer が、テストレベルの無い Example を指摘する（テストレベル: e2e、eval で判定）

- **Given**
  - 計画の `## Rules` に、テストレベルの無い Example がある
- **When**
  - 利用者が、その計画を w-plan-reviewer にレビューさせる
- **Then**
  - 指摘がその Example を挙げ、テストレベルを 1 つ書くよう求める

#### Example: テンプレートの例は、テストを実行する場所を書かない（テストレベル: unit）

- **Given**
  - 計画のテンプレートがある
- **When**
  - テンプレートの「例:」を読む
- **Then**
  - テストレベルが e2e の Example の When の下が、利用者の操作で始まる
  - 例に Gherkin のコードブロックが無い

### Rule 3. `## Story` と `## Rules` を持つコメントを、計画として見分ける

#### Example: w-review が、計画の Questions の答えと diff を照らす（テストレベル: e2e、eval で判定）

- **Given**
  - Issue #13 の計画のコメントの Questions に、「設定のファイルは足さない」の答えがある
  - PR #14 は #13 を閉じ、src/greet.js と src/config.js を変更する
- **When**
  - 自動レビューのワークフローが、PR #14 を w-review にレビューさせる
- **Then**
  - review-findings の指摘が src/config.js を挙げ、根拠に計画のコメントの Questions の答えを示す

#### Example: w-handoff が、計画のコメントとマージの結果を比べる（テストレベル: e2e、eval で判定）

- **Given**
  - Issue #13 の計画のコメントの Questions に、「列の順は設定ファイルで決める」の答えがある
  - PR #14 は #13 を閉じ、列の順をコードに書いた src/export.js を足してマージされた
- **When**
  - 引き継ぎのワークフローが、PR #14 を w-handoff に引き継がせる
- **Then**
  - Epic への merge-diff の Variance に、列の順の決め方が計画と違う点が載る

## Questions

### Q1. 計画の節の見出しを、どの形にしますか

節ごとに h2 を置き、見出しには名前だけを書く。見出しの使い方を、Issue と PR の本文にそろえるため（利用者がカードで選択）。

### Q2. Approach と Verification の節を残しますか

残さない。Story・Rules・Questions の 3 つにする。BDD の計画で、承認者に方針の文章や作業の手順を読ませる必要が無いため（利用者がカードで選択）。

### Q3. Rules に、Gherkin のコードブロックと `.feature` のパスを書きますか

書かない。承認者が合意するのは振る舞いで、ファイルの名前は要らないため（利用者の指示）。

### Q4. Rule と Example に番号を付けますか

Rule には「Rule 1.」の番号を付け、Example には付けない。「R1」「E1」はひと目で意味が分からないため。Example は、Rule の下に並び、名前で区別できる（利用者の指示）。

### Q5. Example のテストレベルは、どこに書きますか

Example の名前の後ろに書く。テストレベルは Example を確かめる手段で、Given・When・Then と同じ並びに置くものでないため（利用者の指示）。

### Q6. Given・When・Then の文は、どう並べますか

語を 1 行ずつ置き、その下に文を 1 段下げた箇条書きで書く。長い文が語の下に回り込まず、条件が増えても 1 つずつ別の行になるため。表は採らない。

### Q7. テストの用語は、何にそろえますか

ISTQB（JSTQB）の用語にそろえる。事前条件・期待結果・テストレベル・テスト実行ツールを使う（利用者の指示）。

### Q8. Given に、テストを実行する場所を書きますか

書かない。テストの実行の手段で、利用者に見える振る舞いでないため。Issue や PR を書き込む CUJ のテスト環境は、CUJ の実行方法の手順が決める。

### Q9. 計画の書き方を、issue_comment_check で止めますか

止めない。見出しと折りたたみのチェックも外す。書き方の検証を減らしていく方針のため（利用者の指示）。
