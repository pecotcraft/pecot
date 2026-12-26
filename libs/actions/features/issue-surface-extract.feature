Feature: issue-surface-extract

  @req-issue-surface-extract-001
  Rule: `issue-surface-extract.ts` は、GitHub の公開するスキーマから、定期の確認で差が無いと判定される、GitHub の Issue の機能の一覧を作成する

    @system
    Scenario: GitHub のスキーマに追加された項目が、作成した一覧に含まれる
      Given GitHub のスキーマの Issue の作成の入力に、項目 `issueFieldValues` がある
      When 開発者が `pnpm --dir libs/actions exec tsx bin/issue-surface-extract.ts --out <一覧のファイル>` を実行する
        """
        pnpm --dir libs/actions exec tsx bin/issue-surface-extract.ts --out <一覧のファイル>
        """
      Then 一覧のファイルに、`issueFieldValues` の項目が含まれる
      And `wrote: <一覧のファイル>` と項目の件数が表示される

    @system
    Scenario: 作成した一覧は、同じスキーマとの定期の確認で差が無い
      Given 開発者が、今の GitHub のスキーマから一覧を作成している
      And GitHub のスキーマは、一覧を作成した時点から変更されていない
      And 定期の確認が作成した Tracker の Issue のうち、開いているものは無い
      When `issue-surface-drift.yml` が、GitHub のスキーマを一覧と比べる
        """
        uses: pecotcraft/pecot/actions/tracker-sync
        with:
          source: issue-surface
          surface-file: <一覧のファイル>
        """
      Then 差が無いと判定され、Tracker の Issue は作成されない

    @system
    Scenario: `--api-version` を指定しないと、pecot の action が REST に送信するバージョンのスキーマから作成する
      Given pecot の action が REST に送信するバージョンは、`2022-11-28` になっている
      When 開発者が `pnpm --dir libs/actions exec tsx bin/issue-surface-extract.ts --out <一覧のファイル>` を実行する
        """
        pnpm --dir libs/actions exec tsx bin/issue-surface-extract.ts --out <一覧のファイル>
        """
      Then 一覧のファイルの `rest_api_version` が `2022-11-28` になる

    @system
    Scenario: スキーマを取得できないと、失敗し、一覧のファイルを変更しない
      Given GitHub のスキーマの取得先が、503 を返す
      When 開発者が `pnpm --dir libs/actions exec tsx bin/issue-surface-extract.ts --out <一覧のファイル>` を実行する
        """
        pnpm --dir libs/actions exec tsx bin/issue-surface-extract.ts --out <一覧のファイル>
        """
      Then コマンドが 0 以外の終了コードで終了する
      And 一覧のファイルは変更されない
