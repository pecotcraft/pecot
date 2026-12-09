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

### Q1. 計画のコメントの見出しをどの形にしますか

節ごとに h2 にする。## Story・## Rules・## Approach などを h2 で並べます。Issue と PR の本文と同じ形です

### Q2. 計画の Questions の節を、どの形にしますか

解消した質問と答えを残す。質問はすべて聞いて解消してから投稿する。Questions には質問と答えの組と前提を書き、未解決の質問があるとチェックで止める。

### Q3. 計画の Questions から「前提」の項目を外しますか

外し、Q → A の行だけにする。Questions は Spec Kit の Clarifications と同じ Q: → A: の行だけになる。確かめた事実は Approach に書き、聞かずに決めた仮定は書けなくなる。

### Q4. 計画から Approach と Verification を外し、Story・Rules(Rule と Example)・Questions にしますか

外す。計画は Story・Rules(Gherkin の Rule と Example)・Questions だけになる。w-review・w-handoff は Rules の Example と diff を照らす。
