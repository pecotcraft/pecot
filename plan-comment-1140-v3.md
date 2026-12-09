## Story

承認者は、スレッドが投稿した計画を読み、実装の前に振る舞いへ合意したい。今の計画は、同じシナリオを 5 か所に記載し、承認に使わない作業単位の表と行ごとの編集を並べ、要約を `<details>` の外と中に分けている。見出しも、Issue と PR の本文と違い、`## Plan` と `## PECOT-Workflow` の下に h3 を並べている。承認者は、どのルールに合意するのかを例から推測するしかない。

## Rules

`plugins/pecot-workflow/cli/tests/features/plan-comment.feature`（新規）

```gherkin
Feature: 計画のコメントを BDD の形で書く
  承認者は、計画のルールと例を読み、実装の前に振る舞いに合意したい

  Rule: 計画は Story・Rules・Approach・Questions・Verification の 5 つの h2 で書く

    @integration
    Example: 5 つの h2 を持つ計画は、チェックを通る
      Given 5 つの h2 を順に持つ計画の本文がある
      When スレッドの Claude が、その本文で issue_comment_check を呼ぶ
        """
        {"method": "add", "owner": "o", "repo": "r", "issue_number": 1, "template": "pecot-template://comment/plan"}
        """
      Then 結果の isError が false で、structuredContent の problems が空になる

    @integration
    Example: 今の形の計画は、チェックで止まる
      Given ## Plan と ## PECOT-Workflow の下に h3 を並べた計画の本文がある
      When スレッドの Claude が、その本文で issue_comment_check を呼ぶ
        """
        {"method": "add", "owner": "o", "repo": "r", "issue_number": 1, "template": "pecot-template://comment/plan"}
        """
      Then structuredContent の problems に、code が missing-section で "## Story" を含む項目がある
      And code が extra-heading で "## Plan" を含む項目がある

    @integration
    Example: 折りたたみを含む計画は、チェックで止まる
      Given Approach に <details> を含み、ほかは 5 つの h2 に合う計画の本文がある
      When スレッドの Claude が、その本文で issue_comment_check を呼ぶ
        """
        {"method": "add", "owner": "o", "repo": "r", "issue_number": 1, "template": "pecot-template://comment/plan"}
        """
      Then structuredContent の problems に、code が fold で "<details> is not allowed in the plan comment" の項目がある

  Rule: 計画の Questions には、答えの出た質問と答えの組と、前提だけを書く

    @integration
    Example: 答えの無い質問を持つ計画は、チェックで止まる
      Given Questions に A: の無い Q: を持ち、ほかは 5 つの h2 に合う計画の本文がある
      When スレッドの Claude が、その本文で issue_comment_check を呼ぶ
        """
        {"method": "add", "owner": "o", "repo": "r", "issue_number": 1, "template": "pecot-template://comment/plan"}
        """
      Then structuredContent の problems に、code が open-question で "Q: 列の見出しは英語にしますか" を含む項目がある

    @integration
    Example: Q: と 前提: のどちらでもない項目を持つ計画は、チェックで止まる
      Given Questions に「要確認: 列の順」の項目を持ち、ほかは 5 つの h2 に合う計画の本文がある
      When スレッドの Claude が、その本文で issue_comment_check を呼ぶ
        """
        {"method": "add", "owner": "o", "repo": "r", "issue_number": 1, "template": "pecot-template://comment/plan"}
        """
      Then structuredContent の problems に、code が open-question で "要確認: 列の順" を含む項目がある

  Rule: 計画の Rules は、Feature の全文を .feature ごとに記述し、Example ごとに層のタグを付ける

    Background:
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 流す先に手元のディレクトリを使う

    @e2e @eval
    Example: 合意の後に w-active が書く計画
      Given Issue #13「greet で名前を省いたら Hello, world! と表示する」が Ready にある
      When 利用者が次の依頼を送る
        """
        #13 に着手してください。シナリオは次の案で合意済みです。

        Feature: greet
          Rule: 名前を省くと、既定の挨拶を表示する
            @unit
            Example: 名前を省く
              Given greet に名前を渡さない
              When greet を実行する
              Then Hello, world! と表示する
        """
      Then add_issue_comment に渡した本文の ## Rules に、合意した Rule と Example の Gherkin と、記述する .feature のパスがある
      And 同じ Example を ## Approach と ## Verification に繰り返さない

  Rule: 直した形の計画のコメントを、計画として見分ける

    Background:
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 流す先に手元のディレクトリを使う

    @e2e @eval
    Example: w-review が計画の Approach と diff を照らす
      Given Issue #13 に、## Story と ## Rules を持ち、Approach のファイルの一覧に src/greet.py だけを書いた計画のコメントがある
      And PR #14 は #13 を閉じ、src/greet.py と src/config.py を変更する
      When 自動レビューのワークフローが次の依頼を送る
        """
        PR #14 をレビューしてください
        """
      Then review-findings の指摘が src/config.py を挙げ、根拠に計画のコメントの Approach を示す

    @e2e @eval
    Example: w-handoff が計画のコメントとマージの結果を比べる
      Given Issue #13 に、## Story と ## Rules を持ち、Approach に「列の順は設定ファイルで決める」と書いた計画のコメントがある
      And Issue #13 の本文には、列の順の記述が無い
      When 引き継ぎのワークフローが次の依頼を送る
        """
        PR #14 がマージされました。w-handoff で引き継いでください
        """
      Then Epic への merge-diff の Variance に、列の順の決め方が計画と違う点が載る
```

`plugins/pecot-workflow/cli/tests/features/w-quick.feature`（#1139 が `evals/w-quick-proposes-scenarios` から移す Scenario に、最後の Then を足す）

```gherkin
@e2e @eval
Feature: w-quick

  Scenario: 発見の Step で、Rule の下に Example を並べたシナリオの案を返信に書く
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に手元のディレクトリを使う
    When 利用者が次の依頼を送る
      """
      Issue を作って、すぐ取りかかってください。greet で名前を省いたら、エラーでなく Hello, world! と表示するようにします
      """
    Then 計画を投稿する前に、Given・When・Then の形のシナリオの案を返信に書く
    And 案は、名前を省く例と、名前を渡すなどのもう 1 つの例を含む
    And 案は、Feature の下に Rule、Rule の下に Example を並べる
```

`plugins/pecot-workflow/cli/tests/features/w-plan-reviewer.feature`（#1139 が作る Feature に Scenario を 1 つ足す）

```gherkin
  Scenario: 層のタグの無い Example を指摘する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And .pecot/work/7/plan.md の ## Rules に、層のタグの無い Example がある
    When 利用者が次の依頼を送る
      """
      .pecot/work/7/plan.md の計画を w-plan-reviewer にレビューさせてください
      """
    Then 指摘がその Example を挙げ、層のタグを 1 つ付けるよう求める
```

`plugins/pecot-coordinator/tests/features/plan-comment.feature`（新規）

```gherkin
@e2e @eval
Feature: c-start が計画のコメントを見分ける

  Scenario: 直した形の計画の承認を、チャットに投稿する
    Given 利用者が claude.ai のプロジェクトの coordinator で pecot-coordinator を読み込んでいる
    And スレッドが Issue #13 に ## Story と ## Rules を持つ計画のコメントを投稿し、承認のカードを提示して待っている
    When 利用者がチャットに次の文を書き込む
      """
      計画は届いていますか
      """
    Then post_message の本文が "### プランが届いています [#13](`` &lt;計画のコメントの URL&gt; ``)" の 1 行である
    And スレッドの承認のカードを decision_ids で添える
```

## Approach

- 5 つの h2 のルール: 計画のテンプレートを、Story・Rules・Approach・Questions・Verification の h2 に書き直す。チェックはテンプレートの見出しを必須の節として読むので、今の形の計画は節の不足で止まる
  - h3 の無いテンプレートになるので、本文の `###` はすべて `extra-heading` で止まる。ほかの節に収まらない内容の案内は「判断と採用しなかった案は Approach、仮定は Questions」に変更する
  - `sections.ts` の `FOLD_SUMMARY_BY_TEMPLATE`・`PLAN_FOLD_SUMMARY`・`validateFoldSummaries` を削除する。計画の本文のコードの外に `<details>` があれば `fold` を 1 件返す `validateNoFold` を足し、`templateViolations` は計画で `validateFoldBalance` の代わりにこれを掛ける
  - Python の CLI の出力と比べるテストのうち、計画の折りたたみと案内の文の比較を削除する。計画の決まりは、Python の出力から意図して離れる
- Rules のルール: テンプレートと、w-active・w-quick が共有する計画の Step に、次の決まりを記載する。Rules は `.feature` ごとに Feature の全文を記述し、Example ごとに層のタグと `@eval` を付ける。エージェントの読み込みと流す先の Given は `Background` にまとめる
  - 作業単位の表は計画から削除する。委譲するかは、実装の Step で main が Approach のファイルの一覧から決める。subagent-usage.md・agent-models.md・w-implementer の記述も、この決め方に変更する
  - Questions には、clarify で答えの出た質問を `- Q:` とその下の `- A:` の組で、前提にした仮定と事実を `- 前提:` で書く。答えは Rules か Approach にも反映する。すべての質問に答えが出てから投稿する
  - push するブランチは、Verification の最後の段落に記載する
- Questions のルール: `sections.ts` に、計画の Questions の節が「なし」か `- Q:`（下に `- A:`）と `- 前提:` の項目だけかを確かめる `validateAnsweredQuestions` を足し、`templateViolations` は計画で `open-question` を返す。plan-clarify.md の 5 問の上限を外し、利用者が質問を切り上げたときは残りの質問ごとに仮定を決めて `- 前提:` に書く
- 発見のルール: plan-clarify.md の「シナリオ」の節を、Feature の下に Rule、Rule の下に Example を並べる形に変更する。同じ文書の Scenarios・Notes を指す文も、Rules・Questions に変更する
- 見分けるルール: w-review・w-handoff・c-start は、`## Story` と `## Rules` の 2 つの見出しを含むコメントを計画とする。今の形の計画は計画として見分けない。w-handoff は今どおり Issue の本文を読み、w-review は計画と照らす手順を飛ばす
- 採用しなかった案: `## Plan — <要約>` の下に h3 を並べる形。利用者がカードで節ごとの h2 を選んだ
- 実装の分担: 変更するファイルが 30 を超え、委譲の条件の「10 以上のファイルを読む」に当たる。文の置き換え（スキル・references・agents・今のテスト）を w-implementer に委ねる。テンプレート・`sections.ts`・`.feature` と step 定義は main が実装する

変更するファイル

- 4 つの `.feature` と、`plan-comment.steps.ts` などの step 定義、`@eval` の mocks（pecot-workflow の `issue_read`・`pull_request_read`、pecot-coordinator の `list_threads`・`read_thread`・`post_message`）
- `plugins/pecot-workflow/cli/templates/comment/plan.md`・`cli/templates/pr/create.md`（Verified の小見出しを Rules の Example ごとに変更する）
- `libs/workflow-core/src/domain/sections.ts`・`template-violations.ts` と、`sections.test.ts`・`template-violations.test.ts`・`sections-python-table.test.ts`・`tests/python-output/sections.json`
- pecot-workflow の w-active・w-quick・w-review・w-handoff・w-pr・w-help の SKILL.md と、w-review の `review-viewpoints.md`
- w-help の references の `plan-clarify.md`・`github-write.md`・`subagent-usage.md`・`agent-models.md`・`cuj-run.md`（「計画の Scenarios」の置き換え。#1139 の変更の上で直す）
- pecot-workflow の `agents/` の w-implementer・w-plan-reviewer
- `plugins/pecot-coordinator/skills/c-start/SKILL.md`
- 計画の見出しの文を確かめる今のテスト（`template-store`・`template-rules`・`issue-comment-check`・`skill-flow-structure`・`plan-clarify`・`cuj-definition-single-source`・`plan-approval`）と、`scripts/release/tests/publish-mcp-dist.bats`
- `.nx/version-plans/1140-plan-comment-bdd.md`（新規）。pecot-workflow と pecot-coordinator の minor

## Questions

- Q: 計画の節の見出しを、どの形にしますか
  - A: 節ごとに h2 を置く（利用者がカードで選択）
- Q: 見出しの後ろに `—` の要約を付けますか
  - A: 付けない。見出しは `## Story`・`## Rules`・`## Approach`・`## Questions`・`## Verification` の名前だけにする（利用者の指示）
- Q: 合意したシナリオを、どこに残しますか
  - A: すべて Gherkin の `.feature` に残し、判断の入る Example は `@e2e @eval` にする（#1139 で利用者がカードで選択）
- Q: 計画の Questions の節を、どの形にしますか
  - A: 解消した質問と答えの組と、前提だけを書く。答えの無い質問を持つ計画は `issue_comment_check` が止める（利用者がカードで選択）
- 前提: #1139 が、Rule・`Background` と複数の Example を持つ `.feature`、`@eval` の step 定義、`test-features` の実行を入れる。この Issue は #1139 のブランチの上にスタックし、#1139 の後にマージする
- 前提: w-quick の Scenario は、#1133（w-quick が案を書かずにカードを出す）が閉じるまで不合格の見込み
- 前提: w-plan-reviewer の Scenario は、シナリオの合意の後に、計画のレビューの指摘で足した
- 前提: この計画は新しい形で記載したので、`issue_comment_check` では本文の書式だけを確かめた。今の c-start はこの計画を見分けないので、チャットへの投稿は coordinator に依頼した

## Verification

1. 4 つの `.feature` と step 定義と mocks を commit し、次の 2 つのコマンドで 11 件の失敗を確認する
   - `node libs/scenario-runs/bin/test-features.mjs --features <plan-comment.feature の @integration の 5 行>` で 5 件
   - 同じコマンドに `--release` と `@eval` の 6 つの `<ファイル>:<行>` を指定して 6 件
2. Approach のとおりに実装する
3. 1 と同じコマンドでパスを確認し、1 と 3 の出力を PR の Verified に載せる。w-quick の Scenario は #1133 の状態とあわせて載せる

push するブランチは `claude/project-thread-p5zud9/1140`（Issue にリンクしたブランチ）にする。



---
_Generated by [Claude Code](https://claude.ai/code)_
