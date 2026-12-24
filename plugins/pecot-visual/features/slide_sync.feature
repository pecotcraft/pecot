Feature: slide_sync

  @req-slide_sync-001
  Rule: slide_sync は、slides.md の YAML の誤りで theme を読み取れないと、ファイルを変更せずに slides.md の修正を案内する

    @component-integration
    Scenario: slides.md のタイトルの引用符を閉じていないと、利用者のレイアウトを削除せずに、修正を案内する
      Given Slidev のプロジェクト `/work/talk` の `layouts/` に、利用者の作成したレイアウトがある
      And `slides.md` で、`theme` の前の行に、引用符を閉じずに `title: "売上の報告` と記述している
      When エージェントが `slide_sync` を次の入力で呼び出す
        """
        {"dir": "/work/talk", "theme": "file:/work/theme"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-unreadable` になる
      And 結果の `detail` に、`slides.md` の修正が記載される
      And `/work/talk` のファイルは、呼び出しの前と同じ内容になる
