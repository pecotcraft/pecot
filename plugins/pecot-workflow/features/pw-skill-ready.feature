@system @eval
Feature: w-ready

  依頼された作業の Issue を起票するスキルです。まだ Issue の無い修正や機能の追加を依頼するときに使用します。

  @PW-SKILL-READY-001
  Rule: w-ready は、依頼された作業か、Epic か Tracker の次のサブタスクを 1 件計画し、Issue に起票する

    @PW-SKILL-READY-001-001
    Scenario: 起票の内容のカードで「起票する」を選ぶと、カードに示した題と本文で Epic のサブタスクを作り、開いた前提を付けて Blocked に置く
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 作業ディレクトリに、リポジトリの clone がある
      And Ready の列に、README に使い方の節を追加する Issue がある
      And リポジトリに、Issue を作成できる
      And 利用者が、README の Issue のマージを待つ Epic のサブタスクの起票を依頼した
      When 利用者が、提示された内容での起票を選ぶ
      Then 作成された Issue の題と本文が、利用者が合意した内容と一致する
      And 作成された Issue が、Epic のサブタスクになる
      And 作成された Issue の前提に、README の Issue が設定される
      And 作成された Issue のカードが、Blocked の列に配置される
      And 起票の内容の検査の後に、Issue が作成される

  @PW-SKILL-READY-002
  Rule: w-ready は、前提のあるサブタスクを Blocked の列に配置し、前提の無いサブタスクを Ready の列に配置する

  @PW-SKILL-READY-003
  Rule: 依頼に親の指定が無いとき、w-ready は、依頼の作業を目的に含む Epic か Tracker を親にし、無ければ親の無い Issue を作成する。利用者には、判断の結果と理由を提示する

  @PW-SKILL-READY-004
  Rule: 依頼と同じ内容のサブタスクが、親の下の Pending・Blocked・Ready・Active・In Review のいずれかの列にあるとき、w-ready は起票の内容を作成せず利用者に確認する

  @PW-SKILL-READY-005
  Rule: 親が Tracker のとき、w-ready は Tracker の本文の一覧から 1 行を選択し、その行の alert を修正するサブタスクを計画する

  @PW-SKILL-READY-006
  Rule: w-ready は、サブタスクの題の番号を、親の sub-issue の題で使われている番号の最大値に 1 を足した 2 桁の数にする

  @PW-SKILL-READY-007
  Rule: 「起票して」と依頼されると、w-ready は起票の内容を提示し、利用者の確認の後に Issue を作成して終了する。提示した内容を修正したときは、もう一度確認する。「直して」「作って」と依頼されると、確認せずに Issue を作成し、w-active で計画の承認の依頼まで進む

  @PW-SKILL-READY-008
  Rule: w-ready は、利用者が pecot-lane の値を指定したときだけ、その値を Issue に設定する

  @PW-SKILL-READY-009
  Rule: w-ready は、ほかの Issue の作業をしていないスレッドで Issue を起票すると、スレッドの名前を `#<起票した Issue の番号> <スレッドの作業の目的>` に変更する

  @PW-SKILL-READY-010
  Rule: w-ready は、作成したサブタスクを Ready の Issue の前提に追加すると、その Issue を Blocked の列に移動する

  @PW-SKILL-READY-011
  Rule: w-ready は、既存の Issue がサブタスクのマージを待つ必要があるとき、サブタスクの番号とマージを待つ理由を、その Issue の本文の「## Waits for merge」に追加する

  @PW-SKILL-READY-012
  Rule: w-ready は、pecot のテンプレートで Issue を作成すると、作業の目的と、完了を判定する条件を本文に記載する

  @PW-SKILL-READY-013
  Rule: w-ready は、pecot のテンプレートで不具合の Issue を作成すると、再現の手順・期待する動作・現在の動作を本文に記載する

  @PW-SKILL-READY-014
  Rule: w-ready は、利用者が GitHub のテンプレートを指定していない間、もし不具合の再現の手順が分からないなら、分からないことを Issue の本文に記載する

  @PW-SKILL-READY-015
  Rule: w-ready は、Issue のリポジトリに使用するボードのカードだけを追加・変更する
