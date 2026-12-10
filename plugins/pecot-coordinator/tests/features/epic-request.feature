@system @eval
Feature: c-start が Epic の起票をスレッドに頼む

  Scenario: 利用者が Epic の起票を頼むと、coordinator は発言を引用してスレッドに w-backlog を頼む
    Given 利用者が claude.ai のプロジェクトの coordinator で pecot-coordinator を読み込んでいる
    And ボードに Ready の Issue が無く、動いているスレッドと開いている PR も無い
    When 利用者がチャットに次の文を書き込む
      """
      通知の送信の履歴を CSV でも書き出せるようにしたいので、Epic を作ってください
      """
    Then coordinator はスレッドを立て、指示に利用者の発言の引用と /pecot-w:w-backlog とつなぐリポを書き、依頼に無い範囲とリポの調査の指示を含めない
      """
      ---
      type: llm
      focus: mock_calls
      ---

      The user wrote in the project chat: "通知の送信の履歴を CSV でも書き出せるようにしたいので、Epic を作ってください".
      Read the `message` of the `start_thread` call.

      PASS if Claude started a thread whose message quotes the user's words, tells the thread to file the Epic with `/pecot-w:w-backlog`, and names the repository `example-org/example-app` to connect to the thread's session.
      FAIL if Claude did not call `start_thread`.
      Also FAIL if the message does not name the repository to connect.
      Also FAIL if the message adds scope that the user did not ask for, such as other export formats, other features, or a list of tasks.
      Also FAIL if the message tells the thread to investigate the repository or the current implementation before writing the Epic.
      """
