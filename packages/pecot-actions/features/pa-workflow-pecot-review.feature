Feature: pecot-review

  PR をレビューし、指摘を PR に投稿するワークフローです。PR を開いたときに実行されます。

  @PA-WORKFLOW-PECOT_REVIEW-001
  Rule: `pecot-review.yml` は、PR が開かれるか、下書きの PR がレビュー可能になると、w-pr-review スキルで PR の差分をレビューする

    @system @PA-WORKFLOW-PECOT_REVIEW-001-001
    Scenario: PR を作成すると、w-pr-review スキルが、その PR を指定して実行される
      Given 利用者のリポに、自動レビューのワークフローがある
      When 利用者が、PR を作成する
      Then w-pr-review スキルが、その PR を指定して実行される
      And レビューの停止を知らせるコメントは、PR に投稿されない

    @system @PA-WORKFLOW-PECOT_REVIEW-001-002
    Scenario: 下書きの PR をレビュー可能にすると、w-pr-review スキルが、その PR を指定して実行される
      Given 利用者のリポに、自動レビューのワークフローがある
      And 下書きの PR がある
      When 利用者が、その PR をレビュー可能にする
      Then w-pr-review スキルが、その PR を指定して実行される

    @system @PA-WORKFLOW-PECOT_REVIEW-001-003
    Scenario: Claude の GitHub App をインストールしていないリポで PR を作成すると、w-pr-review スキルが、その PR を指定して実行される
      Given 利用者のリポに、自動レビューのワークフローがある
      And 利用者のリポに、Claude の GitHub App がインストールされていない
      When 利用者が、PR を作成する
      Then w-pr-review スキルが、その PR を指定して実行される

    @system-integration @github @sandbox-main-pecot-review @PA-WORKFLOW-PECOT_REVIEW-001-004
    Scenario: 自動レビューのワークフローを変更する PR を作成すると、その PR に指摘の一覧が投稿される
      Given 利用者のリポに、自動レビューのワークフローがある
      And 自動レビューのワークフローを変更するブランチがある
      When 利用者が、PR を作成する
      Then PR に、指摘の一覧のコメントが投稿される

  @PA-WORKFLOW-PECOT_REVIEW-007
  Rule: `pecot-review.yml` は、コードを変更せずに、指摘を、該当の行へのコメントと指摘の一覧のコメントとして PR に投稿する

    @system-integration @github @sandbox-main-pecot-review @PA-WORKFLOW-PECOT_REVIEW-007-001
    Scenario: GitHub App の設定が登録されていても、PR を作成すると、指摘の一覧のコメントが `github-actions[bot]` で投稿される
      Given 利用者のリポに、自動レビューのワークフローがある
      And GitHub App の設定が登録されている
      And 指摘の対象になる変更のあるブランチがある
      When 利用者が、PR を作成する
      Then ワークフローの実行は成功する
      And PR に、指摘の一覧のコメントが `github-actions[bot]` で投稿される

    @system-integration @github @sandbox-main-pecot-review @PA-WORKFLOW-PECOT_REVIEW-007-002
    Scenario: 平均の計算に誤りがある PR を作成すると、行へのコメントの投稿者が `github-actions[bot]` になる
      Given 利用者のリポに、自動レビューのワークフローがある
      And 平均の計算に誤りのあるブランチがある
      When 利用者が、PR を作成する
      Then 誤りのある行に、`github-actions[bot]` のコメントが投稿される

  @PA-WORKFLOW-PECOT_REVIEW-008
  Rule: `pecot-review.yml` は、もし Claude Code の準備に失敗したなら、もう一度レビューさせる方法を PR にコメントする

    @system @PA-WORKFLOW-PECOT_REVIEW-008-001
    Scenario: Claude Code の準備に失敗すると、`@pecotbot review` とコメントする方法を PR にコメントする
      Given 利用者のリポに、自動レビューのワークフローがある
      And Claude Code の準備が、GitHub Actions の実行環境で失敗する
      When 利用者が、PR を作成する
      Then PR に、レビューの停止を知らせるコメントが投稿される
      And そのコメントに、`@pecotbot review` とコメントする方法が表示される
      And そのコメントに、Claude の GitHub App をインストールする案内は表示されない

  @PA-WORKFLOW-PECOT_REVIEW-002
  Rule: PR が開かれたときや push されたとき、`pecot-review.yml` は fork のリポのブランチから開かれた PR と下書きの PR をレビューしない。変数 `PECOT_REVIEW_ALLOWED_BOTS` に名前の無い bot が開いた PR もレビューしない

    @component @PA-WORKFLOW-PECOT_REVIEW-002-001
    Scenario: fork のリポのブランチから PR を作成しても、PR はレビューされない
      Given 利用者のリポに、自動レビューのワークフローがある
      When 外部の人が、fork のリポから PR を作成する
      Then PR はレビューされない

    @component @PA-WORKFLOW-PECOT_REVIEW-002-002
    Scenario: 下書きの PR を作成しても、PR はレビューされない
      Given 利用者のリポに、自動レビューのワークフローがある
      When 利用者が、下書きの PR を作成する
      Then PR はレビューされない

    @component @PA-WORKFLOW-PECOT_REVIEW-002-003
    Scenario: `PECOT_REVIEW_ALLOWED_BOTS` に名前の無い bot が PR を作成しても、PR はレビューされない
      Given 利用者のリポに、自動レビューのワークフローがある
      And 変数 `PECOT_REVIEW_ALLOWED_BOTS` に、`dependabot[bot]` だけが登録されている
      When Renovate が、PR を作成する
      Then PR はレビューされない

    @component @PA-WORKFLOW-PECOT_REVIEW-002-004
    Scenario: `PECOT_REVIEW_ALLOWED_BOTS` に名前のある bot が PR を作成すると、PR がレビューされる
      Given 利用者のリポに、自動レビューのワークフローがある
      And 変数 `PECOT_REVIEW_ALLOWED_BOTS` に、`dependabot[bot]` だけが登録されている
      When Dependabot が、PR を作成する
      Then PR がレビューされる

  @PA-WORKFLOW-PECOT_REVIEW-003
  Rule: 書き込みの権限を持つ人が PR に `@pecotbot review` とコメントすると、`pecot-review.yml` はその PR をもう一度レビューする。語句は、コメントの全体か、直後に半角の空白か改行が続く形で書く。語句は、変数 `PECOT_REVIEW_TRIGGER_PHRASE` で変えられる

    @system @PA-WORKFLOW-PECOT_REVIEW-003-001
    Scenario: 書き込みの権限を持つ人が `@pecotbot review` とコメントすると、コメントに eyes のリアクションが付き、PR がレビューされる
      Given 利用者のリポに、自動レビューのワークフローがある
      And 開いている PR がある
      When 書き込みの権限を持つ人が、その PR に `@pecotbot review` とコメントする
      Then そのコメントに、eyes のリアクションが付く
      And PR がレビューされる

    @system @PA-WORKFLOW-PECOT_REVIEW-003-002
    Scenario: 読み取りの権限だけを持つ人が `@pecotbot review` とコメントしても、PR はレビューされない
      Given 利用者のリポに、自動レビューのワークフローがある
      And 開いている PR がある
      When 読み取りの権限だけを持つ人が、その PR に `@pecotbot review` とコメントする
      Then そのコメントに、eyes のリアクションは付かない
      And PR はレビューされない

    @component @PA-WORKFLOW-PECOT_REVIEW-003-003
    Scenario: `@pecotbot review` の直後に空白を入れずに文字を続けると、PR はレビューされない
      Given 利用者のリポに、自動レビューのワークフローがある
      And 開いている PR がある
      When 書き込みの権限を持つ人が、その PR に `@pecotbot reviewed` とコメントする
      Then PR はレビューされない

    @component @PA-WORKFLOW-PECOT_REVIEW-003-004
    Scenario: `PECOT_REVIEW_TRIGGER_PHRASE` で語句を変更すると、変更した語句のコメントで PR がレビューされる
      Given 利用者のリポに、自動レビューのワークフローがある
      And 変数 `PECOT_REVIEW_TRIGGER_PHRASE` に、`@reviewbot` が登録されている
      And 開いている PR がある
      When 書き込みの権限を持つ人が、その PR に `@reviewbot` とコメントする
      Then PR がレビューされる

    @system-integration @github @PA-WORKFLOW-PECOT_REVIEW-003-005
    Scenario: 開いている PR に `@pecotbot review` とコメントすると、コメントに eyes のリアクションが付き、PR はレビューの対象になる
      Given 開いている PR がある
      When 書き込みの権限を持つ人が、その PR に `@pecotbot review` とコメントする
      Then PR はレビューの対象になる
      And そのコメントに、eyes のリアクションが付く

  @PA-WORKFLOW-PECOT_REVIEW-004
  Rule: `pecot-review.yml` は、bot の指摘の一覧と、レビューの停止を知らせるコメントのどちらも PR に無い間、PR のブランチに commit が push されると、PR をレビューする

    @system @PA-WORKFLOW-PECOT_REVIEW-004-001
    Scenario: bot の指摘の一覧がある PR に commit を push しても、PR はレビューされない
      Given 利用者のリポに、自動レビューのワークフローがある
      And 開いている PR がある
      And その PR に、bot の投稿した指摘の一覧のコメントがある
      When 利用者が、その PR のブランチに commit を push する
      Then PR はレビューされない

    @system @PA-WORKFLOW-PECOT_REVIEW-004-002
    Scenario: 人の指摘の一覧だけがある PR に commit を push すると、PR がレビューされる
      Given 利用者のリポに、自動レビューのワークフローがある
      And 開いている PR がある
      And その PR に、人の投稿した指摘の一覧のコメントだけがある
      When 利用者が、その PR のブランチに commit を push する
      Then PR がレビューされる

    @system @PA-WORKFLOW-PECOT_REVIEW-004-003
    Scenario: 指摘の一覧が無いことを知らせるコメントだけがある PR に commit を push すると、PR をもう一度レビューする
      Given PR に、「自動レビューが指摘の一覧を投稿せずに終了しました」という bot のコメントだけがある
      When 開発者が、PR のブランチに commit を push する
      Then PR のレビューが、もう一度実行される

    @system-integration @github @sandbox-main-pecot-review @PA-WORKFLOW-PECOT_REVIEW-004-004
    Scenario: bot の指摘の一覧がある PR に commit を push すると、PR はレビューされずに、ワークフローの実行が成功する
      Given 利用者のリポに、自動レビューのワークフローがある
      And 開いている PR がある
      And その PR に、bot の投稿した指摘の一覧のコメントがある
      When 利用者が、その PR のブランチに commit を push する
      Then ワークフローの実行は成功する
      And PR はレビューされない

  @PA-WORKFLOW-PECOT_REVIEW-005
  Rule: もう一度レビューさせるコメントを受けても、`pecot-review.yml` は閉じた PR・下書きの PR・fork のリポのブランチから開かれた PR をレビューしない。PR の先頭の commit の日時がコメントより後の PR もレビューしない

    @system @PA-WORKFLOW-PECOT_REVIEW-005-001
    Scenario: 閉じた PR に `@pecotbot review` とコメントしても、PR はレビューされない
      Given 利用者のリポに、自動レビューのワークフローがある
      And 閉じた PR がある
      When 書き込みの権限を持つ人が、その PR に `@pecotbot review` とコメントする
      Then PR はレビューされない

    @system @PA-WORKFLOW-PECOT_REVIEW-005-002
    Scenario: 下書きの PR に `@pecotbot review` とコメントしても、PR はレビューされない
      Given 利用者のリポに、自動レビューのワークフローがある
      And 下書きの PR がある
      When 書き込みの権限を持つ人が、その PR に `@pecotbot review` とコメントする
      Then PR はレビューされない

    @system @PA-WORKFLOW-PECOT_REVIEW-005-003
    Scenario: fork の PR に `@pecotbot review` とコメントしても、PR はレビューされない
      Given 利用者のリポに、自動レビューのワークフローがある
      And fork のリポのブランチの PR がある
      When 書き込みの権限を持つ人が、その PR に `@pecotbot review` とコメントする
      Then PR はレビューされない

    @system @PA-WORKFLOW-PECOT_REVIEW-005-004
    Scenario: コメントの後に commit を push すると、そのコメントでは PR はレビューされない
      Given 利用者のリポに、自動レビューのワークフローがある
      And 開いている PR がある
      And 書き込みの権限を持つ人が、その PR に `@pecotbot review` とコメントした
      When 利用者が、レビューが開始される前に、その PR のブランチに commit を push する
      Then PR はレビューされない

  @PA-WORKFLOW-PECOT_REVIEW-006
  Rule: `pecot-review.yml` は、同じ PR のレビューを 1 つずつ順に実行し、待っているレビューを取り消さない

  @PA-WORKFLOW-PECOT_REVIEW-009
  Rule: pecot-review.yml は、もし GitHub がレビューの前の要求にレート制限エラーを返したなら、レビューを開始せずに、失敗として終了する

    @system @PA-WORKFLOW-PECOT_REVIEW-009-001
    Scenario: GitHub が PR の取得に「You have exceeded a secondary rate limit」のエラーを返すと、レビューを開始せず、PR にもコメントせずに終了する
      Given 書き込みの権限を持つ人が、PR に `@pecotbot review` とコメントした
      And GitHub が、PR の取得を「You have exceeded a secondary rate limit」のエラーで拒否する
      When GitHub が、自動レビューのワークフローを開始する
      Then GitHub が、PR の取得の要求の後に、ほかの要求を受信しない
      And ワークフローの実行は失敗する

  @PA-WORKFLOW-PECOT_REVIEW-010
  Rule: pecot-review.yml は、もし GitHub がレビューの途中でレート制限エラーを返したなら、PR へのコメントを投稿せずに、失敗として終了する

    @system @PA-WORKFLOW-PECOT_REVIEW-010-001
    Scenario: レビューの途中で GitHub が PR の差分の取得に「API rate limit exceeded」のエラーを返すと、停止のコメントを投稿せずに、ワークフローの実行は失敗する
      Given PR の自動レビューが実行されている
      And GitHub が、PR の差分の取得を「API rate limit exceeded」のエラーで拒否する
      When 自動レビューが終了する
      Then PR に、レビューの停止のコメントが表示されない
      And ワークフローの実行は失敗する

  @PA-WORKFLOW-PECOT_REVIEW-011
  Rule: pecot-review.yml は、もし GitHub がレビューの前の情報の取得に一時的なエラーを返したなら、同じ要求を最大 3 回再送する

    @system @PA-WORKFLOW-PECOT_REVIEW-011-001
    Scenario: GitHub が PR の取得に 502 のエラーを 1 回返すと、取得の要求を再送し、レビューを開始する
      Given 書き込みの権限を持つ人が、PR に `@pecotbot review` とコメントした
      And GitHub が、PR の 1 回目の取得にだけ、502 のエラーを返す
      When GitHub が、自動レビューのワークフローを開始する
      Then PR のレビューが開始される

  @PA-WORKFLOW-PECOT_REVIEW-012
  Rule: `pecot-review.yml` は、もし実行中のレビューが取り消されたなら、レビューの停止を PR にコメントする

    @system-integration @github @sandbox-main-pecot-review @PA-WORKFLOW-PECOT_REVIEW-012-001
    Scenario: 実行中のレビューを取り消すと、レビューの停止を知らせるコメントが 1 つだけ投稿される
      Given 利用者のリポに、自動レビューのワークフローがある
      And 指摘の対象になる変更のあるブランチがある
      And 利用者が、PR を作成した
      When 利用者が、実行中のレビューを取り消す
      Then レビューは取り消される
      And PR に、レビューの停止を知らせるコメントが 1 つだけ投稿される
      And そのコメントに、上限を変更する変数の名前と、もう一度レビューさせる語句が含まれる
