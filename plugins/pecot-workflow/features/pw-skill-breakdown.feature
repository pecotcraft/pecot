Feature: w-breakdown

  Epic の作業を、Issue 単位で実装するフェーズに分けるスキルです。Epic の作業を始める前に、作業の分け方を決めるときに使用します。

  @PW-SKILL-BREAKDOWN-001
  Rule: w-breakdown は、もし分解に必要な設定が設定ファイルに無いなら、利用者の答えを設定ファイルに追加してから作業を続ける

  @PW-SKILL-BREAKDOWN-002
  Rule: w-breakdown は、リポジトリの Spec Kit の設定を変更すると、変更の内容と影響を利用者に伝える

  @PW-SKILL-BREAKDOWN-003
  Rule: w-breakdown は、もし対応するバージョンの Spec Kit がリポジトリに無いなら、仕様を作成せずに、導入か更新の手順を案内する

  @PW-SKILL-BREAKDOWN-004
  Rule: w-breakdown は、もし仕様・実装計画・フェーズの一覧の間に矛盾か不足があるなら、フェーズの一覧の承認の前に、利用者に示す

  @PW-SKILL-BREAKDOWN-005
  Rule: w-breakdown は、もし `pecot-github-ops.yml` の実行が開始されないなら、合計 3 回まで起動する

  @PW-SKILL-BREAKDOWN-006
  Rule: w-breakdown は、もし `pecot-github-ops.yml` の 3 回の実行がどれも開始されないなら、GitHub が実行を開始していないことを利用者に伝える

  @PW-SKILL-BREAKDOWN-007
  Rule: w-breakdown は、Issue のリポジトリに使用するボードのカードだけを追加・変更する

  @PW-SKILL-BREAKDOWN-008
  Rule: w-breakdown は、Epic の作業を、1 つの Issue で実装して結果を確認できるフェーズに分ける

  @PW-SKILL-BREAKDOWN-009
  Rule: w-breakdown は、フェーズの実装に別のフェーズの結果が必要だと、前提のフェーズと、マージを待つ必要があるかを理由と一緒に記載する

  @PW-SKILL-BREAKDOWN-010
  Rule: w-breakdown は、もし仕様の範囲か動作に大きく影響する事項を Epic の記載から決められないなら、案を示して利用者に質問する

  @PW-SKILL-BREAKDOWN-011
  Rule: w-breakdown は、仕様・実装計画・フェーズの一覧のどれかを作成または変更すると、利用者の承認を得てから次の作業を開始する

  @PW-SKILL-BREAKDOWN-012
  Rule: w-breakdown は、成果物の承認を依頼すると、成果物の要点と全文を利用者に示す

  @PW-SKILL-BREAKDOWN-013
  Rule: w-breakdown は、中断した分解を依頼されると、承認された成果物の次の作業から再開する

  @PW-SKILL-BREAKDOWN-014
  Rule: w-breakdown は、フェーズの一覧を承認されると、成果物の PR のマージの後に、フェーズの Issue を作成する手順を案内する
