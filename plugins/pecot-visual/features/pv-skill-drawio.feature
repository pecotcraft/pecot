@system @eval
Feature: v-drawio

  構成図や処理の流れの図を、draw.io の形式で作成するスキルです。構成や手順を図で説明するときに使用します。

  @PV-SKILL-DRAWIO-001
  Rule: v-drawio は、利用者が Claude Code に依頼した内容を draw.io の図として作成する。図は、ブラウザで開くと draw.io で図を表示する HTML ファイル、図の画像の PNG・SVG・PDF のファイルに書き出す

    @PV-SKILL-DRAWIO-001-001
    Scenario: 処理の流れを書いた文書を図にするよう頼むと、文書の工程と分かれ道を描いた図を書き出し、表示用 HTML のパスを示す
      Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
      And Chromium が、クラウドのスレッドと同じくプロキシの証明書を信頼する
      And 作業ディレクトリの文書に、注文のキャンセルの 4 つの工程と、支払いの確認での分かれ道が記載されている
      When 利用者が、文書の処理の流れを図にするよう依頼する
      Then 図を表示する HTML が作成される
      And 図の PNG が作成される
      And 図の PDF が作成される
      And 最後の返信に、図を表示する HTML のパスが記載される
      And 図に、文書の 4 つの工程の順番と、支払いの確認での分かれ道が描かれる

  @PV-SKILL-DRAWIO-002
  Rule: v-drawio は、依頼の内容から図の用途を判断し、用途ごとに決めたスタイルで描画する

  @PV-SKILL-DRAWIO-003
  Rule: v-drawio は、図の作成を依頼されると、依頼された図ごとに案を 1 つだけ作成する

  @PV-SKILL-DRAWIO-004
  Rule: v-drawio は、図のファイルの出力先を、利用者が指定したパス、プロジェクトの `.pecotv/work/drawio/`、利用を許可されたフォルダーの順で決める

  @PV-SKILL-DRAWIO-005
  Rule: v-drawio は、AWS か Azure の構成図を依頼されると、サービスを draw.io の図形と同じ形と色で描画する

  @PV-SKILL-DRAWIO-006
  Rule: v-drawio は、もし依頼されたサービスの図形が draw.io に無いなら、サービスの名前を記載した四角形で描画する

  @PV-SKILL-DRAWIO-007
  Rule: v-drawio は、もし依頼されたサービスの図形が draw.io に無いなら、そのサービスの名前を返信で利用者に伝える

  @PV-SKILL-DRAWIO-008
  Rule: v-drawio は、もし図のファイルを作成できる場所を特定できないなら、図を作成せずに、図のファイルを保存するフォルダーを利用者に質問する

  @PV-SKILL-DRAWIO-009
  Rule: v-drawio は、もしラベルに指定されたテーマの書体を読み込めないなら、書体の名前を返信に記載する
