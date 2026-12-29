Feature: check-text-push

  @req-check-text-push-001
  Rule: check-text-push は、もしブランチで変更した文書・コード・設定・`.feature` のうち、`.textlintignore` に無いファイルが文の規則に違反するなら、push を中止する

    @system-integration
    Scenario: 助詞「も」を 2 回使用した文書がブランチの commit にあると、push を中止する
      Given ブランチの commit に、`docs/guide.md` の追加がある
      And `docs/guide.md` に、助詞「も」を 2 回使用した文がある
      When 開発者が `git push` を実行する
        """
        .githooks/pre-push/check-text-push.sh
        """
      Then push が中止される
      And 違反の行の番号と桁の番号と、規則の名前 `no-doubled-joshi` が表示される
