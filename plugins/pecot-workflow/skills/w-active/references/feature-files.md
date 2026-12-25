# `.feature` の書き方

Step 3 で変更する機能の `.feature` が無いとき、Step 4 で計画を書くとき、Step 7 で実装するときに読む。

## 新しく作成する

リポに決まり（`CLAUDE.md`・`.claude/rules/`）か既存の `.feature` があれば、それにそろえる。どちらも無ければ、次の決まりに従う。

### 単位と置き場所

Feature は、製品ごとに 1 セット作成する。製品は、ほかと独立して要件を決めるまとまりを指し、パッケージの分け方とは一致しないことがある。1 セットは、次の 3 種類の要件の Feature だけにする。

| 要件の種類 | Feature の単位 | ファイル名 |
|:---|:---|:---|
| 共通機能要件 | 次の項目 1 つにつき 1 つ | `<項目の英語の名前>.feature` |
| 非機能要件 | 次の項目 1 つにつき 1 つ | `<項目の英語の名前>.feature` |
| 機能要件 | 利用者が使う機能（画面・API・コマンドなど）1 つにつき 1 つ | `<機能の名前>.feature` |

- `.feature` は、製品のディレクトリの直下の `features/` に配置する。リポの製品が 1 つなら、リポのルートの `features/` にする
- 製品が複数あれば、項目のファイル名を `<製品の名前>-<項目の英語の名前>.feature` にする
- 製品が 1 つか複数かをリポから決められないときは、clarify で利用者に聞く

項目は、デジタル庁の標準ガイドライン（DS-100）の第 3 編第 5 章のものを使う。

- 共通機能要件: `screen`（画面）・`form`（帳票）・`data`（データ）・`external-interface`（外部インタフェース）
- 非機能要件（利用と構成）
  - `usability-accessibility`・`system-architecture`・`scale`・`performance`・`reliability`・`scalability`
  - `upward-compatibility`・`neutrality`・`continuity`・`information-security`・`runtime-environment`
- 非機能要件（移行と運用）
  - `data-management`・`test`・`migration`・`handover`・`training`・`operation`・`maintenance`

### ファイルの形

```gherkin
Feature: 注文の履歴

  Rule: 注文の履歴は、新しい注文から順に表示する

    @system
    Scenario: 注文が 2 件あると、新しい注文を先に表示する
      Given 5 月 1 日と 5 月 2 日の注文がある
      When 利用者が注文の履歴を開く
      Then 5 月 2 日の注文、5 月 1 日の注文の順に表示される
```

シナリオのタグには、テストレベルを書く。

## Rule とシナリオ

Rule は、共通機能要件・非機能要件・機能要件の順に決める。

1. 複数の機能に当てはまる条件を、共通機能要件の Rule にする
2. 性能・運用などの条件を、非機能要件の Rule にする
3. 残った、その機能だけの条件を、機能要件の Rule にする

1 と 2 の Rule を記載する `.feature` が無ければ、機能要件の `.feature` より先に作成する。機能要件の `.feature` には、1 と 2 の条件を書かない。

- Rule は、Issue で変わる製品が満たす条件 1 つにする。Issue の Tasks・Acceptance は写さない
- シナリオは、変更の前と後で結果が異なる例だけにする。ネガティブシナリオも、結果が異なるときに書く
- When は、利用者か外部のシステムの操作にする。テスト実行ツールとスクリプトの直接の実行は書かない
- Then は、利用者が観測する出力・状態にする。語と書式は、製品に実在するものだけを使う

## 計画の Rule を写す

計画の Rule の区分は、変更する機能の `.feature` の `Rule:` の文と比べて決める。

| 区分 | `.feature` の変更 |
|:---|:---|
| 新規 | `Rule:` とシナリオを足す |
| 変更 | 既存の `Rule:` の文を、変更後の文に書き換える |
| 廃止 | 既存の `Rule:` と、その下のシナリオを削除する |
| 区分の無い Rule | 既存の `Rule:` の下に、シナリオを足す |

`Rule:` の文に、区分と番号は書かない。テストを作成しないシナリオは写さず、`Rule:` の行だけを足す。
