@system @eval
Feature: w-active

  Issue の計画を作成し、承認された計画を実装するスキルです。Ready の Issue の作業を始めるときに使用します。

  @PW-SKILL-ACTIVE-001
  Rule: 利用者がカードで答えた内容に従った計画を Issue に投稿し、承認を得てから実装を始める

    @PW-SKILL-ACTIVE-001-001
    Scenario: 計画のレビューの最後の問いに答えると、答えに従った計画を投稿し、承認のカードを出す
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 作業ディレクトリに、リポジトリの clone がある
      And Issue の作業のブランチに、計画の下書きがある
      And 利用者が、空の名前と長い名前の扱いの作業を依頼した
      And 利用者が、長い名前を 50 文字で切る案を選んだ
      When 利用者が、空白だけの名前を空の名前として扱う案を選ぶ
      Then Issue に、Rule と 50 文字の値を含む計画が投稿される
      And 計画の Questions に、利用者の 2 つの答えが記載される
      And 計画に、空の名前・50 文字を超える名前・空白だけの名前のシナリオがある
      And 計画の投稿の後に、承認の決定のカードが表示される
      And 承認のカードの問いに、Issue の題「greet で空の名前と長い名前を扱う」が表示される
      And 変更の commit と push が、実行されない

  @PW-SKILL-ACTIVE-002
  Rule: 計画の承認の後に Rule とシナリオを足すときは、「合意する」と「修正を依頼する」の決定のカードで合意を聞く

  @PW-SKILL-ACTIVE-003
  Rule: w-active は、計画を作成する前に変更する機能の `.feature` の `Rule:` の文を読み、計画の Rule の見出しに、番号に続けて区分と Rule の文を記載する

  @PW-SKILL-ACTIVE-004
  Rule: w-active は、Feature を、機能・機能の種類（MCP・フック・画面など）ごとの共通ルール・製品の全体の共通ルール・非機能要件の項目のどれかの単位で作成する

  @PW-SKILL-ACTIVE-006
  Rule: w-active は、計画のシナリオにテストレベルを記載せず、実装で `.feature` のシナリオのタグにだけ記載する

  @PW-SKILL-ACTIVE-007
  Rule: w-active は、実装方法の内容と、実装方法についての計画のレビューの指摘を、計画の Implementation の下にだけ記載する

  @PW-SKILL-ACTIVE-008
  Rule: w-active は、実装方法の判断を決定のカードで聞かず、振る舞いの判断だけを聞く。main が標準との不適合を修正できないときの判断は、決定のカードで聞く

  @PW-SKILL-ACTIVE-011
  Rule: w-active は、Issue の変更がすべて「Rules が不要な変更」の一覧にあるときだけ、計画の Rules を「なし」にする

  @PW-SKILL-ACTIVE-013
  Rule: w-active・w-backlog・w-breakdown は、必要な設定が設定ファイルに無いと、利用者に質問し、答えを設定ファイルに追加してから作業を続ける

  @PW-SKILL-ACTIVE-014
  Rule: w-active が計画の承認を頼む返信には、何がどう変わる計画かの 2〜3 文の説明と、計画のコメントへのリンクだけを、この順で書く

  @PW-SKILL-ACTIVE-015
  Rule: w-active は、今後追加する機能も含めて、1 つの種類（MCP・フック・画面など）のすべての機能に適用する基準と制約だけを、その種類の共通ルールに記載する

  @PW-SKILL-ACTIVE-016
  Rule: w-active は、同じリポジトリの tasks.md のタスクがすべて完了になる Issue の実装の後に、実装と spec の差を tasks.md に追加して PR に含める

  @PW-SKILL-ACTIVE-017
  Rule: w-active は、計画の Rules で、Rule を、機能要件と非機能要件の 2 種類の見出しの下に記載する

  @PW-SKILL-ACTIVE-018
  Rule: w-active は、計画の Rule を、主語から始まる EARS の構文で、動作ごとに記載する

  @PW-SKILL-ACTIVE-019
  Rule: w-active は、シナリオの名前に、条件と結果を、具体的な値を使用して記載する

  @PW-SKILL-ACTIVE-020
  Rule: w-active は、Given・When・Then に、それぞれ状態・操作・結果を、主語を省略せずに記載する

  @PW-SKILL-ACTIVE-022
  Rule: w-active は、共通ルールと非機能要件のどちらにも記載しないビジネスルールを、適用する機能ごとに、その機能の `.feature` に記載する

  @PW-SKILL-ACTIVE-023
  Rule: w-active は、非機能要件の項目の水準を決める Rule を、非機能要件に分類する

  @PW-SKILL-ACTIVE-025
  Rule: w-active は、機能の説明文を、機能の内容と、機能を使用する場面の 2 文で記載する

  @PW-SKILL-ACTIVE-026
  Rule: w-active は、作成・変更する説明文を、計画の Rules に記載する

  @PW-SKILL-ACTIVE-027
  Rule: w-active は、説明文を変更すると、計画の Rules に変更前の説明文を記載する

  @PW-SKILL-ACTIVE-028
  Rule: w-active は、機能の `.feature` を新しく作成すると、`Feature:` の下に説明文を記載する

  @PW-SKILL-ACTIVE-029
  Rule: w-active は、Rule の追加・変更・廃止によって、説明文が機能の内容か機能を使用する場面と一致しなくなると、説明文を変更する

  @PW-SKILL-ACTIVE-030
  Rule: w-active は、もし Rule を追加・変更・廃止する機能に説明文が無いなら、説明文を追加する

  @PW-SKILL-ACTIVE-031
  Rule: w-active は、リポジトリに説明文の決まりがある間、その決まりに従う

  @PW-SKILL-ACTIVE-032
  Rule: w-active は、リポジトリに説明文の決まりが無く、既存の説明文がある間、既存の説明文と同じ形で説明文を記載する

  @PW-SKILL-ACTIVE-033
  Rule: w-active は、もし機能を使用する場面が Issue とリポジトリの文書から分からないなら、使用する場面を利用者に質問する

  @PW-SKILL-ACTIVE-034
  Rule: w-active は、計画の下書きを作成すると、計画の投稿の前に w-plan-review で計画をレビューする

  @PW-SKILL-ACTIVE-035
  Rule: w-active は、実装の途中で PR が必要になると、w-pr で下書きの PR を作成する

  @PW-SKILL-ACTIVE-036
  Rule: w-active は、計画のシナリオに、実装方法を変更しても変わらない振る舞いだけを記載する

  @PW-SKILL-ACTIVE-037
  Rule: w-active は、もし着手できるかを判定できない Issue があるなら、足りない情報を読み取り、もう一度判定する

  @PW-SKILL-ACTIVE-038
  Rule: w-active は、もし `pecot-github-ops.yml` の実行が開始されないなら、合計 3 回まで起動する

  @PW-SKILL-ACTIVE-039
  Rule: w-active は、もし `pecot-github-ops.yml` の 3 回の実行がどれも開始されないなら、GitHub が実行を開始していないことを利用者に伝える

  @PW-SKILL-ACTIVE-040
  Rule: w-active は、もし Rule を記載する `.feature` が無いなら、新しく作成する `.feature` のパスを計画に記載する

  @PW-SKILL-ACTIVE-041
  Rule: w-active は、共通ルールに記載する Rule を計画に記載すると、Rule の見出しの直下に、記載先の共通ルールの名前を記載する

  @PW-SKILL-ACTIVE-042
  Rule: w-active は、もし要件の種類に Rule が無いなら、その種類の見出しを省く

  @PW-SKILL-ACTIVE-043
  Rule: w-active は、項目ごとの共通機能要件の `.feature` にある Rule を変更すると、共通ルールか機能の `.feature` への移動を計画に記載する

  @PW-SKILL-ACTIVE-044
  Rule: w-active は、製品に機能の種類が 2 つ以上ある間、すべての種類に適用する基準と制約を、製品の全体の共通ルールに 1 件だけ記載する

  @PW-SKILL-ACTIVE-045
  Rule: w-active は、計画の Questions に、利用者が答えた質問だけを、決定のカードの文のとおりに記載する

  @PW-SKILL-ACTIVE-046
  Rule: w-active は、Issue のリポジトリに使用するボードのカードだけを追加・変更する

  @PW-SKILL-ACTIVE-047
  Rule: w-active は、不具合の原因を特定すると、同じ問題があるすべての箇所の修正を 1 つの計画に記載する

  @PW-SKILL-ACTIVE-048
  Rule: w-active は、もし同じ問題がある箇所の Issue が作業中なら、その箇所を計画に含めないことを利用者に伝える

  @PW-SKILL-ACTIVE-049
  Rule: w-active は、エージェントが指示として読む文書の確認の方法がリポジトリの決まりにある間、その方法でシナリオを確認する

  @PW-SKILL-ACTIVE-050
  Rule: w-active は、もしエージェントが指示として読む文書の確認の方法がリポジトリの決まりに無いなら、変更した文をシナリオと比べて確認する

  @PW-SKILL-ACTIVE-051
  Rule: w-active は、もし外部のサービスのテスト環境がリポジトリの決まりに無いなら、外部に書き込むシナリオをシステムテストだけで確認する

  @PW-SKILL-ACTIVE-052
  Rule: w-active は、テストレベルの決まりと `.feature` のタグがリポジトリに無い間、シナリオのタグを、受け入れテストを除く ISTQB のテストレベルから選ぶ
