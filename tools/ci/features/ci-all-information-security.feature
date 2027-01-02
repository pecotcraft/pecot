Feature: 情報セキュリティ

  @CI-ALL-INFORMATION_SECURITY-001
  Rule: MCP サーバの npm パッケージは、利用者に配布しない MCP サーバのソースコード・ソースマップ・証明書を含まない

    @system-integration @CI-ALL-INFORMATION_SECURITY-001-001
    Scenario: pecot-tools の公開の内容を確認すると、npm パッケージの中身に、利用者に配布しないファイルが無い
      Given pecot-tools のリリースのタグが無い
      And pecot-tools の開発版の脆弱性の確認が、正常に終了している
      When 開発者が、npm パッケージを公開せずに、公開の内容を確認する
      Then npm パッケージの中身に、MCP サーバのソースコードが無い
      And npm パッケージの中身に、ソースマップが無い
      And npm パッケージの中身に、証明書が無い

    @system @CI-ALL-INFORMATION_SECURITY-001-002
    Scenario: build がソースマップを出力すると、ソースマップを除いて npm パッケージを作成する
      Given pecot-tools の build が、MCP サーバの実行ファイルとソースマップを出力する
      And pecot-tools の開発版の脆弱性の確認が、正常に終了している
      When 開発者が、npm パッケージを公開せずに、公開の内容を確認する
      Then npm パッケージの中身に、MCP サーバの実行ファイルがある
      And npm パッケージの中身に、ソースマップが無い

  @CI-ALL-INFORMATION_SECURITY-002
  Rule: ドキュメントサイトは、このリポジトリの、ドキュメントサイトとテストレポートのワークフローの実行が作成した内容だけを公開する

    @system-integration @github @CI-ALL-INFORMATION_SECURITY-002-001
    Scenario: 保管用のブランチが無いと、ブランチを作成して、main の実行が作成した開発版を保管する
      Given GitHub に、ドキュメントサイトの保管用のブランチが無い
      And main の実行が、開発版のドキュメントサイトを作成している
      When GitHub が、開発版の保管を開始する
      Then GitHub に、保管用のブランチが作成される
      And GitHub の保管用のブランチの開発版が、main の実行で作成された開発版と一致する

    @system-integration @CI-ALL-INFORMATION_SECURITY-002-002
    Scenario: fork のリポジトリの実行が開発版を作成すると、その開発版を保管しない
      Given fork のリポジトリの実行が、開発版のドキュメントサイトを作成している
      When GitHub が、開発版の保管を開始する
      Then このリポジトリの実行でないことが表示される
      And 保管用のブランチの内容が変わらない

    @system-integration @CI-ALL-INFORMATION_SECURITY-002-003
    Scenario: 名前だけが同じ別のワークフローの実行が開発版を作成すると、その開発版を保管しない
      Given ドキュメントサイトのワークフローと同じ名前の、別のワークフローの実行が、開発版を作成している
      When GitHub が、開発版の保管を開始する
      Then ドキュメントサイトのワークフローの実行でないことが表示される
      And 保管用のブランチの内容が変わらない

  @CI-ALL-INFORMATION_SECURITY-003
  Rule: MCP サーバのリリースは、もし npm パッケージと一緒に利用者の環境へインストールされるパッケージに、重大度が high 以上の脆弱性があるなら、中止される

    @system-integration @CI-ALL-INFORMATION_SECURITY-003-001
    Scenario: pecot-tools と一緒に利用者の環境へインストールされるパッケージに重大度が high の脆弱性があると、リリースを中止する
      Given main に、pecot-tools と pecot-coordinator の version plan がある
      And pecot-tools と一緒に利用者の環境へインストールされるパッケージに、重大度が high の脆弱性がある
      When 開発者が、version plan のあるプラグインのリリースを開始する
      Then リリースが中止される
      And 脆弱性のあるパッケージの名前が表示される
      And 脆弱性の ID が表示される
      And pecot-tools のリリースのコミットとタグが作成されない
      And pecot-coordinator のリリースのコミットとタグが作成されない

    @system-integration @CI-ALL-INFORMATION_SECURITY-003-002
    Scenario: pecot-workflow と一緒に利用者の環境へインストールされるパッケージに重大度が high の脆弱性があると、リリースを中止する
      Given main に、pecot-workflow の version plan がある
      And pecot-workflow と一緒に利用者の環境へインストールされるパッケージに、重大度が high の脆弱性がある
      When 開発者が、version plan のあるプラグインのリリースを開始する
      Then リリースが中止される
      And 脆弱性のあるパッケージの名前が表示される
      And 脆弱性の ID が表示される
      And pecot-workflow のリリースのコミットとタグが作成されない

    @system-integration @CI-ALL-INFORMATION_SECURITY-003-003
    Scenario: pecot-tools と一緒に利用者の環境へインストールされるパッケージに重大度が moderate の脆弱性だけがあると、リリースを続行する
      Given main に、pecot-tools の version plan がある
      And pecot-tools と一緒に利用者の環境へインストールされるパッケージに、重大度が moderate の脆弱性だけがある
      When 開発者が、version plan のあるプラグインのリリースを開始する
      Then リリースが続行される
      And 重大度が moderate の脆弱性のあるパッケージの件数が表示される

    @system-integration @CI-ALL-INFORMATION_SECURITY-003-004
    Scenario: pecot-visual と一緒に利用者の環境へインストールされるパッケージに重大度が high の脆弱性があると、脆弱性の確認が失敗する
      Given main に、pecot-visual の version plan がある
      And pecot-visual と一緒に利用者の環境へインストールされるパッケージに、重大度が high の脆弱性がある
      When GitHub が、リリースの前の脆弱性の確認を開始する
      Then 脆弱性の確認が失敗する
      And 脆弱性のあるパッケージの名前が表示される
      And 脆弱性の ID が表示される

    @system-integration @CI-ALL-INFORMATION_SECURITY-003-005
    Scenario: pecot-visual と一緒に利用者の環境へインストールされるパッケージに重大度が moderate の脆弱性だけがあると、脆弱性の確認が正常に終了する
      Given main に、pecot-visual の version plan がある
      And pecot-visual と一緒に利用者の環境へインストールされるパッケージに、重大度が moderate の脆弱性だけがある
      When GitHub が、リリースの前の脆弱性の確認を開始する
      Then 脆弱性の確認が正常に終了する
      And 重大度が moderate の脆弱性のあるパッケージの件数が表示される

    @system @CI-ALL-INFORMATION_SECURITY-003-006
    Scenario: pecot-visual が実行時に利用者の環境へインストールする vite に重大度が high の脆弱性があると、脆弱性の確認が失敗する
      Given main に、pecot-visual の version plan がある
      And pecot-visual が実行時に利用者の環境へインストールする vite に、重大度が high の脆弱性がある
      When GitHub が、リリースの前の脆弱性の確認を開始する
      Then 脆弱性の確認が失敗する
      And 脆弱性のあるパッケージの名前が表示される
      And 脆弱性の ID が表示される

  @CI-ALL-INFORMATION_SECURITY-004
  Rule: MCP サーバのリリースは、開発者が例外のリストに登録した脆弱性を、中止の条件に含めない

    @system-integration @CI-ALL-INFORMATION_SECURITY-004-001
    Scenario: 重大度が high の脆弱性が例外のリストに登録されていると、脆弱性の確認が正常に終了する
      Given main に、pecot-visual の version plan がある
      And pecot-visual が実行時に利用者の環境へインストールする picomatch に、重大度が high の脆弱性がある
      And ほかのパッケージに、重大度が high 以上の脆弱性が無い
      And 例外のリストに、picomatch の脆弱性が登録されている
      When GitHub が、リリースの前の脆弱性の確認を開始する
      Then 脆弱性の確認が正常に終了する
      And 例外として除外した脆弱性が表示される

  @CI-ALL-INFORMATION_SECURITY-005
  Rule: MCP サーバのリリースは、もし npm パッケージと一緒にインストールされるパッケージの脆弱性の情報を npm のレジストリから取得できないなら、中止される

    @system-integration @CI-ALL-INFORMATION_SECURITY-005-001
    Scenario: pecot-tools のリリースで脆弱性の情報を取得できないと、リリースを中止する
      Given main に、pecot-tools の version plan がある
      And 脆弱性の情報を取得する npm のレジストリへの接続が、拒否される
      When 開発者が、version plan のあるプラグインのリリースを開始する
      Then リリースが中止される
      And 「監査未実施のため中止」が表示される
      And pecot-tools のリリースのコミットとタグが作成されない

    @system-integration @CI-ALL-INFORMATION_SECURITY-005-002
    Scenario: pecot-visual のリリースで npm のレジストリに接続できないと、脆弱性の確認が失敗する
      Given main に、pecot-visual の version plan がある
      And 脆弱性の情報を取得する npm のレジストリへの接続が、拒否される
      When GitHub が、リリースの前の脆弱性の確認を開始する
      Then 脆弱性の確認が失敗する
      And 「監査未実施のため中止」が表示される

    @system-integration @CI-ALL-INFORMATION_SECURITY-005-003
    Scenario: npm のレジストリが脆弱性の情報を提供していないと、脆弱性の確認が失敗する
      Given main に、pecot-visual の version plan がある
      And npm のレジストリが、どのパッケージの脆弱性も返さない
      When GitHub が、リリースの前の脆弱性の確認を開始する
      Then 脆弱性の確認が失敗する
      And 「監査未実施のため中止」が表示される

    @system @CI-ALL-INFORMATION_SECURITY-005-004
    Scenario: npm による脆弱性の確認が接続のエラーで終了すると、リリースの前の脆弱性の確認が失敗する
      Given main に、pecot-visual の version plan がある
      And npm のレジストリに接続できず、npm による脆弱性の確認がエラーで終了する
      When GitHub が、リリースの前の脆弱性の確認を開始する
      Then 脆弱性の確認が失敗する
      And 「監査未実施のため中止」が表示される

  @CI-ALL-INFORMATION_SECURITY-006
  Rule: MCP サーバのリリースの処理は、もし npm パッケージと一緒にインストールされるパッケージのバージョンが脆弱性の確認の後で変わっているなら、npm パッケージを公開しない

    @system-integration @CI-ALL-INFORMATION_SECURITY-006-001
    Scenario Outline: <plugin> の脆弱性の確認の後に依存のバージョンが変わると、npm パッケージを公開せずに失敗する
      Given <plugin> のバージョンが、1.2.3 になっている
      And <plugin> 1.2.3 のリリースのタグがある
      And <plugin> 1.2.3 の Release がある
      And <plugin> のリリースの前の脆弱性の確認が、正常に終了している
      And 脆弱性の確認の後に、一緒にインストールされるパッケージのバージョンが更新された
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And 確認した依存と npm パッケージの依存の不一致が表示される
      And npm パッケージが公開されない

      Examples:
        | plugin         |
        | pecot-tools    |
        | pecot-workflow |
        | pecot-visual   |

    @system @CI-ALL-INFORMATION_SECURITY-006-002
    Scenario: 脆弱性の確認の後に zod の新しいバージョンが公開されると、npm パッケージを公開せずに失敗する
      Given pecot-tools のバージョンが、1.2.3 になっている
      And pecot-tools 1.2.3 のリリースのタグがある
      And pecot-tools 1.2.3 の Release がある
      And pecot-tools のリリースの前の脆弱性の確認が、zod 4.6.7 で正常に終了している
      And 脆弱性の確認の後に、zod 4.6.8 が npm に公開された
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And 確認した依存と npm パッケージの依存の不一致が表示される
      And npm パッケージが公開されない

  @CI-ALL-INFORMATION_SECURITY-007
  Rule: MCP サーバの開発版の公開は、一緒にインストールされるパッケージが、重大度が high 以上の脆弱性を持っていても中止されず、件数を警告として表示する

    @system-integration @CI-ALL-INFORMATION_SECURITY-007-001
    Scenario: pecot-tools と一緒に利用者の環境へインストールされるパッケージに重大度が high の脆弱性があると、警告を表示して開発版を公開する
      Given pecot-tools のバージョンが、1.2.3 になっている
      And pecot-tools と一緒に利用者の環境へインストールされるパッケージのうち 1 件に、重大度が high の脆弱性がある
      When 開発者が、pecot-tools だけの変更を main に追加する
      Then 重大度が high 以上の脆弱性のあるパッケージの件数として、1 件が警告に表示される
      And 1.2.3 の次のバージョンの開発版として、pecot-tools が npm に公開される

    @system-integration @CI-ALL-INFORMATION_SECURITY-007-002
    Scenario: pecot-visual と一緒に利用者の環境へインストールされるパッケージに重大度が high の脆弱性があると、開発版の脆弱性の確認が警告を表示して正常に終了する
      Given pecot-visual と一緒に利用者の環境へインストールされるパッケージのうち 1 件に、重大度が high の脆弱性がある
      When GitHub が、開発版の脆弱性の確認を開始する
      Then 脆弱性の確認が正常に終了する
      And 重大度が high 以上の脆弱性のあるパッケージの件数として、1 件が警告に表示される

  @CI-ALL-INFORMATION_SECURITY-008
  Rule: MCP サーバの npm パッケージは、このリポジトリの main とリリースのタグから実行した `publish-npm.yml` だけが npm に公開し、利用者は公開元を npm で確認できる

    @system @CI-ALL-INFORMATION_SECURITY-008-001
    Scenario: 正式版を公開すると、利用者が確認できる公開元の証明を npm に記録する
      Given pecot-tools 1.2.3 の Release に、1.2.3 の npm パッケージが添付されている
      And npm に、pecot-tools 1.2.3 が公開されていない
      When GitHub が、pecot-tools 1.2.3 の npm への公開を開始する
      Then npm に、pecot-tools 1.2.3 が正式版として公開される
      And npm への公開の処理に、公開元の証明を npm に記録する権限がある
      And npm への公開の処理が、main とリリースのタグだけに許可された環境で実行される

    @system @CI-ALL-INFORMATION_SECURITY-008-002
    Scenario: リポジトリが非公開になっていると、npm パッケージを公開せずに失敗する
      Given pecot-tools 1.2.3 の Release に、1.2.3 の npm パッケージが添付されている
      And npm に、pecot-tools 1.2.3 が公開されていない
      And リポジトリが、非公開になっている
      When GitHub が、pecot-tools 1.2.3 の npm への公開を開始する
      Then npm への公開が失敗する
      And npm に、pecot-tools 1.2.3 が公開されない

  @CI-ALL-INFORMATION_SECURITY-009
  Rule: ボードを同期する Lambda は、署名が webhook の secret と一致しない要求では、ワークフローを起動しない

    @system @CI-ALL-INFORMATION_SECURITY-009-001
    Scenario: ほかの App の secret で署名した要求を受信すると、ワークフローを起動しない
      Given Dependabot の PR のイベントの署名が、ほかの App の secret で作成されている
      When GitHub 以外の送信元が、そのイベントを Lambda に送信する
      Then ワークフローが起動されない
      And 署名の誤りが、送信元に返る

  @CI-ALL-INFORMATION_SECURITY-010
  Rule: ボードを同期する Lambda は、token・エラーメッセージ・webhook の本文を、ログに出力しない。本文のうち、`action` と alert の番号だけは出力する

    @system @CI-ALL-INFORMATION_SECURITY-010-001
    Scenario: ワークフローの起動に失敗すると、token とエラーメッセージを除いて、失敗をログに出力する
      Given GitHub が、ワークフローの起動の要求にエラーを返す
      When GitHub が、このリポジトリの脆弱性の alert のイベントを送信する
      Then ログに、ワークフローの起動に失敗したことが出力される
      And ログに、token が出力されない
      And ログに、エラーメッセージが出力されない

  @CI-ALL-INFORMATION_SECURITY-011
  Rule: PR で main に追加する変更は、CodeQL が Actions・JavaScript と TypeScript・Python のコードの解析を完了した変更だけにする

  @CI-ALL-INFORMATION_SECURITY-012
  Rule: 開発コンテナのイメージの build は、checksum が一致しない actionlint を配置せずに、失敗する

    @system @CI-ALL-INFORMATION_SECURITY-012-001
    Scenario: 取得した actionlint の checksum が一致しないと、イメージの build が失敗する
      Given 取得した actionlint の checksum が、定義の値と異なる
      When 開発者が、開発コンテナのイメージを build する
      Then イメージの build が失敗する
      And actionlint が、イメージに配置されない

  @CI-ALL-INFORMATION_SECURITY-013
  Rule: deploy-board-sync.yml は、もし main 以外のブランチで起動されたなら、本番の Lambda を更新しない

    @system @CI-ALL-INFORMATION_SECURITY-013-001
    Scenario: 開発者が作業中のブランチで本番の更新を開始すると、本番の Lambda が変わらない
      Given 作業中のブランチの Lambda のコードが、main と異なる
      When 開発者が、作業中のブランチで本番の更新を開始する
      Then 本番の更新がスキップされる
      And 本番の Lambda の内容が変わらない
