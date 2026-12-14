Feature: 計画のコメントを BDD の形で書く
  承認者は、計画のルールとシナリオを読み、振る舞いに合意してから実装を始めさせたい

  Rule: 計画は Story・Rules・Questions の 3 つの h2 で書き、Rule と質問ごとに番号付きの h3 を立てる

    @component-integration
    Scenario: Rule・シナリオ・質問に見出しを立てた計画は、チェックを通る
      Given 3 つの h2 の下に、Rule 1 の Rule・シナリオ・Q1 の質問の見出しを立てた計画の本文がある
      When スレッドの Claude が、その本文で issue_comment_check を呼ぶ
        """
        {"method": "add", "owner": "o", "repo": "r", "issue_number": 1, "template": "pecot-template://comment/plan"}
        """
      Then 結果の isError が false で、structuredContent の problems が空になる

    @component-integration
    Scenario: 今の形の計画は、チェックで止まる
      Given ## Plan と ## PECOT-Workflow の下に h3 を並べた計画の本文がある
      When スレッドの Claude が、その本文で issue_comment_check を呼ぶ
        """
        {"method": "add", "owner": "o", "repo": "r", "issue_number": 1, "template": "pecot-template://comment/plan"}
        """
      Then structuredContent の problems に、code が missing-section で "## Story" を含む項目がある
