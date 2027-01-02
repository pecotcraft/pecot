Feature: Call GitHub API

  `GitHubClient`

  GitHub の API を呼び出すクラスです。pecot-workflow のツールと pecot-actions の action が、GitHub の Issue や PR を読み書きするときに使用します。

  @WORKFLOW_CORE-LIBRARY-GITHUB_CLIENT-001
  Rule: workflow-core は、もし GitHub の API の要求が失敗したなら、認証の失敗・対象が無い・レート制限・そのほかの API の失敗を区別して返す

    @component-integration @WORKFLOW_CORE-LIBRARY-GITHUB_CLIENT-001-001
    Scenario Outline: GitHub が「<GitHub の応答>」と応答すると、「<失敗の種別>」を返す
      Given GitHub が、「<GitHub の応答>」と応答する
      When ツールが、GitHub からブランチを読み取る
      Then 失敗の種別が「<失敗の種別>」になる

      Examples:
        | GitHub の応答                                | 失敗の種別           |
        | トークンが正しくない                         | 認証の失敗           |
        | 対象が見つからない                           | 対象が無い           |
        | 要求が多すぎる                               | レート制限           |
        | API の利用の上限を超えたので、許可しない     | レート制限           |
        | トークンの権限が足りないので、許可しない     | そのほかの API の失敗 |
        | GitHub のサーバでエラーが発生した            | そのほかの API の失敗 |

    @component-integration @WORKFLOW_CORE-LIBRARY-GITHUB_CLIENT-001-002
    Scenario: GitHub のエラーメッセージに 401 の数字が含まれていても、認証の失敗にしない
      Given GitHub が、エラーの種類を示さずに、401 の数字を含むエラーメッセージを返す
      When ツールが、GitHub から Issue を読み取る
      Then 失敗の種別が「そのほかの API の失敗」になる

    @component-integration @WORKFLOW_CORE-LIBRARY-GITHUB_CLIENT-001-003
    Scenario: 短い時間に Issue を読み取りすぎて GitHub に拒否されると、「レート制限」を返す
      Given GitHub が、「短い時間の要求が多すぎるので、許可しない」と応答する
      When ツールが、GitHub から Issue を読み取る
      Then 失敗の種別が「レート制限」になる
