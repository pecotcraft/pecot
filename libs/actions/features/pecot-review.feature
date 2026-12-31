Feature: pecot-review

  PR をレビューし、指摘を PR に投稿するワークフローです。PR を開いたときに実行されます。

  @system-integration @github @sandbox-main-pecot-review
  Scenario: pecot-review.yml を変える PR を作ると、レビューを飛ばし、Finish の step がコメント無しで成功する
    Given テスト環境のリポの main に、このブランチの pecot-review.yml をコミットする
    And pecot-review.yml を変えるブランチがある
    When 利用者が次のコマンドを実行する
      """
      gh api -X POST "repos/$CUJ_REPO/pulls" -f title="$CUJ_PREFIX pecot-review.yml を変える" -f head="$CUJ_BRANCH" -f base=main -f body="シナリオのテストの PR です。"
      """
    Then pecot-review.yml の実行が、pull_request の契機で動き、結論が success になる
    And pecot-review.yml の実行で、"Finish" の step が success になる
    And pecot-review.yml のレビューで、検証用の PR に ## Findings のコメントとレビューの停止のコメントが付かない

  @system-integration @github @sandbox-main-pecot-review
  Scenario: レビューの run を途中で取り消すと、上限の変数と合言葉を示す停止のコメントが 1 つ付く
    Given テスト環境のリポの main に、このブランチの pecot-review.yml をコミットする
    And 指摘の出る変更を載せたブランチがある
    When 利用者が次のコマンドを実行する
      """
      gh api -X POST "repos/$CUJ_REPO/pulls" -f title="$CUJ_PREFIX 平均の計算を足す" -f head="$CUJ_BRANCH" -f base=main -f body="シナリオのテストの PR です。" --jq .html_url && for i in $(seq 60); do id=$(gh run list -R "$CUJ_REPO" -w pecot-review.yml -b "$CUJ_BRANCH" -e pull_request -s in_progress -L 1 --json databaseId --jq ".[].databaseId"); [ -n "$id" ] && break; sleep 10; done && for i in $(seq 60); do gh run view "$id" -R "$CUJ_REPO" --json jobs --jq '.jobs[].steps[] | select(.name == "Review" and .status == "in_progress") | .name' | grep -q Review && break; sleep 5; done && sleep 5 && gh run cancel "$id" -R "$CUJ_REPO"
      """
    Then pecot-review.yml の実行が、pull_request の契機で動き、結論が cancelled になる
    And pecot-review.yml のレビューで、検証用の PR のレビューの停止のコメントが 1 つで、上限の変数と合言葉を含む

  @req-pecot-review-001
  Rule: `pecot-review.yml` は、PR が開かれるか、下書きの PR がレビュー可能になると、w-pr-review スキルで PR の差分をレビューする

    @system
    Scenario: acme/demo で PR #21 を開くと、`/pecot-w:w-pr-review acme/demo/21` を実行する
      Given acme/demo に、1 行目のバージョンが `review 14` の `pecot-review.yml` がある
      When 利用者が acme/demo のブランチから、下書きでない PR #21 を開く
        """
        {"event_name": "pull_request", "actor": "maintainer", "event": {"action": "opened", "repository": {"default_branch": "main", "name": "demo"}, "pull_request": {"number": 21, "draft": false, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "sha": "cccccccccccccccccccccccccccccccccccccccc", "repo": {"full_name": "acme/demo"}}}}}
        """
      Then `/pecot-w:w-pr-review acme/demo/21` が実行される
      And レビューの停止を知らせるコメントは、PR に投稿されない

    @system
    Scenario: 下書きの PR #21 をレビュー可能にすると、`/pecot-w:w-pr-review acme/demo/21` を実行する
      Given acme/demo に、1 行目のバージョンが `review 14` の `pecot-review.yml` がある
      And acme/demo に、下書きの PR #21 がある
      When 利用者が PR #21 を下書きからレビュー可能にする
        """
        {"event_name": "pull_request", "actor": "maintainer", "event": {"action": "ready_for_review", "repository": {"default_branch": "main", "name": "demo"}, "pull_request": {"number": 21, "draft": false, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "sha": "cccccccccccccccccccccccccccccccccccccccc", "repo": {"full_name": "acme/demo"}}}}}
        """
      Then `/pecot-w:w-pr-review acme/demo/21` が実行される

  @req-pecot-review-007
  Rule: `pecot-review.yml` は、コードを変更せずに、指摘を、該当の行へのコメントと指摘の一覧のコメントとして PR に投稿する

    @system-integration @github @sandbox-main-pecot-review
    Scenario: 自前の App の変数があるリポで PR を作ると、レビューが ## Findings のコメントを github-actions[bot] で付ける
      Given テスト環境のリポの main に、このブランチの pecot-review.yml をコミットする
      And テスト環境のリポに変数 PECOT_WORKFLOW_APP_CLIENT_ID がある
      And 指摘の出る変更を載せたブランチがある
      When 利用者が次のコマンドを実行する
        """
        gh api -X POST "repos/$CUJ_REPO/pulls" -f title="$CUJ_PREFIX 平均の計算を足す" -f head="$CUJ_BRANCH" -f base=main -f body="シナリオのテストの PR です。"
        """
      Then pecot-review.yml の実行が、pull_request の契機で動き、結論が success になる
      And pecot-review.yml のレビューで、検証用の PR に github-actions[bot] の ## Findings のコメントが付く

  @req-pecot-review-002
  Rule: PR が開かれたときや push されたとき、`pecot-review.yml` は fork のリポのブランチから開かれた PR と下書きの PR をレビューしない。変数 `PECOT_REVIEW_ALLOWED_BOTS` に名前の無い bot が開いた PR もレビューしない

    @component
    Scenario: fork のリポのブランチから PR を開いても、レビューの job は実行されない
      Given pecot-review.yml がある
      When 人が fork のリポのブランチから PR を開き、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "opened", "pull_request": {"draft": false, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "repo": {"full_name": "contributor/repo"}}}}}
        """
      Then review の job の if が偽になり、review の job は動かない

    @component
    Scenario: 下書きの PR を開いても、レビューの job は実行されない
      Given pecot-review.yml がある
      When 人が同じリポのブランチから下書きの PR を開き、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "opened", "pull_request": {"draft": true, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then review の job の if が偽になり、review の job は動かない

    @component
    Scenario: 変数に名前の無い bot が PR を開いても、レビューの job は実行されない
      Given pecot-review.yml があり、変数 PECOT_REVIEW_ALLOWED_BOTS に次の JSON が登録されている
        """
        ["dependabot[bot]"]
        """
      When renovate[bot] が同じリポのブランチから PR を開き、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "renovate[bot]", "event": {"action": "opened", "pull_request": {"draft": false, "user": {"type": "Bot", "login": "renovate[bot]"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then review の job の if が偽になり、review の job は動かない

    @component
    Scenario: 変数に名前のある bot が PR を開くと、レビューの job が実行される
      Given pecot-review.yml があり、変数 PECOT_REVIEW_ALLOWED_BOTS に次の JSON が登録されている
        """
        ["dependabot[bot]"]
        """
      When dependabot[bot] が同じリポのブランチから PR を開き、pull_request の契機で run が起こる
        """
        {"event_name": "pull_request", "repository": "owner/repo", "actor": "dependabot[bot]", "event": {"action": "opened", "pull_request": {"draft": false, "user": {"type": "Bot", "login": "dependabot[bot]"}, "head": {"ref": "feature/12", "repo": {"full_name": "owner/repo"}}}}}
        """
      Then review の job の if が真になり、review の job が動く

  @req-pecot-review-003
  Rule: 書き込みの権限を持つ人が PR に `@pecotbot review` とコメントすると、`pecot-review.yml` はその PR をもう一度レビューする。語句は、コメントの全体か、直後に半角の空白か改行が続く形で書く。語句は、変数 `PECOT_REVIEW_TRIGGER_PHRASE` で変えられる

    @system
    Scenario: 書き込みの権限を持つ人が `@pecotbot review` とコメントすると、コメントに eyes のリアクションが付き、PR がレビューされる
      Given 利用者のリポに、`pecot-review.yml` と、開いている PR がある
      When 書き込みの権限を持つ人が、その PR に `@pecotbot review` とコメントする
        """
        {"event_name": "issue_comment", "actor": "maintainer", "event": {"action": "created", "repository": {"default_branch": "main", "name": "demo"}, "issue": {"number": 21, "pull_request": {}}, "comment": {"id": 501, "body": "@pecotbot review", "created_at": "2026-01-01T01:00:00Z", "author_association": "MEMBER", "user": {"type": "User", "login": "maintainer"}}}}
        """
      Then そのコメントに eyes のリアクションが付く
      And w-pr-review スキルが、その PR を指定して実行される

    @system
    Scenario: 読み取りの権限だけを持つ collaborator が `@pecotbot review` とコメントしても、PR はレビューされない
      Given 利用者のリポに、`pecot-review.yml` と、開いている PR がある
      When 読み取りの権限だけを持つ collaborator が、その PR に `@pecotbot review` とコメントする
        """
        {"event_name": "issue_comment", "actor": "reader", "event": {"action": "created", "repository": {"default_branch": "main", "name": "demo"}, "issue": {"number": 21, "pull_request": {}}, "comment": {"id": 501, "body": "@pecotbot review", "created_at": "2026-01-01T01:00:00Z", "author_association": "COLLABORATOR", "user": {"type": "User", "login": "reader"}}}}
        """
      Then そのコメントに eyes のリアクションは付かない
      And w-pr-review スキルは実行されない

    @component
    Scenario: `@pecotbot review` の直後に空白を入れずに文字を続けると、レビューの job は実行されない
      Given pecot-review.yml がある
      When 書き込みの権限を持つ人が PR に `@pecotbot reviewed` とコメントし、issue_comment の契機で run が起こる
        """
        {"event_name": "issue_comment", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "created", "issue": {"number": 21, "pull_request": {}}, "comment": {"id": 501, "body": "@pecotbot reviewed", "author_association": "MEMBER", "user": {"type": "User", "login": "maintainer"}}}}
        """
      Then review の job の if が偽になり、review の job は動かない

    @component
    Scenario: 変数で語句を変えると、変えた語句のコメントでレビューの job が実行される
      Given pecot-review.yml があり、変数 PECOT_REVIEW_TRIGGER_PHRASE に @reviewbot を設定している
      When 書き込みの権限を持つ人が PR に `@reviewbot` とコメントし、issue_comment の契機で run が起こる
        """
        {"event_name": "issue_comment", "repository": "owner/repo", "actor": "maintainer", "event": {"action": "created", "issue": {"number": 21, "pull_request": {}}, "comment": {"id": 501, "body": "@reviewbot", "author_association": "MEMBER", "user": {"type": "User", "login": "maintainer"}}}}
        """
      Then review の job の if が真になり、review の job が動く

    @system-integration @github
    Scenario: 実物の GitHub の PR とコメントを確認すると、レビューする判定になり、コメントに eyes のリアクションが付く
      Given レビューの対象の PR と、その PR に投稿された `@pecotbot review` のコメントがある
      When 利用者が次のコマンドを実行する
        """
        bash -e "$CUJ_WORK/check-the-pr.sh" && bash -e "$CUJ_WORK/acknowledge-the-request.sh"
        """
      Then pecot-review.yml の PR の確認の結果が、レビューする判定になる
      And テスト環境のリポのコメントに、eyes のリアクションが付く

  @req-pecot-review-004
  Rule: `pecot-review.yml` は、bot の指摘の一覧と、レビューの停止を知らせるコメントのどちらも PR に無い間、PR のブランチに commit が push されると、PR をレビューする

    @system
    Scenario: bot の指摘の一覧がある PR に commit を push しても、PR はレビューされない
      Given 利用者のリポに、`pecot-review.yml` と、開いている PR がある
      And その PR に、bot が投稿した `## Findings` で始まる指摘の一覧のコメントがある
      When 利用者が、その PR のブランチに commit を push する
        """
        {"event_name": "pull_request", "actor": "maintainer", "event": {"action": "synchronize", "repository": {"default_branch": "main", "name": "demo"}, "pull_request": {"number": 21, "draft": false, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "sha": "cccccccccccccccccccccccccccccccccccccccc", "repo": {"full_name": "acme/demo"}}}}}
        """
      Then w-pr-review スキルは実行されない

    @system
    Scenario: 人が投稿した `## Findings` のコメントだけがある PR に commit を push すると、PR がレビューされる
      Given 利用者のリポに、`pecot-review.yml` と、開いている PR がある
      And その PR には、人が投稿した `## Findings` で始まるコメントだけがある
      When 利用者が、その PR のブランチに commit を push する
        """
        {"event_name": "pull_request", "actor": "maintainer", "event": {"action": "synchronize", "repository": {"default_branch": "main", "name": "demo"}, "pull_request": {"number": 21, "draft": false, "user": {"type": "User", "login": "maintainer"}, "head": {"ref": "feature/12", "sha": "cccccccccccccccccccccccccccccccccccccccc", "repo": {"full_name": "acme/demo"}}}}}
        """
      Then w-pr-review スキルが、その PR を指定して実行される

    @system
    Scenario: 指摘の一覧が無いことを知らせるコメントだけがある PR に commit を push すると、PR をもう一度レビューする
      Given PR に、「自動レビューが指摘の一覧を投稿せずに終了した」という bot のコメントだけがある
      When 開発者が、PR のブランチに commit を push する
      Then PR のレビューが、もう一度実行される

    @system-integration @github @sandbox-main-pecot-review
    Scenario: テスト環境のリポで、bot の指摘の一覧がある PR に commit を push すると、Review の step が skipped になる
      Given テスト環境のリポの main に、このブランチの pecot-review.yml をコミットする
      And レビューを起動せずに開いた PR があり、bot が投稿した指摘の一覧のコメントがある
      When 利用者が次のコマンドを実行する
        """
        gh api -X PUT "repos/$CUJ_REPO/contents/cuj/review-push.md" -f branch="$CUJ_BRANCH" -f message="cuj: 変更を追加する" -f content="$(printf "追加の変更です。" | base64)"
        """
      Then pecot-review.yml の実行が、pull_request の契機で動き、結論が success になる
      And pecot-review.yml の実行で、"Review" の step が skipped になる

  @req-pecot-review-005
  Rule: もう一度レビューさせるコメントを受けても、`pecot-review.yml` は閉じた PR・下書きの PR・fork のリポのブランチから開かれた PR をレビューしない。PR の先頭の commit の日時がコメントより後の PR もレビューしない

    @system
    Scenario: 閉じた PR に `@pecotbot review` とコメントしても、PR はレビューされない
      Given 利用者のリポに、`pecot-review.yml` と、閉じた PR がある
      When 書き込みの権限を持つ人が、その PR に `@pecotbot review` とコメントする
        """
        {"event_name": "issue_comment", "actor": "maintainer", "event": {"action": "created", "repository": {"default_branch": "main", "name": "demo"}, "issue": {"number": 21, "pull_request": {}}, "comment": {"id": 501, "body": "@pecotbot review", "created_at": "2026-01-01T01:00:00Z", "author_association": "MEMBER", "user": {"type": "User", "login": "maintainer"}}}}
        """
      Then w-pr-review スキルは実行されない

    @system
    Scenario: 下書きの PR に `@pecotbot review` とコメントしても、PR はレビューされない
      Given 利用者のリポに、`pecot-review.yml` と、開いている下書きの PR がある
      When 書き込みの権限を持つ人が、その PR に `@pecotbot review` とコメントする
        """
        {"event_name": "issue_comment", "actor": "maintainer", "event": {"action": "created", "repository": {"default_branch": "main", "name": "demo"}, "issue": {"number": 21, "pull_request": {}}, "comment": {"id": 501, "body": "@pecotbot review", "created_at": "2026-01-01T01:00:00Z", "author_association": "MEMBER", "user": {"type": "User", "login": "maintainer"}}}}
        """
      Then w-pr-review スキルは実行されない

    @system
    Scenario: fork のリポのブランチから開かれた PR に `@pecotbot review` とコメントしても、PR はレビューされない
      Given 利用者のリポに、`pecot-review.yml` と、fork のリポのブランチから開かれた PR がある
      When 書き込みの権限を持つ人が、その PR に `@pecotbot review` とコメントする
        """
        {"event_name": "issue_comment", "actor": "maintainer", "event": {"action": "created", "repository": {"default_branch": "main", "name": "demo"}, "issue": {"number": 21, "pull_request": {}}, "comment": {"id": 501, "body": "@pecotbot review", "created_at": "2026-01-01T01:00:00Z", "author_association": "MEMBER", "user": {"type": "User", "login": "maintainer"}}}}
        """
      Then w-pr-review スキルは実行されない

    @system
    Scenario: コメントより後の日時の commit が push された PR は、そのコメントではレビューされない
      Given 利用者のリポに、`pecot-review.yml` と、開いている PR がある
      And 書き込みの権限を持つ人が、その PR に `@pecotbot review` とコメントした
      When そのコメントによる `pecot-review.yml` の実行が PR を確認する前に、利用者がコメントより後の日時の commit を PR のブランチに push する
        """
        {"event_name": "issue_comment", "actor": "maintainer", "event": {"action": "created", "repository": {"default_branch": "main", "name": "demo"}, "issue": {"number": 21, "pull_request": {}}, "comment": {"id": 501, "body": "@pecotbot review", "created_at": "2026-01-01T01:00:00Z", "author_association": "MEMBER", "user": {"type": "User", "login": "maintainer"}}}}
        """
      Then そのコメントによる実行では、w-pr-review スキルは実行されない

  @req-pecot-review-006
  Rule: `pecot-review.yml` は、同じ PR のレビューを 1 つずつ順に実行し、待っているレビューを取り消さない
