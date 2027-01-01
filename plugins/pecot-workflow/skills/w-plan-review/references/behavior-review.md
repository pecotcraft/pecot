# 振る舞いのレビュー

Step 2 で、計画の Story・Rules・Questions を確認するときに読む。

## BDD の標準

計画を Cucumber の公式文書の BDD の定義と比べる。指摘には根拠の定義の文と URL を記載する。

| 項目 | 出典 |
|:---|:---|
| Rule・Example（Scenario）・Given・When・Then | [Gherkin Reference](https://cucumber.io/docs/gherkin/reference/) |
| 振る舞いを記述し、実装を記述しない | [Writing better Gherkin](https://cucumber.io/docs/bdd/better-gherkin/) |
| Story・Rule・Example・Question の役割 | [Example Mapping](https://cucumber.io/docs/bdd/example-mapping/) |

### Rule とシナリオ

- Rule は「one *business rule* that should be implemented」にする。製品が満たす条件を 1 つだけ記載しているかを確認する
- シナリオは「a *concrete example* that *illustrates* a business rule」にする。Rule の見出しの下にあり、その Rule を具体例で説明しているかを確認する
- Given は「put the system in a known state」にする。操作の前のシステムの状態を記載しているかを確認する
- When は「a person interacting with the system, or … an event triggered by another system」にする
  - 利用者がエージェントに依頼する操作、Issue の一覧の取得や PR の確認のような製品の操作、commit のようにフックが実行される操作は、When にあたる
  - テスト実行ツールの実行と、実装者がスクリプトを直接実行する操作は、When にあたらない
  - ツールの名前・引数・コマンドの行が When にあれば、When を操作の目的の文へ書き直す案を記載する
  - 結果だけを確認する操作（`--dry-run` を指定した実行など）も、When にあたる
- Then は「an **observable** output」にする。利用者か外部のシステムが観測できる結果を記載しているかを確認する

### 実装方法の記述

Story・Rules・Questions の文を、Writing better Gherkin の次の問いで 1 文ずつ判定する。

> Will this wording need to change if the implementation does?

実装を変更すると文も変わるものは、実装方法の記述にあたる。項目を削除し、内容を Implementation に移動する案を記載する。
シナリオの名前か step の一部だけが実装方法の記述なら、その部分を操作の目的か画面・出力の文へ書き直す案を記載する。シナリオの値は、`.feature` の書き方の「シナリオの記載内容」の表と比べる。

変更の前と後で結果が同じシナリオは、削除する案を記載する。

### 複数の解釈

Rule の文だけでは読む人によって製品の結果の解釈が分かれる箇所を探す。指摘するのは、計画のシナリオと Questions に結果の記載が無い箇所だけにする。

- Issue・`.feature`・リポジトリの決まり・今の製品の同じ動作から正しい解釈が分かるときは、その解釈を説明するシナリオを記載する
- どれからも分からないときは、利用者への質問と、選択肢ごとの製品の動作を記載する。質問が複数あるときは、影響の大きい順に並べる

計画に結果が記載された振る舞いは、利用者が計画を承認することで決まるので、質問にしない。
解釈が分かれない入力（長い値・記号を含む値など）のシナリオは求めない。Example Mapping は Story の範囲を明確にする目的で例を挙げる。

## Issue の Goal

利用者が承認した計画のとおりに実装すれば Goal を達成できるよう、Issue の Goal を読み、製品の動作を 1 つずつ書き出す。

- 動作ごとに、計画の Rule とシナリオがあるかを確認する。無ければ、追加する Rule とシナリオを記載する
- 計画の Rules が「なし」のときは、Issue の変更がすべて「計画の書き方」の「Rules が不要な変更」の一覧にあるかを確認する。一覧に無い変更があれば、その変更の Rule とシナリオを記載する

## 同じ問題がある箇所

利用者が同じ問題の計画の承認とマージを繰り返さないよう、Issue の不具合と同じ誤りがある箇所を、計画がすべて含むかを確認する。
「同じ問題」の範囲と、箇所の Issue ごとの扱いは、[計画の書き方](../../w-active/references/plan-writing.md) の「同じ問題がある箇所」にある。

1. 計画とコードから不具合の原因を読み取り、同じ誤りに共通する語か形で、リポジトリ全体を検索する
2. 検索の結果の箇所を 1 つずつ読み、同じ誤りがある箇所を計画のシナリオと比べる
3. 計画に無い箇所は、追加する Rule とシナリオと、誤りがあるファイルのパスを 1 箇所ずつ記載する。箇所の Issue が作業中なら、追加せずに、作業中の Issue の番号を記載する

## 計画の書式

BDD の標準に定義の無い書式は、Step 2 で開いた 3 つのページの決まりと比べる。異なる箇所ごとに、修正した文か、移動先の見出しを記載する。

| 対象 | 参照先 |
|:---|:---|
| Rule とシナリオの構文 | `.feature` の書き方の「Rule とシナリオの書き方」 |
| 区分と、`変更前:` の行 | 計画のテンプレートと、`.feature` の書き方の「計画の Rule を写す」 |
| 要件の種類の見出しと、`記載先:` の行 | 計画のテンプレートと、`.feature` の書き方の「Rule を記載する `.feature`」 |
| 作成する `.feature` のパス | `.feature` の書き方の「新しく作成する」 |
| 説明文の行 | `.feature` の書き方の「機能の説明文」 |

区分は、計画の Rule を `.feature` の `Rule:` の文と 1 件ずつ比べて確認する。区分の無い Rule は、`.feature` の文と同じでも構文を比べる。
`記載先:` の行がある Rule は、「廃止」を除いて 1 件ずつ、`.feature` の書き方の次の 2 つの節と比べる。リポの決まりに従って記載した Rule は、リポの決まりと比べる。

- 「共通ルールに記載する Rule の条件」: 該当しない条件が 1 つでもあれば、機能ごとに分割した Rule の文を記載し、`記載先:` の行を省くよう指摘する
- 「記載先の共通ルール」: `記載先:` の共通ルールの種類を、Rule を適用する機能の種類と比べる。異なれば、正しい `記載先:` の行を記載する

「廃止」の Rule と `変更前:` の行は、`.feature` の文を写す箇所なので、`.feature` の文と同じかだけを確認する。
