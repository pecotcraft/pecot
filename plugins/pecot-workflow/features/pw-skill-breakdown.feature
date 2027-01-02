Feature: w-breakdown

  Epic の仕様と実装計画を、Spec Kit で作成するスキルです。Epic の作業を始める前に、作業の分け方を決めるときに使用します。

  @PW-SKILL-BREAKDOWN-001
  Rule: w-active・w-backlog・w-breakdown は、必要な設定が設定ファイルに無いと、利用者に質問し、答えを設定ファイルに追加してから作業を続ける

  @PW-SKILL-BREAKDOWN-002
  Rule: w-breakdown は、リポジトリの Spec Kit の git 拡張を無効にし、pecot の preset を追加して、その設定の変更を分解のタスクのブランチに commit する

  @PW-SKILL-BREAKDOWN-003
  Rule: w-breakdown は、リポジトリの Spec Kit が 1.4.8 より古いと、spec を作成せずに、Spec Kit の更新の手順を案内して停止する

  @PW-SKILL-BREAKDOWN-004
  Rule: w-breakdown は、tasks の後に `/speckit.analyze` を実行し、報告を tasks の承認の依頼の返信に記載する

  @PW-SKILL-BREAKDOWN-005
  Rule: w-breakdown は、もし `pecot-github-ops.yml` の実行が開始されないなら、合計 3 回まで起動する

  @PW-SKILL-BREAKDOWN-006
  Rule: w-breakdown は、もし `pecot-github-ops.yml` の 3 回の実行がどれも開始されないなら、GitHub が実行を開始していないことを利用者に伝える

  @PW-SKILL-BREAKDOWN-007
  Rule: w-breakdown は、Issue のリポジトリに使用するボードのカードだけを追加・変更する
