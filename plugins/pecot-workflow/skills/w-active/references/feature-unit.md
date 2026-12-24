# Feature の単位と名前

変更する機能の `.feature` が無いときに読む。
リポに決まり（`CLAUDE.md`・`.claude/rules/`）か既存の `.feature` があれば、それにそろえる。どちらも無ければ、次の決まりに従う。

Feature は、製品ごとに 1 セット作成する。製品は、ほかと独立して要件を決めるまとまりを指し、パッケージの分け方とは一致しないことがある。1 セットは、次の 3 種類の要件の Feature だけにする。

| 要件の種類 | Feature の単位 | ファイル名 |
|:---|:---|:---|
| 個別の機能要件 | 利用者が使う機能（画面・API・コマンドなど）1 つにつき 1 つ | `<機能の名前>.feature` |
| 共通の機能要件 | 次の項目 1 つにつき 1 つ | `<項目の英語の名前>.feature` |
| 非機能要件 | 次の項目 1 つにつき 1 つ | `<項目の英語の名前>.feature` |

- `.feature` は、製品のディレクトリの直下の `features/` に配置する。リポの製品が 1 つなら、リポのルートの `features/` にする
- 製品が複数あれば、項目のファイル名を `<製品の名前>-<項目の英語の名前>.feature` にする
- 製品が 1 つか複数かをリポから決められないときは、clarify で利用者に聞く

項目は、デジタル庁の標準ガイドライン（DS-100）の第 3 編第 5 章のものを使う。

- 共通の機能要件: `screen`（画面）・`form`（帳票）・`data`（データ）・`external-interface`（外部インタフェース）
- 非機能要件（利用と構成）
  - `usability-accessibility`・`system-architecture`・`scale`・`performance`・`reliability`・`scalability`
  - `upward-compatibility`・`neutrality`・`continuity`・`information-security`・`runtime-environment`
- 非機能要件（移行と運用）
  - `data-management`・`test`・`migration`・`handover`・`training`・`operation`・`maintenance`
