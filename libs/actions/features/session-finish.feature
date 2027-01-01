Feature: session finish

  マージされた PR の Issue を閉じ、後続の Issue をボードで移動する action です。PR がマージされたときに、pecot-board-sync.yml が使用します。

  @req-session-finish-001
  Rule: session-finish は、もし GitHub がレート制限エラーを返したなら、残りの要求を送信せず、step を失敗にする

    @system @scenario-session-finish-001
    Scenario: GitHub が #12 を閉じる要求に「You have exceeded a secondary rate limit」のエラーを返すと、#14 を閉じる要求を送信せずに、step は失敗する
      Given 利用者のリポに、ボードの同期のワークフローがある
      And 既定のブランチでないブランチへの PR がある
      And その PR の本文に、#12 と #14 を閉じるキーワードがある
      And Issue #12 と #14 が開いている
      And GitHub が、#12 を閉じる要求を「You have exceeded a secondary rate limit」のエラーで拒否する
      When 利用者が、その PR をマージする
      Then GitHub が、#12 を閉じる要求の後に、ほかの要求を受信しない
      And #12 と #14 は開いたまま残る
      And session-finish の step は失敗する

  @req-session-finish-002
  Rule: session-finish は、もしレート制限が原因で要求の送信を停止したなら、停止の原因と、再実行できる時刻をログに出力する

    @system @scenario-session-finish-002
    Scenario: Issue を閉じる要求へのエラーの応答が 120 秒の待機を指示すると、再実行できる時刻と、job の再実行の案内を出力する
      Given 利用者のリポに、ボードの同期のワークフローがある
      And 既定のブランチでないブランチへの PR がある
      And その PR の本文に、#12 を閉じるキーワードがある
      And Issue #12 が開いている
      And GitHub が、#12 を閉じる要求を「You have exceeded a secondary rate limit」のエラーで拒否する
      And エラーの応答が、120 秒の待機を指示している
      When 利用者が、その PR をマージする
      Then ログに、`error: GitHub API rate limit reached` から始まる行が出力される
      And その行に、`re-run this job after` が含まれる
      And その行の時刻が、エラーを受信した時刻の 120 秒後になる
