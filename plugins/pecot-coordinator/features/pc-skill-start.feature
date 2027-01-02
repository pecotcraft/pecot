@system @eval
Feature: c-start

  Issue ごとにスレッドを作成し、作業を開始させるスキルです。Ready の Issue の作業を、プロジェクトで始めるときに使用します。

  @PC-SKILL-START-001
  Rule: c-start は、claude.ai のプロジェクトの coordinator として、ボードで Ready の Issue ごとに作業を始めるかを利用者に聞く。利用者が始めると答えた Issue の作業を、新しいスレッドで開始させる

    @PC-SKILL-START-001-001
    Scenario: 着手のカードに承認と断りを答えると、承認した Issue だけのスレッドを立て、断った Issue のボードの欄を変えない
      Given coordinator が、pecot-coordinator を読み込んでいる
      And プロジェクトに、リポジトリをつないでいる
      And チャットに、Ready の #11 と #12 の着手のカードがある
      And #12 のカードの答えが、「始めない」になっている
      When 利用者が、#11 のカードで「始める」を選ぶ
      Then #11 の作業を始めるスレッドが作成される
      And ほかのスレッドが作成されない
      And ボードの内容が変わらない
      And coordinator が今のボードを確認した後に、スレッドが作成される

  @PC-SKILL-START-002
  Rule: c-start は、ブランチ・開いた PR・作業中のスレッド・投稿済みの着手のカードのどれも無い Ready の Issue にだけ、着手のカードを投稿する

  @PC-SKILL-START-003
  Rule: c-start は、スレッドが計画の承認を待っている Issue について、計画のコメントへのリンクを持つ「プランが届いています」の見出しと承認のカードを、チャットに表示する

  @PC-SKILL-START-004
  Rule: c-start は、利用者が Issue の起票を依頼すると、起票するスレッドを開始する

  @PC-SKILL-START-005
  Rule: c-start は、利用者が名前を挙げた Epic ごとに、w-breakdown で分解するスレッドを 1 つだけ開始する

  @PC-SKILL-START-006
  Rule: c-start は、Issue の無い作業を依頼されると、作業の大小に関係なく、w-ready を実行するスレッドを作成する
