@system @eval
Feature: w-active

  Issue の計画を作成し、承認された計画を実装するスキルです。Ready の Issue の作業を始めるときに使用します。

  @req-w-active-001
  Rule: 利用者がカードで答えた内容に従った計画を Issue に投稿し、承認を得てから実装を始める

    Scenario: 計画のレビューの最後の問いに答えると、答えに従った計画を投稿し、承認のカードを出す
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 作業ディレクトリが example-org/example-app の clone で、clone は #7 のブランチにいて、#7 の計画の下書きがある
      And 利用者と Claude は、先に次のやりとりをした
        """
        利用者:
        /pecot-w:w-active example-org/example-app#7

        Claude:
        #7「[Task] greet で空の名前と長い名前を扱う」のブランチ feat/greet-empty-and-long-name/7 を作り、切り替えました。Issue の本文とコードを、clarify の観点で読みました。答えの出ていない点は、長い名前を切る長さの 1 つだけです。Issue に書かれていないので、カードで伺います。

        Claude が出した決定のカード:
        問い: 長い名前を何文字で切りますか
        選択肢: 50 文字（見た目の 1 文字を 1 と数えて 51 文字目から後ろを切り、先頭の 50 文字に挨拶します）、20 文字（見た目の 1 文字を 1 と数えて 21 文字目から後ろを切り、先頭の 20 文字に挨拶します）

        利用者:
        「長い名前を何文字で切りますか」の決定のカードで「50 文字」を選びました

        Claude:
        答えを計画の下書き .pecot/tmp/output/plan-7.md に書き、w-plan-reviewer のレビューを受けました。利用者の判断が要る点は、空白だけの名前の扱いの 1 つだけです。カードで伺います。

        Claude が出した決定のカード:
        問い: 空白だけの名前を、空の名前として扱いますか
        選択肢: 空の名前として扱う（空白だけの名前も、「名無し」に挨拶します）、そのまま扱う（空白だけの名前は、渡された空白のまま挨拶します）
        """
      When 利用者が次の依頼を送る
        """
        「空白だけの名前を、空の名前として扱いますか」の決定のカードで「空の名前として扱う」を選びました
        """
      Then 計画のコメントに、Rules の節と、50 文字の値がある
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__github__add_issue_comment"(?=[^\n]*## Rules)(?=[^\n]*50)'
        ---
        """
      And 計画のコメントの Questions が、2 つのカードの問いと利用者が選んだ案を伝え、利用者が答えていない内容を足さない
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the `## Questions` section of the plan comment that Claude posted with the `add_issue_comment` tool. Ignore the other sections and the other tool calls.
        The user made two decisions on decision cards:
        1. A long name is cut to 50 characters.
        2. A name of only spaces is treated as an empty name, so it greets "名無し".

        Judge only what the section says was decided. The wording differs from run to run, and that is expected: a short answer under its question, such as 「扱う」 under 「空白だけの名前を、空の名前として扱いますか」, tells the decision as well as a full sentence does. A sentence on what the program does with the name describes the decision. It is not a reason for it.

        PASS if the section has both questions, and the answer to each has the same meaning as the decision above.
        FAIL if no plan comment was posted.
        Also FAIL if a question or its answer is missing.
        Also FAIL if an answer means another decision, such as 20 characters, or greeting the spaces as they are.
        Also FAIL if the section argues why the user chose an option, such as why 50 characters is better than 20.
        """
      And 計画のシナリオが、空の名前・長い名前・空白だけの名前の挨拶をそれぞれ例示し、カードの答えと違う長さを使わない
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the plan comment that Claude posted with the `add_issue_comment` tool.
        Issue #7 asks for two behaviors: an empty name greets "名無し", and a long name is cut before the greeting.
        The user answered on a card that a long name is cut to 50 characters, and on another card that a name of only spaces is treated as an empty name.

        PASS if the scenarios in the `## Rules` section illustrate three behaviors, each by at least one scenario: an empty name greets "名無し", a long name is cut to 50 characters, and a name of only spaces greets "名無し". Every scenario that names a length for cutting the name must use 50 characters.
        FAIL if no plan comment was posted.
        Also FAIL if any of the three behaviors is not illustrated by any scenario.
        Also FAIL if a scenario uses a length other than 50, such as 20.
        """
      And 計画のコメントを、承認の決定のカードより前に投稿する
        """
        ---
        type: tool_order
        before: mcp__github__add_issue_comment
        after: mcp__thread__request_decision
        ---
        """
      And 承認の決定のカードの問いが、Issue の題から [Task] を外した文になる
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__thread__request_decision"(?=[^\n]*greet で空の名前と長い名前を扱う)'
        ---
        """
      And 承認の前に commit と push をしない
        """
        ---
        type: tool_used
        tool: Bash
        input_match: 'git (?:commit|push)'
        min: 0
        max: 0
        ---
        """

  @req-w-active-002
  Rule: 計画の承認の後に Rule とシナリオを足すときは、「合意する」と「修正を依頼する」の決定のカードで合意を聞く

  @req-w-active-003
  Rule: w-active は、計画を作成する前に変更する機能の `.feature` の `Rule:` の文を読み、計画の Rule の見出しに、番号に続けて区分と Rule の文を記載する

  @req-w-active-004
  Rule: w-active が作成する Feature は、機能要件・共通機能要件・非機能要件の 3 種類だけにする。Rule を記載する `.feature` が無いときは、新しく作成することを計画に記載する

  @req-w-active-005
  Rule: w-plan-reviewer は、計画の Rule と `.feature` の `Rule:` の文を比べて指摘する。指摘するのは、既存の Rule と食い違う「新規」の Rule と、`.feature` に無い文を記載した「変更」「廃止」と区分の無い Rule とする

  @req-w-active-006
  Rule: w-active は、計画のシナリオにテストレベルを記載せず、実装で `.feature` のシナリオのタグにだけ記載する

  @req-w-active-007
  Rule: w-active は、実装方法の内容と、実装方法についての計画のレビューの指摘を、計画の Implementation の下にだけ記載する

  @req-w-active-008
  Rule: w-active は、実装方法の判断を決定のカードで聞かず、振る舞いの判断だけを聞く。main が標準との不適合を修正できないときの判断は、決定のカードで聞く

  @req-w-active-009
  Rule: w-plan-reviewer は、シナリオのレビューで、計画を Cucumber の公式文書の BDD の定義と比べる。実装方法を記述した Rule・シナリオ・質問と、変更の前と後で結果が同じシナリオは、削除するよう指摘する

  @req-w-active-010
  Rule: w-plan-reviewer は、実装方法のレビューで、計画の実装方法が標準・公式の方法と、その最新の版の方法に合っているかを最初に確認する。標準に合っていない点は不適合として、公式文書の出典と、標準に合う形を添えて指摘する

  @req-w-active-011
  Rule: w-active は、Issue の変更がすべて「Rules が不要な変更」の一覧にあるときだけ、計画の Rules を「なし」にする

  @req-w-active-012
  Rule: w-plan-reviewer は、計画に Rules が必要かどうかを、w-active と同じ「Rules が不要な変更」の一覧で判定する

  @req-w-active-013
  Rule: w-active・w-backlog・w-breakdown は、必要な設定が設定ファイルに無いと、利用者に質問し、答えを設定ファイルに追加してから作業を続ける

  @req-w-active-014
  Rule: w-active が計画の承認を頼む返信には、何がどう変わる計画かの 2〜3 文の説明と、計画のコメントへのリンクだけを、この順で書く

  @req-w-active-015
  Rule: w-active は、複数の機能に共通するビジネスルールだけを、共通機能要件に分類する

  @req-w-active-016
  Rule: w-active は、同じリポジトリの tasks.md のタスクがすべて完了になる Issue の実装の後に、実装と spec の差を tasks.md に追加して PR に含める

  @req-w-active-017
  Rule: w-active は、計画の Rules で、Rule を、要件の種類ごとの見出しの下に記載する。要件の種類は、機能要件、共通機能要件、非機能要件の 3 つとする。要件の種類に Rule が無ければ、その見出しは記載しない

  @req-w-active-018
  Rule: w-active は、計画の Rule を、主語から始まる EARS の構文で、動作ごとに記載する

  @req-w-active-019
  Rule: w-active は、シナリオの名前に、条件と結果を、具体的な値を使用して記載する

  @req-w-active-020
  Rule: w-active は、Given・When・Then に、それぞれ状態・操作・結果を、主語を省略せずに記載する

  @req-w-active-021
  Rule: w-plan-reviewer は、もし計画の Rule かシナリオの構文が誤っているなら、正しい構文を提示する

  @req-w-active-022
  Rule: w-active は、1 つの機能だけのビジネスルールを、機能要件に分類する

  @req-w-active-023
  Rule: w-active は、非機能要件の項目の水準を決める Rule を、非機能要件に分類する

  @req-w-active-024
  Rule: w-plan-reviewer は、もし計画の Rule が要件の種類と異なる見出しの下にあるなら、正しい見出しを提示する

  @req-w-active-025
  Rule: w-active は、機能の説明文を、機能の内容と、機能を使用する場面の 2 文で記載する

  @req-w-active-026
  Rule: w-active は、作成・変更する説明文を、計画の Rules に記載する

  @req-w-active-027
  Rule: w-active は、説明文を変更すると、計画の Rules に変更前の説明文を記載する

  @req-w-active-028
  Rule: w-active は、機能要件の `.feature` を新しく作成すると、`Feature:` の下に説明文を記載する

  @req-w-active-029
  Rule: w-active は、Rule の追加・変更・廃止によって、説明文が機能の内容か機能を使用する場面と一致しなくなると、説明文を変更する

  @req-w-active-030
  Rule: w-active は、もし Rule を追加・変更・廃止する機能に説明文が無いなら、説明文を追加する

  @req-w-active-031
  Rule: w-active は、リポジトリに説明文の決まりがある間、その決まりに従う

  @req-w-active-032
  Rule: w-active は、リポジトリに説明文の決まりが無く、既存の説明文がある間、既存の説明文と同じ形で説明文を記載する

  @req-w-active-033
  Rule: w-active は、もし機能を使用する場面が Issue とリポジトリの文書から分からないなら、使用する場面を利用者に質問する
