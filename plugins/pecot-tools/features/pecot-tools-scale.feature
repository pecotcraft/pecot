Feature: 規模

  @req-pecot-tools-scale-001
  Rule: pecot-tools は、256 KiB を超える出力を、先頭の 256 KiB だけ返す

    @component-integration @scenario-pecot-tools-scale-001
    Scenario: Lambda の関数の一覧が 256 KiB を超えると、先頭の 256 KiB だけを返し、続きの取得を案内する
      Given Lambda の関数の一覧が、256 KiB を超えている
      When エージェントが、関数の一覧を取得する
      Then 関数の一覧の先頭の 256 KiB だけが返る
      Then 結果が途中までであることが通知される
      Then 件数を減らすか、続きのトークンで分けて取得するよう案内される

    @system @scenario-pecot-tools-scale-002
    Scenario: 5,000 件のキューの URL の一覧が 256 KiB を超えると、先頭の 256 KiB だけを返し、続きの取得を案内する
      Given SQS に、キューが 5,000 件ある
      When エージェントが、キューの一覧を取得する
      Then キューの URL の一覧の先頭の 256 KiB だけが返る
      Then 結果が途中までであることが通知される
      Then 件数を減らすか、続きのトークンで分けて取得するよう案内される

  @req-pecot-tools-scale-002
  Rule: pecot-tools は、同時に多くの呼び出しを受けても、すべてに応答する

    @component-integration @scenario-pecot-tools-scale-003
    Scenario: アカウントの確認を同時に 10 件受けると、同時に実行する操作を 4 件に制限し、10 件すべての結果を返す
      Given AWS の操作が、すぐには応答を返さない
      When エージェントが、アカウントの確認を、同時に 10 件要求する
      Then AWS の応答を待つ間、実行中の操作が 4 件だけになる
      Then AWS が応答を返すと、10 件すべての確認が成功する
