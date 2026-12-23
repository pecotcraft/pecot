Feature: japanese-writing
  開発者は、エージェントが作成する日本語の文書を、その分野の文書で使用されている語で読みたい

  @req-japanese-writing-001
  Rule: 要件を記述するときは、IPA の「機能要件の合意形成ガイド」にある用語を使用する

  @req-japanese-writing-002
  Rule: 項目名が IPA の「機能要件の合意形成ガイド」にある用語であれば、項目名の確認でエラーにならない

    @component-integration
    Scenario: 見出しがガイドにある用語であれば、エラーにならない
      Given 文書に、見出しの「取消処理」と「帳票」がある
      When 利用者が次のコマンドを実行する
        """
        pnpm exec textlint --ignore-path /dev/null <文書>
        """
      Then heading-terms の報告が無い
