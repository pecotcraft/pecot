Feature: 外部インタフェース

  @req-pecot-tools-external-interface-001
  Rule: pecot-tools は、SSO のサインインのツールと、許可した AWS の操作のツールを、MCP のクライアントに公開する

    @system @scenario-pecot-tools-external-interface-001
    Scenario: クライアントがサーバに接続すると、サーバの名前と、プラグインと同じバージョンを返す
      Given クライアントに、pecot-tools のサーバが登録されている
      When クライアントが、サーバに接続する
      Then サーバの名前が pecot-tools で、バージョンがプラグインと同じになる
      Then 接続のエラーが報告されない

    @system @scenario-pecot-tools-external-interface-002
    Scenario: ツールの一覧を取得すると、ログインの開始・ログインの状態・許可した AWS の操作の順に返す
      Given クライアントが、pecot-tools に接続している
      When クライアントが、公開されているツールの一覧を取得する
      Then ツールが、ログインの開始・ログインの状態・許可した AWS の操作の順に並ぶ

    @system @scenario-pecot-tools-external-interface-003
    Scenario: パッケージマネージャが作成したリンクから、ほかのディレクトリでサーバを起動しても応答する
      Given 利用者の環境に、パッケージマネージャが作成した、サーバへのリンクがある
      When クライアントが、pecot-tools の外のディレクトリで、リンクからサーバを起動して接続する
      Then サーバの名前が pecot-tools で、バージョンがプラグインと同じになる

    @system @scenario-pecot-tools-external-interface-004
    Scenario: 不要な引数を付けた登録からサーバを起動しても、公開しているすべてのツールを返す
      Given クライアントに、不要な引数を付けた、pecot-tools のサーバが登録されている
      When クライアントが、公開されているツールの一覧を取得する
      Then 公開しているすべてのツールが返る

  @req-pecot-tools-external-interface-002
  Rule: pecot-tools は、新旧 2 つの protocolVersion のクライアントに応答する

    @system @scenario-pecot-tools-external-interface-005
    Scenario: プロトコルのバージョンを 2026-07-28 に固定して接続すると、ツールの一覧とアカウントの情報を取得できる
      Given クライアントが、プロトコルのバージョンを 2026-07-28 に固定している
      When クライアントが、公開されているツールの一覧を取得する
      When エージェントが、リージョン ap-northeast-1 を指定して、アカウントを確認する
      Then 接続のプロトコルのバージョンが、2026-07-28 になる
      Then サーバの名前が pecot-tools で、バージョンがプラグインと同じになる
      Then 公開しているすべてのツールが返る
      Then アカウント 123456789012 の情報が返る

    @system @scenario-pecot-tools-external-interface-006
    Scenario: 対応するバージョンの問い合わせの後に 2025-11-25 で接続しても応答し、アカウントの情報を取得できる
      Given サーバが、クライアントからの対応するバージョンの問い合わせに応答している
      When クライアントが、同じ通信路で、プロトコルのバージョン 2025-11-25 の接続を開始し、アカウントを確認する
      Then サーバの名前が pecot-tools で、プロトコルのバージョン 2025-11-25 の接続になる
      Then アカウント 123456789012 の情報が返る
      Then クライアントが接続を閉じると、サーバが正常に終了する

  @req-pecot-tools-external-interface-003
  Rule: pecot-tools は、標準出力に JSON-RPC のメッセージだけを出力する

    @system @scenario-pecot-tools-external-interface-007
    Scenario: ツールの一覧を返して終了するまで、標準出力は JSON-RPC のメッセージだけになる
      Given pecot-tools のサーバが起動している
      When クライアントが、サーバに接続してツールの一覧を取得し、接続を閉じる
      Then 標準出力のすべての行が、JSON-RPC のメッセージになる
      Then サーバが正常に終了する

    @system @scenario-pecot-tools-external-interface-008
    Scenario: JSON-RPC の形式に違反するメッセージを受信しても、標準出力は JSON-RPC のメッセージだけになる
      Given サーバが、クライアントの接続に応答している
      When クライアントが、形式に違反するメッセージと、公開されていないツールの呼び出しを送信し、接続を閉じる
      Then 標準出力のすべての行が、JSON-RPC のメッセージになる
      Then 公開されていないツールの呼び出しが、JSON-RPC のエラーになる
      Then 標準エラー出力に、形式に違反するメッセージの診断が 1 件だけ出力される
      Then サーバが正常に終了する

    @system @scenario-pecot-tools-external-interface-009
    Scenario: 承認待ちのログインがあるサーバを停止しても、標準出力は JSON-RPC のメッセージだけになる
      Given エージェントの開始したログインが、利用者の承認を待っている
      When クライアントが、サーバを停止する
      Then 標準出力のすべての行が、JSON-RPC のメッセージになる

  @req-pecot-tools-external-interface-004
  Rule: pecot-tools は、公開していないツール名の呼び出しを拒否する

    @component-integration @scenario-pecot-tools-external-interface-010
    Scenario: 許可していない EC2 の操作と、公開していない SSO のログアウトを呼び出すと、どちらも拒否する
      Given エージェントが、pecot-tools に接続している
      When エージェントが、EC2 のインスタンスの削除と、SSO のログアウトを、1 つずつ呼び出す
      Then どの操作も、公開されていないツールのエラーになる
      Then AWS に要求が送信されない

  @req-pecot-tools-external-interface-005
  Rule: pecot-tools は、inputSchema に違反する入力を拒否する

    @component-integration @scenario-pecot-tools-external-interface-011
    Scenario: 空白を含むプロファイルか、AWS に無い形のリージョン tokyo を指定すると、違反した項目を伝えるエラーになる
      Given エージェントが、pecot-tools に接続している
      When エージェントが、空白を含むプロファイルとリージョン tokyo を、1 つずつ指定して、アカウントを確認する
      Then 1 つ目の操作が、プロファイルの入力の形式の違反を伝えるエラーになる
      Then 2 つ目の操作が、リージョンの入力の形式の違反を伝えるエラーになる
      Then AWS に要求が送信されない

    @component-integration @scenario-pecot-tools-external-interface-012
    Scenario: 0 件の関数・10,001 件のログ・名前の無い関数・未対応の並び順を指定すると、入力の形式の違反を伝える
      Given エージェントが、pecot-tools に接続している
      When エージェントが、0 件の関数・10,001 件のログ・名前の無い関数・未対応の順のログストリームを、1 つずつ取得する
      Then どの操作も、入力の形式の違反を伝えるエラーになる
      Then AWS に要求が送信されない

    @component-integration @scenario-pecot-tools-external-interface-013
    Scenario: 絞り込みの条件に定義されていない項目があると、入力の形式の違反を伝えるエラーになる
      Given エージェントが、pecot-tools に接続している
      When エージェントが、定義されていない項目のある条件で、インスタンス・メトリクスの統計・イメージを、1 つずつ取得する
      Then どの操作も、入力の形式の違反を伝えるエラーになる
      Then AWS に要求が送信されない

  @req-pecot-tools-external-interface-006
  Rule: pecot-tools は、書式に違反する値を拒否する

    @component-integration @scenario-pecot-tools-external-interface-014
    Scenario: タイムゾーンの無い日時か、S3 の URI でないバケットの場所を指定すると、入力の誤りを伝えるエラーになる
      Given エージェントが、pecot-tools に接続している
      When エージェントが、タイムゾーンの無い日時の統計とイベント、S3 の URI でない場所の一覧を、1 つずつ取得する
      Then どの操作も、入力の誤りを伝えるエラーになる
      Then AWS に要求が送信されない

    @component-integration @scenario-pecot-tools-external-interface-015
    Scenario: インスタンスの名前 web-server を ID として指定すると、入力の誤りを伝えるエラーになる
      Given エージェントが、pecot-tools に接続している
      When エージェントが、名前 web-server を ID として指定して、インスタンスの情報を取得する
      Then 入力の誤りを伝えるエラーになる
      Then AWS に要求が送信されない

    @component-integration @scenario-pecot-tools-external-interface-016
    Scenario: イベントソースの ARN の代わりにキューの名前 order-events を指定すると、入力の誤りを伝えるエラーになる
      Given エージェントが、pecot-tools に接続している
      When エージェントが、ARN の代わりにキューの名前 order-events を指定して、イベントソースの一覧を取得する
      Then 入力の誤りを伝えるエラーになる
      Then AWS に要求が送信されない

    @component-integration @scenario-pecot-tools-external-interface-017
    Scenario: 暗号化されない通信の URL でキュー order-events を指定すると、入力の誤りを伝えるエラーになる
      Given エージェントが、pecot-tools に接続している
      When エージェントが、暗号化されない通信の URL で、キュー order-events の属性を取得する
      Then 入力の誤りを伝えるエラーになる
      Then AWS に要求が送信されない

    @component-integration @scenario-pecot-tools-external-interface-018
    Scenario: タグとダイジェストのどちらも指定せずに特定のイメージを取得すると、入力の誤りを伝えるエラーになる
      Given エージェントが、pecot-tools に接続している
      When エージェントが、タグとダイジェストのどちらも指定せずに、リポジトリ order-api の特定のイメージを取得する
      Then 入力の誤りを伝えるエラーになる
      Then イメージのタグかダイジェストを指定するよう案内される
      Then AWS に要求が送信されない

    @component-integration @scenario-pecot-tools-external-interface-019
    Scenario: 5 桁のレジストリの ID を指定してイメージの一覧を取得すると、入力の誤りを伝えるエラーになる
      Given エージェントが、pecot-tools に接続している
      When エージェントが、5 桁のレジストリの ID を指定して、リポジトリ order-api のイメージの一覧を取得する
      Then 入力の誤りを伝えるエラーになる
      Then レジストリの ID の形式の違反が案内される
      Then AWS に要求が送信されない

  @req-pecot-tools-external-interface-007
  Rule: pecot-tools は、入力の宣言していないキーを無視する

    @component-integration @scenario-pecot-tools-external-interface-020
    Scenario: 定義されていない項目を追加してアカウントを確認すると、その項目を除いて AWS に要求し、成功する
      Given エージェントが、pecot-tools に接続している
      When エージェントが、定義されていない項目を追加して、アカウントを確認する
      Then 操作が成功する
      Then AWS への要求に、定義されていない項目が含まれない

  @req-pecot-tools-external-interface-008
  Rule: pecot-tools は、inputSchema に適合する入力を awscli の構文エラーにしない

    @system @scenario-pecot-tools-external-interface-021
    Scenario: リージョン ap-northeast-1 を指定してアカウントを確認すると、アカウント 123456789012 の情報を返す
      Given 既定のプロファイルに、アカウント 123456789012 の認証情報がある
      When エージェントが、リージョン ap-northeast-1 を指定して、アカウントを確認する
      Then アカウント 123456789012 の情報が返る

    @system-integration @scenario-pecot-tools-external-interface-022
    Scenario: 省略できる入力もすべて指定して、AWS の操作をすべて実行しても、入力の誤りにならない
      Given 利用者の環境に、AWS の認証情報が無い
      When エージェントが、省略できる入力もすべて指定して、AWS のすべての操作を 1 つずつ実行する
      Then どの操作も、入力の誤りと awscli の不足のどちらのエラーにもならない

    @system-integration @scenario-pecot-tools-external-interface-023
    Scenario: ハイフンで始まる検索パターンか、昇順の並びを指定しても、入力の誤りにならない
      Given 利用者の環境に、AWS の認証情報が無い
      When エージェントが、ハイフンで始まるパターンのログの検索と、昇順のログストリームの一覧の取得を、1 つずつ実行する
      Then どの操作も、認証情報の不足を伝えるエラーになる

    @system-integration @scenario-pecot-tools-external-interface-024
    Scenario: 等号を含む出力先を指定してクエリを開始しても、入力の誤りにならない
      Given 利用者の環境に、AWS の認証情報が無い
      When エージェントが、等号を含む出力先を指定して、クエリを開始する
      Then 認証情報の不足を伝えるエラーになる

    @component-integration @scenario-pecot-tools-external-interface-025
    Scenario: 複数の値を持つ条件を指定すると、すべての値を 1 つの条件として AWS に渡す
      Given エージェントが、pecot-tools に接続している
      When エージェントが、キュー order-events の送信数と、実行中か停止中のインスタンスを、1 つずつ取得する
      Then CloudWatch が、キュー order-events の名前を、1 つの条件として受け取る
      Then EC2 が、実行中と停止中の 2 つの状態を、1 つの条件として受け取る
      Then どの操作も成功する

    @component-integration @scenario-pecot-tools-external-interface-026
    Scenario: 等号を含む 2 つの出力先を指定すると、どちらの出力先でもクエリを開始し、クエリの ID を返す
      Given Athena が、開始したクエリに ID を発行する
      When エージェントが、等号を含む 2 つの出力先を、1 つずつ指定して、クエリを開始する
      Then Athena が、2 つの出力先を指定した順に受け取る
      Then どの操作も成功する
      Then どのクエリも、Athena が発行した ID が返る

  @req-pecot-tools-external-interface-009
  Rule: pecot-tools は、content に structuredContent と同じ内容のテキストを含める

    @component-integration @scenario-pecot-tools-external-interface-027
    Scenario: アカウントの確認が成功すると、`content` に `structuredContent` と同じ内容のテキストを含める
      Given AWS が、アカウントの情報を返す
      When エージェントが、アカウントを確認する
      Then `content` に、`structuredContent` と同じ内容のテキストがある

    @component-integration @scenario-pecot-tools-external-interface-028
    Scenario: アカウントの確認が失敗しても、`content` に `structuredContent` と同じ内容のテキストを含める
      Given AWS が、権限の不足のエラーを返す
      When エージェントが、アカウントを確認する
      Then 操作が失敗する
      Then `content` に、`structuredContent` と同じ内容のテキストがある

  @req-pecot-tools-external-interface-010
  Rule: pecot-tools は、awscli の出力の宣言していないキーを除外する

    @component-integration @scenario-pecot-tools-external-interface-029
    Scenario: AWS が返す情報に定義されていない項目 FutureField があると、その項目を除いて返し、除いたことを通知する
      Given AWS が返すアカウントの情報に、定義されていない項目 FutureField がある
      When エージェントが、アカウントを確認する
      Then 定義されている項目だけが返る
      Then 項目 FutureField を除いたことが通知される

  @req-pecot-tools-external-interface-011
  Rule: pecot-tools は、awscli の失敗の種別を返す

    @component-integration @scenario-pecot-tools-external-interface-030
    Scenario: 関数の設定の取得が失敗すると、AWS のエラーごとに失敗の内容を返す
      Given AWS の操作が、次のエラーのどれかで失敗する
        | エラー |
        | 認証情報が見つからない |
        | プロファイルが見つからない |
        | SSO のトークンの期限が切れている |
        | InvalidClientTokenId |
        | UnrecognizedClientException |
        | AccessDeniedException |
        | ResourceNotFoundException |
        | 引数の構文に誤りがある |
      When エージェントが、エラーごとに、関数の設定を取得する
      Then エラーごとに、次の内容を伝えるエラーになる
        | エラー | 伝える内容 |
        | 認証情報が見つからない | 認証情報の不足 |
        | プロファイルが見つからない | 認証情報の不足 |
        | SSO のトークンの期限が切れている | 認証情報の期限切れ |
        | InvalidClientTokenId | 無効な認証情報 |
        | UnrecognizedClientException | 無効な認証情報 |
        | AccessDeniedException | 権限の不足 |
        | ResourceNotFoundException | 存在しないリソース |
        | 引数の構文に誤りがある | 入力の誤り |
      Then どのエラーでも、AWS のエラーの文が返る

    @component-integration @scenario-pecot-tools-external-interface-031
    Scenario: 無効なアクセスキーでアカウントを確認すると、エラーの出力の形式に関係なく、無効な認証情報を伝える
      Given 利用者の環境で、無効なアクセスキーのエラーが、次の形式のどれかで出力される
        | 形式 |
        | json |
        | yaml |
        | text |
        | table |
      When エージェントが、形式ごとに、アカウントを確認する
      Then どの形式でも、無効な認証情報を伝えるエラーになる

    @system-integration @scenario-pecot-tools-external-interface-032
    Scenario: 認証情報を設定していない環境でアカウントを確認すると、認証情報の不足を伝えるエラーになる
      Given 利用者の環境に、AWS の認証情報が無い
      When エージェントが、アカウントを確認する
      Then 認証情報の不足を伝えるエラーになる

    @system-integration @scenario-pecot-tools-external-interface-033
    Scenario: 設定に無いプロファイル nosuch でアカウントを確認すると、認証情報の不足を伝えるエラーになる
      Given 利用者の環境に、プロファイル nosuch の設定が無い
      When エージェントが、プロファイル nosuch のアカウントを確認する
      Then 認証情報の不足を伝えるエラーになる

    @system-integration @scenario-pecot-tools-external-interface-034
    Scenario: 関数の名前を空にして設定を取得すると、入力の誤りを伝えるエラーになる
      Given 利用者の環境に、AWS の認証情報が無い
      When エージェントが、関数の名前を空にして、関数の設定を取得する
      Then 入力の誤りを伝えるエラーになる

    @system-integration @scenario-pecot-tools-external-interface-035
    Scenario: 権限の無い Lambda の関数の設定を取得すると、権限の不足を伝えるエラーになる
      Given Lambda に、エージェントの認証情報では設定を取得できない関数がある
      When エージェントが、その関数の設定を取得する
      Then 権限の不足を伝えるエラーになる

    @system-integration @scenario-pecot-tools-external-interface-036
    Scenario: 無効なアクセスキーのプロファイル invalid でバケットの一覧を取得すると、アクセスキーの確認を案内する
      Given プロファイル invalid に、AWS に存在しないアクセスキーがあり、SSO の設定は無い
      When エージェントが、プロファイル invalid で、バケットの一覧を取得する
      Then アクセスキーかプロファイルを確認するよう案内される
      Then 無効な認証情報を伝えるエラーになる

    @system-integration @scenario-pecot-tools-external-interface-037
    Scenario: エラーを JSON で出力するプロファイル invalid でも、無効なアクセスキーの失敗は、無効な認証情報を伝える
      Given プロファイル invalid に、AWS に存在しないアクセスキーと、エラーを JSON で出力する設定がある
      When エージェントが、プロファイル invalid で、アカウント・ロググループ・バケット・インスタンスの情報を、1 つずつ取得する
      Then どの操作でも、アクセスキーかプロファイルを確認するよう案内される
      Then どの操作も、無効な認証情報を伝えるエラーになる

    @system-integration @scenario-pecot-tools-external-interface-038
    Scenario: AWS に無い名前の関数・ロググループ・キューなどの情報を取得すると、存在しないリソースを伝えるエラーになる
      Given AWS に、エージェントが指定する名前のリソースが無い
      When エージェントが、その名前で、関数・ロググループ・キュー・スケジュール・リポジトリ・DB インスタンス・バケットの情報を、1 つずつ取得する
      Then どの操作も、存在しないリソースを伝えるエラーになる

    @system-integration @scenario-pecot-tools-external-interface-039
    Scenario: Athena に無いクエリの状態と結果を取得すると、存在しないリソースを伝えるエラーになる
      Given エージェントの認証情報に、Athena のクエリの状態と結果を取得する権限がある
      Given Athena に、エージェントが指定する ID のクエリが無い
      When エージェントが、そのクエリの状態と結果を、1 つずつ取得する
      Then どの操作も、存在しないリソースを伝えるエラーになる

    @system-integration @scenario-pecot-tools-external-interface-040
    Scenario: 期限の切れた一時的な認証情報でアカウントを確認すると、認証情報の期限切れを伝えるエラーになる
      Given プロファイル expired の一時的な認証情報の期限が、切れている
      When エージェントが、プロファイル expired のアカウントを確認する
      Then 認証情報の期限切れを伝えるエラーになる

  @req-pecot-tools-external-interface-012
  Rule: pecot-tools は、指定したプロファイルの資格情報で、許可した AWS の操作を呼び出し、その結果をツールの出力の形（outputSchema）に合わせて返す

    @system-integration @scenario-pecot-tools-external-interface-041
    Scenario: 権限のある認証情報で AWS の操作をすべて実行すると、公開している出力の形に合う結果を返す
      Given エージェントの認証情報に、AWS のすべての操作の権限がある
      When エージェントが、AWS にあるリソースを指定して、AWS のすべての操作を 1 つずつ実行する
      Then どの操作も、公開している出力の形に合う結果を返す

  @req-pecot-tools-external-interface-017
  Rule: pecot-tools は、max_items で件数を制限した結果の続きのトークンを nextToken で返す

    @component-integration @scenario-pecot-tools-external-interface-042
    Scenario: 続きのページがある一覧を 1 件に制限して取得すると、件数を制限できるどの操作でも、続きのトークンを返す
      Given AWS のどの一覧にも、続きのページがある
      When エージェントが、件数を制限できるすべての操作で、1 件に制限した一覧を取得する
      Then どの操作でも、AWS の続きのトークンが返る

    @component-integration @scenario-pecot-tools-external-interface-043
    Scenario: 最後のページのクエリの結果を取得すると、続きのトークンを返さない
      Given Athena に、続きのページが無いクエリの結果がある
      When エージェントが、クエリの結果を 1 件に制限して取得する
      Then 操作が成功する
      Then 続きのトークンが返らない

    @system-integration @scenario-pecot-tools-external-interface-044
    Scenario: 1,001 件のキューのうち先頭の 1,000 件を取得すると、1,000 件の URL と続きのトークンを返す
      Given SQS に、キューが 1,001 件ある
      When エージェントが、先頭の 1,000 件のキューを取得する
      Then 先頭の 1,000 件のキューの URL が返る
      Then 続きのトークンが返る

    @system-integration @scenario-pecot-tools-external-interface-045
    Scenario: 1,001 件のキューを 1,000 件ずつ取得すると、2 回目に残りの 1 件を返す
      Given SQS に、キューが 1,001 件ある
      Given エージェントが、先頭の 1,000 件のキューを取得している
      When エージェントが、続きのキューを取得する
      Then 残りの 1 件のキューの URL が返る
      Then 続きのトークンが返らない

  @req-pecot-tools-external-interface-018
  Rule: pecot-tools は、失敗の種別ごとに対処方法を案内する

    @component-integration @scenario-pecot-tools-external-interface-046
    Scenario: ロググループの一覧の取得が失敗すると、AWS のエラーごとに対処方法を案内する
      Given AWS の操作が、次のエラーのどれかで失敗する
        | エラー |
        | リージョンが設定されていない |
        | ThrottlingException |
        | TooManyRequestsException |
        | RequestLimitExceeded |
        | SlowDown |
        | 接続先に接続できない |
        | 接続がタイムアウトする |
        | 応答を受信する前に接続が切れる |
        | プロキシに接続できない |
        | SSL の証明書を検証できない |
        | 応答の受信がタイムアウトする |
      When エージェントが、エラーごとに、ロググループの一覧を取得する
      Then エラーごとに、次の内容を伝えるエラーになる
        | エラー | 伝える内容 |
        | リージョンが設定されていない | リージョンの未設定 |
        | ThrottlingException | 呼び出し回数の超過 |
        | TooManyRequestsException | 呼び出し回数の超過 |
        | RequestLimitExceeded | 呼び出し回数の超過 |
        | SlowDown | 呼び出し回数の超過 |
        | 接続先に接続できない | AWS への接続の失敗 |
        | 接続がタイムアウトする | AWS への接続の失敗 |
        | 応答を受信する前に接続が切れる | AWS への接続の失敗 |
        | プロキシに接続できない | AWS への接続の失敗 |
        | SSL の証明書を検証できない | AWS への接続の失敗 |
        | 応答の受信がタイムアウトする | タイムアウト |
      Then エラーごとに、次の対処方法が案内される
        | エラー | 対処方法 |
        | リージョンが設定されていない | リージョンを指定するか、プロファイルにリージョンを設定する |
        | ThrottlingException | 時間を空けて再実行する |
        | TooManyRequestsException | 時間を空けて再実行する |
        | RequestLimitExceeded | 時間を空けて再実行する |
        | SlowDown | 時間を空けて再実行する |
        | 接続先に接続できない | ネットワーク・プロキシ・リージョンを確認する |
        | 接続がタイムアウトする | ネットワーク・プロキシ・リージョンを確認する |
        | 応答を受信する前に接続が切れる | ネットワーク・プロキシ・リージョンを確認する |
        | プロキシに接続できない | ネットワーク・プロキシ・リージョンを確認する |
        | SSL の証明書を検証できない | ネットワーク・プロキシ・リージョンを確認し、CA 証明書を設定する |
        | 応答の受信がタイムアウトする | 範囲を狭めて再実行し、ネットワークを確認する |

    @system-integration @scenario-pecot-tools-external-interface-047
    Scenario: リージョンを設定せずにロググループの一覧を取得すると、リージョンの指定を案内する
      Given 利用者の環境に、AWS の認証情報があり、リージョンの設定が無い
      When エージェントが、ロググループの一覧を取得する
      Then リージョンの未設定を伝えるエラーになる
      Then リージョンを指定するか、プロファイルにリージョンを設定するよう案内される

    @system-integration @scenario-pecot-tools-external-interface-048
    Scenario: AWS の呼び出し回数の制限を超えると、エラーの出力の形式に関係なく、時間を空けた再実行を案内する
      Given CloudWatch Logs が、呼び出し回数の超過のエラーを返す
      Given エラーを詳細な文で出力するプロファイル enhanced と、JSON で出力するプロファイル json がある
      When エージェントが、プロファイル enhanced と json で、ロググループの一覧を 1 つずつ取得する
      Then どの操作も、呼び出し回数の超過を伝えるエラーになる
      Then どの操作でも、時間を空けて再実行するよう案内される

    @system-integration @scenario-pecot-tools-external-interface-049
    Scenario: 存在しないリージョン ap-northeast-9 を指定すると、ネットワークとリージョンの確認を案内する
      Given 利用者の環境に、AWS の認証情報があり、リージョンの設定が無い
      When エージェントが、リージョン ap-northeast-9 のロググループの一覧を取得する
      Then AWS への接続の失敗を伝えるエラーになる
      Then ネットワーク・プロキシ・リージョンを確認するよう案内される

    @component-integration @scenario-pecot-tools-external-interface-050
    Scenario: AWS の応答が無いまま制限時間を過ぎると、ネットワークの確認も案内する
      Given AWS の操作が、応答を返さない
      When エージェントが、アカウントを確認し、制限時間が過ぎる
      Then タイムアウトを伝えるエラーになる
      Then 範囲を狭めて再実行し、ネットワークを確認するよう案内される

    @system @scenario-pecot-tools-external-interface-051
    Scenario: Athena がクエリの未完了のエラーを返すと、クエリの完了の確認を案内する
      Given Athena が、結果の取得に、クエリの未完了のエラーを返す
      When エージェントが、そのクエリの結果を取得する
      Then クエリの未完了を伝えるエラーになる
      Then クエリの完了を確認してから、結果をもう一度取得するよう案内される

    @system-integration @scenario-pecot-tools-external-interface-052
    Scenario: 完了していないクエリの結果を取得すると、クエリの完了の確認を案内する
      Given Athena に、完了していないクエリがある
      When エージェントが、そのクエリの結果を取得する
      Then クエリの未完了を伝えるエラーになる
      Then クエリの完了を確認してから、結果をもう一度取得するよう案内される

    @component-integration @scenario-pecot-tools-external-interface-053
    Scenario: IAM Identity Center に接続できず、ログインが失敗すると、ネットワークと SSO のリージョンの確認を案内する
      Given 利用者の環境から、IAM Identity Center に接続できない
      When エージェントが、ログインを開始する
      Then AWS への接続の失敗を伝えるエラーになる
      Then ネットワーク・プロキシ・SSO のリージョンを確認するよう案内される

    @component-integration @scenario-pecot-tools-external-interface-054
    Scenario: 承認の URL が発行されずにログインがタイムアウトすると、ネットワークの確認も案内する
      Given IAM Identity Center が、承認の URL を発行しない
      When エージェントが、ログインを開始し、制限時間が過ぎる
      Then タイムアウトを伝えるエラーになる
      Then ログインをもう一度開始するよう案内される
      Then ネットワーク・プロキシ・SSO のリージョンを確認するよう案内される

  @req-pecot-tools-external-interface-019
  Rule: pecot-tools は、出力が上限を超えると、出力の量を制限する方法として、そのツールにある入力だけを案内する

    @component-integration @scenario-pecot-tools-external-interface-055
    Scenario: 件数を制限できない操作の結果が上限を超えると、その操作で量を減らす方法を案内する
      Given AWS が、出力の上限を超える結果を返す
      When エージェントが、ログ・メトリクスの統計・S3 の一覧・キューの属性・スケジュールの定義を、1 つずつ取得する
      Then どの操作でも、結果が途中までであることが通知される
      Then 操作ごとに、次の方法が案内される
        | 取得した情報 | 案内 |
        | ログ | 件数を減らすか、期間を狭める。続きは、続きのトークンで取得する |
        | メトリクスの統計 | 期間を狭めるか、集計の間隔を長くする |
        | S3 の一覧 | プレフィックスを長くする |
        | キューの属性 | 必要な属性だけを指定する |
        | スケジュールの定義 | 出力の量を制限する入力は無い |
      Then どの操作でも、その操作で指定できない入力は案内されない

  @req-pecot-tools-external-interface-020
  Rule: pecot-tools は、同時に指定できない入力の組み合わせを拒否する

    @component-integration @scenario-pecot-tools-external-interface-056
    Scenario: イメージのタグと続きのトークンを同時に指定すると、入力の誤りを伝えるエラーになる
      Given エージェントが、pecot-tools に接続している
      When エージェントが、イメージのタグと続きのトークンを同時に指定して、リポジトリ order-api のイメージを取得する
      Then 入力の誤りを伝えるエラーになる
      Then 特定のイメージと続きのトークンを同時に指定できないことが案内される
      Then AWS に要求が送信されない

    @component-integration @scenario-pecot-tools-external-interface-057
    Scenario: ログストリームの名前と、名前の先頭の文字を同時に指定すると、入力の誤りを伝えるエラーになる
      Given エージェントが、pecot-tools に接続している
      When エージェントが、ログストリームの名前と、名前の先頭の文字を同時に指定して、ログを検索する
      Then 入力の誤りを伝えるエラーになる
      Then 同時に指定したログストリームの 2 つの条件が案内される
      Then AWS に要求が送信されない

    @component-integration @scenario-pecot-tools-external-interface-058
    Scenario: 開始か終了の日時を期間の長さと同時に指定すると、入力の誤りを伝えるエラーになる
      Given エージェントが、pecot-tools に接続している
      When エージェントが、開始の日時と期間の長さ、終了の日時と期間の長さを、1 組ずつ指定して、RDS のイベントを取得する
      Then どの操作も、入力の誤りを伝えるエラーになる
      Then どの操作でも、同時に指定した 2 つの条件が案内される
      Then AWS に要求が送信されない

  @req-pecot-tools-external-interface-021
  Rule: pecot-tools は、各ツールが読み取り専用かを、MCP のクライアントに通知する

    @component-integration @scenario-pecot-tools-external-interface-059
    Scenario: ツールの一覧を取得すると、ログインの開始とクエリの開始以外を、読み取り専用のツールとして返す
      Given クライアントが、pecot-tools に接続している
      When クライアントが、公開されているツールの一覧を取得する
      Then ログインの開始とクエリの開始のツールが、読み取り専用ではないと通知される
      Then ほかのすべてのツールが、読み取り専用と通知される

  @req-pecot-tools-external-interface-022
  Rule: pecot-tools は、リージョンごとの資源について、region に指定したリージョンの情報を返す

    @system-integration @scenario-pecot-tools-external-interface-060
    Scenario: プロファイル dev のリージョンと異なる us-east-1 を指定すると、us-east-1 のキューだけを返す
      Given SQS に、リージョン ap-northeast-1 のキュー order-queue と、リージョン us-east-1 のキュー billing-queue がある
      Given プロファイル dev のリージョンが、ap-northeast-1 になっている
      When エージェントが、プロファイル dev で、リージョン us-east-1 のキューの一覧を取得する
      Then キュー billing-queue の URL だけが返る
