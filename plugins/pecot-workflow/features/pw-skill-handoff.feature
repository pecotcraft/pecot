@system @eval
Feature: w-handoff

  マージされた PR の変更の内容を、Epic と後続の Issue に記録するスキルです。PR がマージされたときに、GitHub Actions のワークフローが使用します。

  @PW-SKILL-HANDOFF-001
  Rule: PR がマージされると、w-handoff は、PR の変更と計画との違いを、PR がクローズする Issue の親 Epic にコメントで記載する。また、その変更の影響を受ける後続の Issue に、PR がマージされたことをコメントで知らせる

    @PW-SKILL-HANDOFF-001-001
    Scenario: 引き継ぎのワークフローが起動すると、計画との違いを Epic に書き、変更の影響を受ける後続の Issue にだけ知らせる
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 作業ディレクトリに、リポジトリの clone がある
      And 通知の履歴を CSV で書き出す PR が、マージされている
      And PR に、計画にある期間の絞り込みが無い
      And PR に、計画に無いキャッシュの追加がある
      And Epic に、CSV の書き出しの結果を使用する #15 がある
      And Epic に、CSV の書き出しと関係の無い #16 がある
      When 引き継ぎのワークフローが、PR の引き継ぎを開始する
      Then Epic に、期間の絞り込みが無いことと、キャッシュの追加を伝えるコメントが投稿される
      And #15 に、PR の変更と作業への影響を伝えるコメントが投稿される
      And #16 に、コメントが投稿されない
      And PR の内容の確認の後に、コメントが投稿される

  @PW-SKILL-HANDOFF-002
  Rule: w-handoff は、head ブランチの名前の末尾の `/<番号>` が指す Issue を、PR がクローズする Issue として扱う。PR の本文の `Closes #N` などのクローズキーワードが指す Issue も、同じように扱う。どちらも、PR と同じリポジトリの Issue に限る

  @PW-SKILL-HANDOFF-003
  Rule: 1 つの PR が同じ Epic の下の Issue を 2 件以上クローズするときは、w-handoff は、その Epic に投稿するコメントを 1 件にする

  @PW-SKILL-HANDOFF-004
  Rule: Issue に計画のコメントが 2 件以上あるときは、w-handoff は、最も新しい計画のコメントと PR の変更を照合する

  @PW-SKILL-HANDOFF-005
  Rule: w-handoff は、親 Epic のオープンのサブタスクのうち、PR の変更の影響を受ける Issue のすべてに、PR がマージされたことをコメントで知らせる。PR がクローズする Issue を前提に設定しているかと、本文に `specs/` のパスがあるかは問わない
