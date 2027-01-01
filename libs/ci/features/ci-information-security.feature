Feature: 情報セキュリティ

  @req-ci-information-security-001
  Rule: MCP サーバの npm パッケージは、利用者に配布しない MCP サーバのソースコード・ソースマップ・証明書を含まない

    @system-integration @scenario-ci-information-security-001
    Scenario: pecot-tools の公開の内容を確認すると、npm パッケージの中身に、利用者に配布しないファイルが無い
      Given pecot-tools のリリースのタグが無い
      And pecot-tools の開発版の脆弱性の確認が、正常に終了している
      When 開発者が、npm パッケージを公開せずに、公開の内容を確認する
      Then npm パッケージの中身に、MCP サーバのソースコードが無い
      And npm パッケージの中身に、ソースマップが無い
      And npm パッケージの中身に、証明書が無い

    @system @scenario-ci-information-security-002
    Scenario: build がソースマップを出力すると、ソースマップを除いて npm パッケージを作成する
      Given pecot-tools の build が、MCP サーバの実行ファイルとソースマップを出力する
      And pecot-tools の開発版の脆弱性の確認が、正常に終了している
      When 開発者が、npm パッケージを公開せずに、公開の内容を確認する
      Then npm パッケージの中身に、MCP サーバの実行ファイルがある
      And npm パッケージの中身に、ソースマップが無い

  @req-ci-information-security-002
  Rule: ドキュメントサイトは、このリポジトリの、ドキュメントサイトとテストレポートのワークフローの実行が作成した内容だけを公開する

    @system-integration @github @scenario-ci-information-security-003
    Scenario: 保管用のブランチが無いと、ブランチを作成して、main の実行が作成した開発版を保管する
      Given GitHub に、ドキュメントサイトの保管用のブランチが無い
      And main の実行が、開発版のドキュメントサイトを作成している
      When GitHub が、開発版の保管を開始する
      Then GitHub に、保管用のブランチが作成される
      And GitHub の保管用のブランチの開発版が、main の実行で作成された開発版と一致する

    @system-integration @scenario-ci-information-security-004
    Scenario: fork のリポジトリの実行が開発版を作成すると、その開発版を保管しない
      Given fork のリポジトリの実行が、開発版のドキュメントサイトを作成している
      When GitHub が、開発版の保管を開始する
      Then このリポジトリの実行でないことが表示される
      And 保管用のブランチの内容が変わらない

    @system-integration @scenario-ci-information-security-005
    Scenario: 名前だけが同じ別のワークフローの実行が開発版を作成すると、その開発版を保管しない
      Given ドキュメントサイトのワークフローと同じ名前の、別のワークフローの実行が、開発版を作成している
      When GitHub が、開発版の保管を開始する
      Then ドキュメントサイトのワークフローの実行でないことが表示される
      And 保管用のブランチの内容が変わらない

  @req-ci-information-security-003
  Rule: MCP サーバのリリースは、もし npm パッケージと一緒に利用者の環境へインストールされるパッケージに、重大度が high 以上の脆弱性があるなら、中止される

    @system-integration @scenario-ci-information-security-006
    Scenario: pecot-tools と一緒に利用者の環境へインストールされるパッケージに重大度が high の脆弱性があると、リリースを中止する
      Given main に、pecot-tools と pecot-coordinator の version plan がある
      And pecot-tools と一緒に利用者の環境へインストールされるパッケージに、重大度が high の脆弱性がある
      When 開発者が、version plan のあるプラグインのリリースを開始する
      Then リリースが中止される
      And 脆弱性のあるパッケージの名前が表示される
      And 脆弱性の ID が表示される
      And pecot-tools のリリースのコミットとタグが作成されない
      And pecot-coordinator のリリースのコミットとタグが作成されない

    @system-integration @scenario-ci-information-security-007
    Scenario: pecot-workflow と一緒に利用者の環境へインストールされるパッケージに重大度が high の脆弱性があると、リリースを中止する
      Given main に、pecot-workflow の version plan がある
      And pecot-workflow と一緒に利用者の環境へインストールされるパッケージに、重大度が high の脆弱性がある
      When 開発者が、version plan のあるプラグインのリリースを開始する
      Then リリースが中止される
      And 脆弱性のあるパッケージの名前が表示される
      And 脆弱性の ID が表示される
      And pecot-workflow のリリースのコミットとタグが作成されない

    @system-integration @scenario-ci-information-security-008
    Scenario: pecot-tools と一緒に利用者の環境へインストールされるパッケージに重大度が moderate の脆弱性だけがあると、リリースを続行する
      Given main に、pecot-tools の version plan がある
      And pecot-tools と一緒に利用者の環境へインストールされるパッケージに、重大度が moderate の脆弱性だけがある
      When 開発者が、version plan のあるプラグインのリリースを開始する
      Then リリースが続行される
      And 重大度が moderate の脆弱性のあるパッケージの件数が表示される

    @system-integration @scenario-ci-information-security-009
    Scenario: pecot-visual と一緒に利用者の環境へインストールされるパッケージに重大度が high の脆弱性があると、脆弱性の確認が失敗する
      Given main に、pecot-visual の version plan がある
      And pecot-visual と一緒に利用者の環境へインストールされるパッケージに、重大度が high の脆弱性がある
      When GitHub が、リリースの前の脆弱性の確認を開始する
      Then 脆弱性の確認が失敗する
      And 脆弱性のあるパッケージの名前が表示される
      And 脆弱性の ID が表示される

    @system-integration @scenario-ci-information-security-010
    Scenario: pecot-visual と一緒に利用者の環境へインストールされるパッケージに重大度が moderate の脆弱性だけがあると、脆弱性の確認が正常に終了する
      Given main に、pecot-visual の version plan がある
      And pecot-visual と一緒に利用者の環境へインストールされるパッケージに、重大度が moderate の脆弱性だけがある
      When GitHub が、リリースの前の脆弱性の確認を開始する
      Then 脆弱性の確認が正常に終了する
      And 重大度が moderate の脆弱性のあるパッケージの件数が表示される

    @system @scenario-ci-information-security-011
    Scenario: pecot-visual が実行時に利用者の環境へインストールする vite に重大度が high の脆弱性があると、脆弱性の確認が失敗する
      Given main に、pecot-visual の version plan がある
      And pecot-visual が実行時に利用者の環境へインストールする vite に、重大度が high の脆弱性がある
      When GitHub が、リリースの前の脆弱性の確認を開始する
      Then 脆弱性の確認が失敗する
      And 脆弱性のあるパッケージの名前が表示される
      And 脆弱性の ID が表示される

  @req-ci-information-security-012
  Rule: MCP サーバのリリースは、開発者が例外のリストに登録した脆弱性を、中止の条件に含めない

    @system-integration @scenario-ci-information-security-012
    Scenario: 重大度が high の脆弱性が例外のリストに登録されていると、脆弱性の確認が正常に終了する
      Given main に、pecot-visual の version plan がある
      And pecot-visual が実行時に利用者の環境へインストールする picomatch に、重大度が high の脆弱性がある
      And ほかのパッケージに、重大度が high 以上の脆弱性が無い
      And 例外のリストに、picomatch の脆弱性が登録されている
      When GitHub が、リリースの前の脆弱性の確認を開始する
      Then 脆弱性の確認が正常に終了する
      And 例外として除外した脆弱性が表示される

  @req-ci-information-security-004
  Rule: MCP サーバのリリースは、もし npm パッケージと一緒にインストールされるパッケージの脆弱性の情報を npm のレジストリから取得できないなら、中止される

    @system-integration @scenario-ci-information-security-013
    Scenario: pecot-tools のリリースで脆弱性の情報を取得できないと、リリースを中止する
      Given main に、pecot-tools の version plan がある
      And 脆弱性の情報を取得する npm のレジストリへの接続が、拒否される
      When 開発者が、version plan のあるプラグインのリリースを開始する
      Then リリースが中止される
      And 「監査未実施のため中止」が表示される
      And pecot-tools のリリースのコミットとタグが作成されない

    @system-integration @scenario-ci-information-security-014
    Scenario: pecot-visual のリリースで npm のレジストリに接続できないと、脆弱性の確認が失敗する
      Given main に、pecot-visual の version plan がある
      And 脆弱性の情報を取得する npm のレジストリへの接続が、拒否される
      When GitHub が、リリースの前の脆弱性の確認を開始する
      Then 脆弱性の確認が失敗する
      And 「監査未実施のため中止」が表示される

    @system-integration @scenario-ci-information-security-015
    Scenario: npm のレジストリが脆弱性の情報を提供していないと、脆弱性の確認が失敗する
      Given main に、pecot-visual の version plan がある
      And npm のレジストリが、どのパッケージの脆弱性も返さない
      When GitHub が、リリースの前の脆弱性の確認を開始する
      Then 脆弱性の確認が失敗する
      And 「監査未実施のため中止」が表示される

    @system @scenario-ci-information-security-016
    Scenario: npm による脆弱性の確認が接続のエラーで終了すると、リリースの前の脆弱性の確認が失敗する
      Given main に、pecot-visual の version plan がある
      And npm のレジストリに接続できず、npm による脆弱性の確認がエラーで終了する
      When GitHub が、リリースの前の脆弱性の確認を開始する
      Then 脆弱性の確認が失敗する
      And 「監査未実施のため中止」が表示される

  @req-ci-information-security-005
  Rule: MCP サーバのリリースの処理は、もし npm パッケージと一緒にインストールされるパッケージのバージョンが脆弱性の確認の後で変わっているなら、npm パッケージを公開しない

    @system-integration @scenario-ci-information-security-017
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

    @system @scenario-ci-information-security-018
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

  @req-ci-information-security-006
  Rule: MCP サーバの開発版の公開は、一緒にインストールされるパッケージが、重大度が high 以上の脆弱性を持っていても中止されず、件数を警告として表示する

    @system-integration @scenario-ci-information-security-019
    Scenario: pecot-tools と一緒に利用者の環境へインストールされるパッケージに重大度が high の脆弱性があると、警告を表示して開発版を公開する
      Given pecot-tools のバージョンが、1.2.3 になっている
      And pecot-tools と一緒に利用者の環境へインストールされるパッケージのうち 1 件に、重大度が high の脆弱性がある
      When 開発者が、pecot-tools だけの変更を main に追加する
      Then 重大度が high 以上の脆弱性のあるパッケージの件数として、1 件が警告に表示される
      And 1.2.3 の次のバージョンの開発版として、pecot-tools が npm に公開される

    @system-integration @scenario-ci-information-security-020
    Scenario: pecot-visual と一緒に利用者の環境へインストールされるパッケージに重大度が high の脆弱性があると、開発版の脆弱性の確認が警告を表示して正常に終了する
      Given pecot-visual と一緒に利用者の環境へインストールされるパッケージのうち 1 件に、重大度が high の脆弱性がある
      When GitHub が、開発版の脆弱性の確認を開始する
      Then 脆弱性の確認が正常に終了する
      And 重大度が high 以上の脆弱性のあるパッケージの件数として、1 件が警告に表示される

  @req-ci-information-security-007
  Rule: MCP サーバの npm パッケージは、このリポジトリの main とリリースのタグから実行した `publish-npm.yml` だけが npm に公開し、利用者は公開元を npm で確認できる

    @system @scenario-ci-information-security-021
    Scenario: 正式版を公開すると、利用者が確認できる公開元の証明を npm に記録する
      Given pecot-tools 1.2.3 の Release に、1.2.3 の npm パッケージが添付されている
      And npm に、pecot-tools 1.2.3 が公開されていない
      When GitHub が、pecot-tools 1.2.3 の npm への公開を開始する
      Then npm に、pecot-tools 1.2.3 が正式版として公開される
      And npm への公開の処理に、公開元の証明を npm に記録する権限がある
      And npm への公開の処理が、main とリリースのタグだけに許可された環境で実行される

    @system @scenario-ci-information-security-022
    Scenario: リポジトリが非公開になっていると、npm パッケージを公開せずに失敗する
      Given pecot-tools 1.2.3 の Release に、1.2.3 の npm パッケージが添付されている
      And npm に、pecot-tools 1.2.3 が公開されていない
      And リポジトリが、非公開になっている
      When GitHub が、pecot-tools 1.2.3 の npm への公開を開始する
      Then npm への公開が失敗する
      And npm に、pecot-tools 1.2.3 が公開されない

  @req-ci-information-security-008
  Rule: ボードを同期する Lambda は、署名が webhook の secret と一致しない要求では、ワークフローを起動しない

    @system @scenario-ci-information-security-023
    Scenario: ほかの App の secret で署名した要求を受信すると、ワークフローを起動しない
      Given Dependabot の PR のイベントの署名が、ほかの App の secret で作成されている
      When GitHub 以外の送信元が、そのイベントを Lambda に送信する
      Then ワークフローが起動されない
      And 署名の誤りが、送信元に返る

  @req-ci-information-security-009
  Rule: ボードを同期する Lambda は、token・エラーメッセージ・webhook の本文を、ログに出力しない。本文のうち、`action` と alert の番号だけは出力する

    @system @scenario-ci-information-security-024
    Scenario: ワークフローの起動に失敗すると、token とエラーメッセージを除いて、失敗をログに出力する
      Given GitHub が、ワークフローの起動の要求にエラーを返す
      When GitHub が、このリポジトリの脆弱性の alert のイベントを送信する
      Then ログに、ワークフローの起動に失敗したことが出力される
      And ログに、token が出力されない
      And ログに、エラーメッセージが出力されない

  @req-ci-information-security-010
  Rule: PR で main に追加する変更は、CodeQL が Actions・JavaScript と TypeScript・Python のコードの解析を完了した変更だけにする

  @req-ci-information-security-011
  Rule: 開発コンテナのイメージの build は、checksum が一致しない actionlint を配置せずに、失敗する

    @system @scenario-ci-information-security-025
    Scenario: 取得した actionlint の checksum が一致しないと、イメージの build が失敗する
      Given 取得した actionlint の checksum が、定義の値と異なる
      When 開発者が、開発コンテナのイメージを build する
      Then イメージの build が失敗する
      And actionlint が、イメージに配置されない
