Feature: スキルの共通ルール

  @PW-SKILL-COMMON-001
  Rule: pecot-workflow は、pecot のテンプレートで本文を作成すると、会話と手元のファイルにだけある根拠の内容を、本文に記載する

  @PW-SKILL-COMMON-002
  Rule: pecot-workflow は、pecot のテンプレートで本文を作成すると、GitHub が同じ画面に表示する情報を、本文に記載しない

  @PW-SKILL-COMMON-003
  Rule: どのスキルも、もし `pecot-github-ops.yml` の操作がレート制限で停止したなら、操作を再び起動せずに、再実行できる時刻を利用者に報告する

  @PW-SKILL-COMMON-004
  Rule: どのスキルも、`pecot-github-ops.yml` の実行の完了を待つ間、実行の状態を 30 秒以上の間隔で読み取る
