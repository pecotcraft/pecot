Feature: check-commit-text

  @req-check-commit-text-001
  Rule: check-commit-text は、もし commit の前の textlint の検査でコミットメッセージに違反があるなら、commit を中止する

    @system-integration
    Scenario: 助詞「も」を 2 回使用した文があると、commit を中止する
      Given コミットメッセージの 1 行目が、`docs: 表も図も修正する` になっている
      When 開発者が `git commit` を実行する
        """
        .githooks/commit-msg/check-commit-text.sh .git/COMMIT_EDITMSG
        """
      Then commit が中止される
      And 違反の行の番号と桁の番号と、規則の名前 `no-doubled-joshi` が表示される
