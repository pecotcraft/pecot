# 19.0.0 (2026-12-31)

### 🚀 Features

- `project_activate` は、読み取ったボードが指定と異なると、設定ファイルを変更せずに失敗する。 ([#1874](https://github.com/pecotcraft/pecot/pull/1874), [#1325](https://github.com/pecotcraft/pecot/issues/1325))
  同じボードの設定ファイルが 2 つ以上あるときと、読み取れない設定ファイルがあるときも失敗する。
  標準の名前の設定ファイルが別のボードを指しているときも、上書きせずに失敗する。

- リポジトリを 2 つ以上つないだスレッドでも、フックが対象のリポジトリの設定を使用する。 ([#1727](https://github.com/pecotcraft/pecot/pull/1727), [#1651](https://github.com/pecotcraft/pecot/issues/1651))
  `.pecot` の作成と `git pull` も、対象のリポジトリで実行する。

- `.pecot/config/hooks-config.json` を git の管理の対象にする。 ([#1727](https://github.com/pecotcraft/pecot/pull/1727), [#1651](https://github.com/pecotcraft/pecot/issues/1651))
  `.pecot/.gitignore` をコミットしているリポジトリでは、`!/config/hooks-config.json` の行を追加する。

- 計画のレビューの手順を、新しいスキル w-plan-review に移動する。利用者も `/pecot-w:w-plan-review <計画のファイル>` で計画のレビューを依頼できる。 ([#1791](https://github.com/pecotcraft/pecot/pull/1791), [#1659](https://github.com/pecotcraft/pecot/issues/1659))
  レビューは BDD の標準を基準にし、Issue の Goal に対する Rule の不足と、計画から製品の動作が 1 つに決まらない箇所も確認する。

- w-active の計画で、複数の機能に共通する Rule だけを共通機能要件に分類する。 ([#1739](https://github.com/pecotcraft/pecot/pull/1739), [#1725](https://github.com/pecotcraft/pecot/issues/1725))
  1 つの機能だけの Rule は、データや外部インタフェースの内容でも、機能要件に分類する。
  w-plan-reviewer は、見出しが要件の種類と異なる Rule を指摘する。

- w-active は、機能の内容と、機能を使用する場面の 2 文の説明文を、`.feature` の `Feature:` の下に記載する。 ([#1770](https://github.com/pecotcraft/pecot/pull/1770), [#1752](https://github.com/pecotcraft/pecot/issues/1752))
  Rule の変更で説明文が機能と一致しなくなると、説明文も変更する。
  作成・変更する説明文は、計画の Rules で承認の前に確認できる。

- w-pr は、PR が既にあるときも、レビューできる PR の Issue のカードを In Review の列に移動する。カードを移動できないときは、原因を報告して停止する。 ([#1805](https://github.com/pecotcraft/pecot/pull/1805), [#1797](https://github.com/pecotcraft/pecot/issues/1797))
  レビューの前に PR が必要な作業では、下書きの PR を作成し、変更がレビューできる状態になると下書きを解除する。利用者が下書きにした PR は、解除してよいかを質問する。

- w-active の計画のシナリオに、実装方法を変更しても変わらない振る舞いだけを記載する。コマンドの行・引数の名前・入力の JSON・戻り値の項目名は、シナリオに記載しない。 ([#1809](https://github.com/pecotcraft/pecot/pull/1809), [#1806](https://github.com/pecotcraft/pecot/issues/1806))
  w-plan-review は、これらの値を含むシナリオがあると、値を除いた修正案を提示する。

- w-pr は、自動レビューが完了していないときと、差分を読んでいないファイルがあるときに、利用者に報告してマージを待つ。 ([#1848](https://github.com/pecotcraft/pecot/pull/1848), [#1836](https://github.com/pecotcraft/pecot/issues/1836))
  `pr_wait` に、失敗しても待ちを続ける CI のチェックを指定する入力 `allowed_failures` を追加する。


### 🩹 Fixes

- 設定ファイルに、ボードの URL（`board_url`）を記録しない。既存の `board_url` は無視する。 ([#1874](https://github.com/pecotcraft/pecot/pull/1874), [#1325](https://github.com/pecotcraft/pecot/issues/1325))
  `project_activate` の次の実行で削除するので、利用者の作業は不要になる。

- GHE.com のリポジトリで、GitHub の API の URL を修正する。 ([#1740](https://github.com/pecotcraft/pecot/pull/1740), [#1406](https://github.com/pecotcraft/pecot/issues/1406))
  review-finish の action は、ワークフローが動作している GitHub の PR にコメントを投稿する。

- npm パッケージを作成する処理のテストを、**git・npm・pnpm の実物を起動しないテスト**に変更する。プラグインの動作は変わらない。 ([#1771](https://github.com/pecotcraft/pecot/pull/1771), [#1408](https://github.com/pecotcraft/pecot/issues/1408))
- Claude Code を Git リポジトリのサブディレクトリで起動しても、MCP サーバのツールが、リポジトリのルートにあるプロジェクトの設定を読むようにする。 ([#1747](https://github.com/pecotcraft/pecot/pull/1747), [#1408](https://github.com/pecotcraft/pecot/issues/1408))
  これまでは、`directory` を省略すると、サブディレクトリの下だけで設定を探し、`project_list` が 0 件を返していた。

- MCP サーバのツールの定義を、ツールごとに 1 つのファイルに分割する。別々のツールを変更する PR は、ソースでコンフリクトしなくなる。 ([#1729](https://github.com/pecotcraft/pecot/pull/1729), [#1610](https://github.com/pecotcraft/pecot/issues/1610))
  ツールの名前・入力・出力と、ワークフローと action の動作は変わらない。

- `gh pr new` や `gh -R owner/repo issue create` も拒否する。 ([#1727](https://github.com/pecotcraft/pecot/pull/1727), [#1651](https://github.com/pecotcraft/pecot/issues/1651))
  `--help` を指定したコマンドと、引用符の中に `gh` のコマンドの文字列があるだけのコマンドは拒否しない。

- Claude Code の一時フォルダを使用するコマンドには、`.pecot/work/` への保存を案内しない。 ([#1727](https://github.com/pecotcraft/pecot/pull/1727), [#1651](https://github.com/pecotcraft/pecot/issues/1651))
- `branch_check` は、前提の Issue が Pending の列にあると、PR がレビュー中でも、作業を開始できない理由を返す。 ([#1865](https://github.com/pecotcraft/pecot/pull/1865), [#1656](https://github.com/pecotcraft/pecot/issues/1656))
  前提の PR のブランチから開始するときは、前提のカードの読み取りの結果を `reads.project_items` に指定する。

- `integration/demo` のようなブランチから作業を始めると、`pr_restack` と `session_show` は、そのブランチを base にする。 ([#1866](https://github.com/pecotcraft/pecot/pull/1866), [#1667](https://github.com/pecotcraft/pecot/issues/1667))
  これまでは、開発ブランチを base にしていた。
  `pr_check` も、このブランチのスタックし直しに `pr_restack` を案内する。

- `pr_check` と `pr_restack` は、親の PR のマージ先のブランチが削除されると、その PR のマージ先を base にする。 ([#1856](https://github.com/pecotcraft/pecot/pull/1856), [#1668](https://github.com/pecotcraft/pecot/issues/1668))
  マージ前に削除されたときは、利用者への確認を案内する。
  これまでは、削除されたブランチを base にしていた。

- 自動レビューの Claude Code のトークンから、コードと Issue の書き込みの権限を削除する。 ([#1857](https://github.com/pecotcraft/pecot/pull/1857), [#1671](https://github.com/pecotcraft/pecot/issues/1671))
  行へのコメントの投稿者は `github-actions[bot]` に変わる。Claude の GitHub App は不要になる。
  ワークフローを更新するには、`workflow_install` を `force: true` で実行する。

- w-plan-reviewer は、計画にある既存の Rule の構文も確認し、誤っていれば正しい文を提示する。 ([#1751](https://github.com/pecotcraft/pecot/pull/1751), [#1738](https://github.com/pecotcraft/pecot/issues/1738))
  w-active は、計画を投稿する前に、すべての Rule とシナリオの構文を確認する。

- 添付の 2 つのツールは、GitHub が github-ops の実行を開始しないとき、合計 3 回まで起動する。 ([#1761](https://github.com/pecotcraft/pecot/pull/1761), [#1753](https://github.com/pecotcraft/pecot/issues/1753))
  3 回とも開始されなければ、3 件の実行の URL を含む失敗を返す。GitHub Enterprise Server での動作は変わらない。

- GitHub が github-ops の実行を開始しないとき、スキルは 1 分後に起動し直し、合計 3 回まで起動する。 ([#1766](https://github.com/pecotcraft/pecot/pull/1766), [#1757](https://github.com/pecotcraft/pecot/issues/1757))
  3 回とも開始されないときは、ワークフローの再配置を案内せず、実行の URL と理由を伝える。

- w-pr がレビューの指摘を「対応不要」と判断したとき、指摘の内容・対応しない理由・PR に残る問題を、指摘ごとに利用者へ報告する。 ([#1780](https://github.com/pecotcraft/pecot/pull/1780), [#1777](https://github.com/pecotcraft/pecot/issues/1777))
  報告では、指摘と計画の Rule を番号だけで示さず、その内容も説明する。

- 外部のシステムの実物を使用するテストを、**main へのマージの後に実行**する。プラグインの動作は変わらない。 ([#1804](https://github.com/pecotcraft/pecot/pull/1804), [#1794](https://github.com/pecotcraft/pecot/issues/1794))
- GraphQL API が状態コード 403 で返したレート制限のエラーを、失敗の種別 `github-rate-limit` に分類する。 ([#1803](https://github.com/pecotcraft/pecot/pull/1803), [#1795](https://github.com/pecotcraft/pecot/issues/1795))
- tracker-sync と github-ops の action は、GitHub への変更の要求の間隔を 1 秒以上にする。 ([#1858](https://github.com/pecotcraft/pecot/pull/1858), [#1796](https://github.com/pecotcraft/pecot/issues/1796))
  `gh` が画像の添付のために送信する要求の間隔は変更しない。
  この 2 つの action と pr_wait は、要求を 1 件ずつ順番に送信する。

- 自動レビューが指摘の一覧を投稿せずに終了すると、review-finish の action が PR にコメントする。 ([#1839](https://github.com/pecotcraft/pecot/pull/1839), [#1828](https://github.com/pecotcraft/pecot/issues/1828))
  w-pr-review は、PR の差分の一部しか読めないときも、読んでいないファイルを記載した指摘の一覧を投稿する。

- テスト環境用の自動レビューと引き継ぎのモデルの設定を、**テスト環境のリポジトリだけに登録**する。プラグインと action の動作は変わらない。 ([#1870](https://github.com/pecotcraft/pecot/pull/1870), [#1862](https://github.com/pecotcraft/pecot/issues/1862))
- ドキュメントサイトのツール・action・ワークフローのページに、何をするものかといつ使用するかの説明を表示する。 ([#1744](https://github.com/pecotcraft/pecot/pull/1744), [#1220](https://github.com/pecotcraft/pecot/issues/1220))
  配布物の動作は変わらない。

- ドキュメントサイトに、スキルのページを追加する。ページには、何をするスキルかといつ使用するかの説明、要件、eval の結果へのリンクを表示する。 ([#1765](https://github.com/pecotcraft/pecot/pull/1765), [#1221](https://github.com/pecotcraft/pecot/issues/1221))
  配布物の動作は変わらない。

### ⚠️  Breaking Changes

- スキル `w-review` の名前を `w-pr-review` に変更し、`/pecot-w:w-review` を廃止する。 ([#1798](https://github.com/pecotcraft/pecot/pull/1798), [#1764](https://github.com/pecotcraft/pecot/issues/1764))
  配置済みの `pecot-review.yml` では、更新するまで自動レビューが機能しない。
  `workflow_install` を `name: "review"`、`force: true` で実行して更新する。

- `app_create` が GitHub App の owner を `repos` のリポジトリから判定し、入力 `owner_type` を廃止する。 ([#1861](https://github.com/pecotcraft/pecot/pull/1861), [#1654](https://github.com/pecotcraft/pecot/issues/1654))
  `owner_type` を指定した呼び出しは失敗するので、指定を削除する。
  読み取れないリポジトリと、別のアカウントに作成された App では、鍵を登録せずに修正の手順を返す。

- `.pecot` に README・CHANGELOG・`hooks-config.json` を自動で作成しない。 ([#1727](https://github.com/pecotcraft/pecot/pull/1727), [#1651](https://github.com/pecotcraft/pecot/issues/1651))
  以前の版が作成したファイルは残るので、不要なら削除する。
  `hooks-config.json` が無いリポジトリでは、フックは既定値で動作する。

- セッション名を設定するフックと、`--no-verify` などを拒否するフックを削除する。 ([#1727](https://github.com/pecotcraft/pecot/pull/1727), [#1651](https://github.com/pecotcraft/pecot/issues/1651))
  `hooks-config.json` の `session-title` と `git-no-verify-check` は使用されないので、削除できる。

- `project_activate` の入力から `owner_type`・`reads.projects`・`reads.views` を削除する。 ([#1874](https://github.com/pecotcraft/pecot/pull/1874), [#1325](https://github.com/pecotcraft/pecot/issues/1325))
  ボードは、題とパスの代わりに、番号と `host`・`owner` か、設定ファイルの名前で指定する。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 18.1.0 (2026-12-28)

### 🚀 Features

- w-active が作成する計画の Rule を、主語から始まる EARS の構文の 1 文で、動作ごとに記載する。 ([#1720](https://github.com/pecotcraft/pecot/pull/1720), [#1715](https://github.com/pecotcraft/pecot/issues/1715))
  シナリオの名前と Given・When・Then の構文も決め、w-plan-reviewer が、構文の異なる文に修正後の文を示す。


### 🩹 Fixes

- 開発用の設定が読む、テストの規則とレポーターのパスを変更する。配布物の動作は変わらない。 ([#1714](https://github.com/pecotcraft/pecot/pull/1714), [#1688](https://github.com/pecotcraft/pecot/issues/1688))
- npm のパッケージの README で、仕様を掲載するサイトの呼び方を「ドキュメントサイト」に変更する。動作は変わらない。 ([#1721](https://github.com/pecotcraft/pecot/pull/1721), [#1688](https://github.com/pecotcraft/pecot/issues/1688))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 18.0.1 (2026-12-27)

### 🩹 Fixes

- 利用者の GitHub のテンプレートを使うときの題や base の説明を、pecot のテンプレートの「フィールド:」の参照に変更する。 ([#1686](https://github.com/pecotcraft/pecot/pull/1686), [#1683](https://github.com/pecotcraft/pecot/issues/1683))
  frontmatter に記載する値は変わらない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 18.0.0 (2026-12-26)

### 🚀 Features

- w-breakdown が、Spec Kit の git 拡張を無効にし、preset `pecot-workflow` を追加して分解する。tasks の後に analyze を実行する。 ([#1631](https://github.com/pecotcraft/pecot/pull/1631), [#1625](https://github.com/pecotcraft/pecot/issues/1625))
  w-active が、tasks.md の最後のタスクの実装の後に converge を実行する。Spec Kit 1.4.8 以上が要る。

- 計画の Rules を「なし」にするのは、変更がすべて「Rules が不要な変更」の一覧にある Issue だけにする。 ([#1572](https://github.com/pecotcraft/pecot/pull/1572), [#1567](https://github.com/pecotcraft/pecot/issues/1567))
  計画で作成する Feature を、機能要件・共通機能要件・非機能要件の 3 種類だけにする。

- w-ready と w-backlog は、起票したスレッドの名前を Issue の番号で始まる名前に変更する。 ([#1591](https://github.com/pecotcraft/pecot/pull/1591), [#1583](https://github.com/pecotcraft/pecot/issues/1583))
  c-start と c-patrol は、起票だけを行ったスレッドを、Issue の作業をしているスレッドとして扱わない。

- `/pecot-w:w-active` は、画面・帳票・データ・外部インタフェースの事項を決めるビジネスルールを、共通機能要件の `.feature` に記載する。 ([#1598](https://github.com/pecotcraft/pecot/pull/1598), [#1590](https://github.com/pecotcraft/pecot/issues/1590))
  機能要件の `.feature` には、1 つの機能のビジネスルールだけを記載する。

- 計画の承認の依頼で、スレッドの返信に計画の本文を書かず、2〜3 文の説明と計画のコメントへのリンクを書く。 ([#1598](https://github.com/pecotcraft/pecot/pull/1598), [#1590](https://github.com/pecotcraft/pecot/issues/1590))
  プロジェクトのチャットの「プランが届いています」のリンク先も、計画のコメントに変更する。

- 計画のコメントの Rules で、Rule を機能要件・共通機能要件・非機能要件の見出しの下に記載する。 ([#1624](https://github.com/pecotcraft/pecot/pull/1624), [#1618](https://github.com/pecotcraft/pecot/issues/1618))
  Rule の見出しは h4、シナリオの見出しは h5 になる。PR の本文の Verified にも、同じ見出しを記載する。
  PR の本文の節の順を、Summary・Changes・Risks・Verified に変更する。

- 依頼か `CLAUDE.md`・`.claude/rules/` で指定すると、Issue と PR の本文を、 ([#1587](https://github.com/pecotcraft/pecot/pull/1587), [#1173](https://github.com/pecotcraft/pecot/issues/1173))
  リポの GitHub のテンプレートの見出しで作成する。指定が無いときの本文は変わらない。


### 🩹 Fixes

- MCP サーバの npm パッケージに依存のパッケージを同梱し、公開した時点のバージョンの依存をインストールする。 ([#1675](https://github.com/pecotcraft/pecot/pull/1675), [#1629](https://github.com/pecotcraft/pecot/issues/1629))
  pecot-tools と pecot-workflow のリリースも、依存に high 以上の脆弱性があると中止する。

- MCP ツール `pr_check` は、親の PR がマージ済みのときに、開発ブランチではなく親の PR のマージ先を PR の base として確認する。 ([#1666](https://github.com/pecotcraft/pecot/pull/1666), [#1646](https://github.com/pecotcraft/pecot/issues/1646))
  スタック先の Issue の無い記録では、`.pecot-base` の記録のブランチを PR の base として確認する。

- `engines.node` と、ワークフローが導入する Node.js のバージョンを更新する。 ([#1664](https://github.com/pecotcraft/pecot/pull/1664), [#1647](https://github.com/pecotcraft/pecot/issues/1647))
  脆弱性を修正した 24.24.0 以降の 24 系か、26.15.1 以降にする。

- `openWorldHint` を、GitHub と git の remote への接続の有無に合わせる。`pr_check` は `false` を返さない。 ([#1677](https://github.com/pecotcraft/pecot/pull/1677), [#1650](https://github.com/pecotcraft/pecot/issues/1650))
  `project_*` の 3 つ・`session_start`・`workflow_doctor`・`workflow_install` は `false` を返す。
  `session_show` の説明も修正する。

- app_create のシステムテストとシステム統合テストを追加する。ツールの動作は変わらない。 ([#1608](https://github.com/pecotcraft/pecot/pull/1608), [#1560](https://github.com/pecotcraft/pecot/issues/1560))
- 配布物のテストが、MCP サーバのツール名を、インタフェース定義書と比べるように変更する。プラグインの動作は変わらない。 ([#1612](https://github.com/pecotcraft/pecot/pull/1612), [#1603](https://github.com/pecotcraft/pecot/issues/1603))
- 開発用の target `eval-records` が読む、eval の実行の記録のパスを変更する。配布物の動作は変わらない。 ([#1613](https://github.com/pecotcraft/pecot/pull/1613), [#1604](https://github.com/pecotcraft/pecot/issues/1604))
- MCP ツール `issue_check` の `method` から `update` を削除する。 ([#1607](https://github.com/pecotcraft/pecot/pull/1607), [#1320](https://github.com/pecotcraft/pecot/issues/1320))
  既存の Issue は、`issue_check` を通さずに公式の MCP の `issue_write` で変更する。

- `issue_check` は、公式の MCP がエラーで返す値の誤りを確認しない。 ([#1607](https://github.com/pecotcraft/pecot/pull/1607), [#1320](https://github.com/pecotcraft/pecot/issues/1320))
  対象は `type`・`assignees`・`milestone`・`issue_fields` と、ボードのフィールドの値（`pecot-status` を除く）。

- `issue_check` で `parent_owner` と `parent_repo` を省略すると、起票先のリポの Epic として扱う。 ([#1607](https://github.com/pecotcraft/pecot/pull/1607), [#1320](https://github.com/pecotcraft/pecot/issues/1320))
- MCP ツール `issue_comment_check` を削除する。許可の設定にこの名前があれば、その行を削除できる。 ([#1595](https://github.com/pecotcraft/pecot/pull/1595), [#1321](https://github.com/pecotcraft/pecot/issues/1321))
  `pecot-review.yml`（版 13）と `pecot-handoff.yml`（版 9）の許可からも削除する。再配置は任意とする。

- w-ready は、作成したサブタスクを Ready の Issue の前提に追加すると、その Issue を Blocked の列に移動する。 ([#1617](https://github.com/pecotcraft/pecot/pull/1617), [#1322](https://github.com/pecotcraft/pecot/issues/1322))
  マージを待つ必要があれば、番号と理由を本文に追加する。

- `branch_check` が表示する、前提のブランチの上にスタックする操作の案内から、`issue_check` が受け付けない `method: update` を削除する。 ([#1617](https://github.com/pecotcraft/pecot/pull/1617), [#1322](https://github.com/pecotcraft/pecot/issues/1322))
- MCP ツール `pr_check` から、PR をマージする前の確認（`method: merge`）と、stash が残っているかの確認を削除する。 ([#1622](https://github.com/pecotcraft/pecot/pull/1622), [#1323](https://github.com/pecotcraft/pecot/issues/1323))
  `pr_check` は、PR の作成（`create`）と変更（`update`）の前だけに呼び出す。

- MCP ツール `pr_restack` から、入力 `check` と出力の `cause`・`pullRequest` を削除する。 ([#1640](https://github.com/pecotcraft/pecot/pull/1640), [#1324](https://github.com/pecotcraft/pecot/issues/1324))
  親の PR のマージ先が開発ブランチ以外なら、そのブランチへスタックし直す。
  利用者が開始した rebase の途中では、rebase を変更せずに停止する。

- 共通の振る舞いの項目を定義書から削除し、同じ振る舞いをシナリオのテストで確認する。プラグインの動作は変わらない。 ([#1498](https://github.com/pecotcraft/pecot/pull/1498), [#1337](https://github.com/pecotcraft/pecot/issues/1337))
- git の操作の要件を Rule に合意し直し、シナリオのテストを追加する。 ([#1544](https://github.com/pecotcraft/pecot/pull/1544), [#1368](https://github.com/pecotcraft/pecot/issues/1368))
  プラグインと action の動作は変わらない。

- action とワークフローのシナリオを pecot-actions の project に移動し、開発用の設定を修正する。 ([#1499](https://github.com/pecotcraft/pecot/pull/1499), [#1484](https://github.com/pecotcraft/pecot/issues/1484))
  プラグインと action の動作は変わらない。

- `app_create` は、組織に secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` だけがあるときも、App を作成せずにエラーを返す。 ([#1592](https://github.com/pecotcraft/pecot/pull/1592), [#1316](https://github.com/pecotcraft/pecot/issues/1316))
  以前は App を作成し、組織の secret を上書きしていた。

- MCP ツール `board_check` を削除する。カードの列と `Status` は、公式の MCP の `projects_write` で変更する。 ([#1586](https://github.com/pecotcraft/pecot/pull/1586), [#1317](https://github.com/pecotcraft/pecot/issues/1317))
  許可の設定に `board_check` を記載しているときは、その行を削除する。

- `branch_check` の振る舞いを、公開サイトの要件として記載する。 ([#1578](https://github.com/pecotcraft/pecot/pull/1578), [#1319](https://github.com/pecotcraft/pecot/issues/1319))
  ツールの説明文にある `base` の記載を、実際の動作に合わせて修正する。確認の結果は変わらない。

### ⚠️  Breaking Changes

- MCP ツール `board_show` の名前を `issue_judge` に変更し、入力 `json` と `repo` を削除する。 ([#1580](https://github.com/pecotcraft/pecot/pull/1580), [#1318](https://github.com/pecotcraft/pecot/issues/1318))
  旧名は呼び出せず、`json` と `repo` の指定は `invalid-input` で失敗する。
  許可の一覧の `board_show` は `issue_judge` に変更する。

- `project_link`・`project_set`・`project_unset` を削除する。 ([#1589](https://github.com/pecotcraft/pecot/pull/1589), [#1328](https://github.com/pecotcraft/pecot/issues/1328))
  リポジトリの登録と `aggregation_repo` は、`.pecot/config/projects/` の設定ファイルを直接変更する。

- MCP ツール `issue_dependency_check` を削除する。 ([#1617](https://github.com/pecotcraft/pecot/pull/1617), [#1322](https://github.com/pecotcraft/pecot/issues/1322))
  許可の設定に、このツールの行があれば削除できる。
  Issue の前提は、公式の MCP の `issue_dependency_write` で直接変更する。

- `/pecot-w:w-quick` を削除する。Issue の無い作業は、大小を問わず `/pecot-w:w-ready` に依頼する。 ([#1598](https://github.com/pecotcraft/pecot/pull/1598), [#1590](https://github.com/pecotcraft/pecot/issues/1590))
  「直して」の依頼では計画の承認の依頼まで進み、「起票して」の依頼では起票で終了する。
  親の Epic はエージェントが判断し、該当が無ければ親の無い Issue を作成する。

- `session_start` の引数 `reads` と、結果の `leftovers` を削除する。前の PR の手元の片付けの残りは確認しない。 ([#1598](https://github.com/pecotcraft/pecot/pull/1598), [#1590](https://github.com/pecotcraft/pecot/issues/1590))
  マージの後の片付けは、`/pecot-w:w-pr` が行う。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 17.0.0 (2026-12-24)

### 🚀 Features

- w-pr のスクリプト 4 つを、MCP のツール `pr_wait`・`pr_attachment_render`・`pr_attachment_create` に置き換える。 ([#1441](https://github.com/pecotcraft/pecot/pull/1441), [#1434](https://github.com/pecotcraft/pecot/issues/1434))
  `app_create` は gh を実行せず、REST API で鍵を登録する。Playwright MCP は `file://` の URL を開ける。

- 計画のコメントに見出し `Implementation` を追加し、実装方法の内容をその下にだけ記載する。 ([#1439](https://github.com/pecotcraft/pecot/pull/1439), [#1436](https://github.com/pecotcraft/pecot/issues/1436))
  決定のカードは振る舞いの判断だけを聞く。
  w-plan-reviewer は、シナリオを BDD の定義と、実装方法を標準と最新の方法と比べる。

- `workflow_doctor` は、GitHub App の権限の不足と、前の名前の鍵の登録を、対処の手順と合わせて報告する。 ([#1447](https://github.com/pecotcraft/pecot/pull/1447), [#1106](https://github.com/pecotcraft/pecot/issues/1106))
  github-ops の `workflow-doctor` は、App のインストールの権限と、鍵の登録の有無を返す。
  `pecot-github-ops.yml` の雛形の版は 8 になるので、`workflow_install` で更新する。


### 🩹 Fixes

- プラグインとライブラリの中の **スクリプトの場所** の変更に合わせて、build とリリースの設定を修正する。動作は変わらない。 ([#1449](https://github.com/pecotcraft/pecot/pull/1449), [#1430](https://github.com/pecotcraft/pecot/issues/1430))
- リポの中の **CI とリリースのスクリプトの場所** の変更に合わせて、build とリリースの設定を修正する。動作は変わらない。 ([#1446](https://github.com/pecotcraft/pecot/pull/1446), [#1430](https://github.com/pecotcraft/pecot/issues/1430))
- 開発用の `sandbox-sweep.sh` が、テスト環境の commit の数にかかわらずワークフローのファイルを復元する。 ([#1443](https://github.com/pecotcraft/pecot/pull/1443), [#1440](https://github.com/pecotcraft/pecot/issues/1440))
  プラグインの動作は変わらない。

- 開発用の設定で、CI のテスト環境を片付けるスクリプトを `test-features-system` の入力に追加する。プラグインの動作は変わらない。 ([#1444](https://github.com/pecotcraft/pecot/pull/1444), [#1442](https://github.com/pecotcraft/pecot/issues/1442))
- 開発用の設定で、**テスト環境のワークフローの写し** を自動で更新する。プラグインと action の動作は変わらない。 ([#1466](https://github.com/pecotcraft/pecot/pull/1466), [#1445](https://github.com/pecotcraft/pecot/issues/1445))
- 開発用の `test-features-sandbox` の入力に、CI のテスト環境を選ぶスクリプトと一覧を追加する。 ([#1454](https://github.com/pecotcraft/pecot/pull/1454), [#1448](https://github.com/pecotcraft/pecot/issues/1448))
  プラグインの動作は変わらない。

- 開発用: テスト環境につなぐテストが、CI では PR が変更した Scenario だけを実行する（配布物の動作は変わらない） ([#1470](https://github.com/pecotcraft/pecot/pull/1470), [#1453](https://github.com/pecotcraft/pecot/issues/1453))
- 開発用の設定で、**`.feature` と step 定義の置き場所** を、project の直下の `features/` に変更する。 ([#1473](https://github.com/pecotcraft/pecot/pull/1473), [#1453](https://github.com/pecotcraft/pecot/issues/1453))
  pecot-workflow の PR のテンプレートの例は、`.feature` のパスを `features/` に変更する。
  プラグインの動作は変わらない。

- 開発用の設定で、**MCP サーバのソースを変更した PR** でも、GitHub につなぐテストを実行する。 ([#1474](https://github.com/pecotcraft/pecot/pull/1474), [#1453](https://github.com/pecotcraft/pecot/issues/1453))
  プラグインの動作は変わらない。

- 開発用の設定で、**テスト環境につなぐテストの target** を変更する。 ([#1460](https://github.com/pecotcraft/pecot/pull/1460), [#1453](https://github.com/pecotcraft/pecot/issues/1453))
  pecot-workflow の target の名前を `test-features-github` にし、入力が同じときは前の結果を使用する。
  プラグインの動作は変わらない。

- 開発用の設定で、**テストの target の名前** を `test-<分類>` の形にそろえる。 ([#1468](https://github.com/pecotcraft/pecot/pull/1468), [#1458](https://github.com/pecotcraft/pecot/issues/1458))
  分類は `mcp`・`skills`・`hooks`・`release`・`features`・`assets`・`docs`・`lib` の 8 つにする。
  プラグインの動作は変わらない。

- github-ops の `workflow-doctor` は、名前の一覧を読むトークンを自分で発行し、実行に入力の警告が表示されなくなる。 ([#1472](https://github.com/pecotcraft/pecot/pull/1472), [#1462](https://github.com/pecotcraft/pecot/issues/1462))
  `pecot-github-ops.yml` の雛形の版は 9 になるので、`workflow_install` で更新する。

- 開発用の設定で、**CI のシステム統合テストのリポ** を run が作成し、終了後に削除する。プラグインの動作は変わらない。 ([#1471](https://github.com/pecotcraft/pecot/pull/1471), [#1469](https://github.com/pecotcraft/pecot/issues/1469))
- スキルの SKILL.md と references の形をそろえる。手順は変更しない。 ([#1490](https://github.com/pecotcraft/pecot/pull/1490), [#1480](https://github.com/pecotcraft/pecot/issues/1480))
  特定の場面でだけ使う手順を references に移し、100 行を超える references に目次を追加する。

### ⚠️  Breaking Changes

- github-ops とボードの同期は、GitHub App の鍵を `PECOT_WORKFLOW_APP_*` の 1 組から読む。 ([#1438](https://github.com/pecotcraft/pecot/pull/1438), [#1105](https://github.com/pecotcraft/pecot/issues/1105))
  `PECOT_AGENT_APP_*`・`PECOT_BOARD_SYNC_APP_*` は読まないので、ワークフローの更新の前に新しい名前で登録する。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 16.2.0 (2026-12-22)

### 🚀 Features

- PR の CI で、システムテストとシステム統合テストの Scenario を実行する。 ([#1415](https://github.com/pecotcraft/pecot/pull/1415), [#1402](https://github.com/pecotcraft/pecot/issues/1402))
  pecot-tools は、ECR・RDS・EC2 の存在しない資源のエラーを、対象が無いことを示すエラーとして返す。
  pecot-handoff.yml は、変数 PECOT_HANDOFF_ALLOWED_BOTS に名前を並べた bot の PR も引き継ぐ。


### 🩹 Fixes

- w-backlog の起票の前のカードの選択肢「直しを伝える」を「修正を依頼する」に修正する。 ([#1387](https://github.com/pecotcraft/pecot/pull/1387), [#1354](https://github.com/pecotcraft/pecot/issues/1354))
  起票するスキルは、`CLAUDE.md` や `.claude/rules/` の決まりで指定した pecot-lane も設定する。

- 計画のシナリオのテストを、テストレベルの役割で選ぶ。外部のシステムとのやり取りを足す・変える Rule には、システムテストとシステム統合テストの両方を選ぶ。 ([#1404](https://github.com/pecotcraft/pecot/pull/1404), [#1400](https://github.com/pecotcraft/pecot/issues/1400))
  `test-features` は、システム統合テストの Scenario を実行しない。

- 計画のシナリオのテストで、システムテストは外部のシステムをすべてテストダブルに替える。描画など、製品の結果を外部のシステムが作る操作は、システム統合テストで出力の中身も確かめる。 ([#1412](https://github.com/pecotcraft/pecot/pull/1412), [#1403](https://github.com/pecotcraft/pecot/issues/1403))
- pecot-actions のワークフローを、actions/workflows/ と pecot-workflow の cli/workflows/ に置く。 ([#1423](https://github.com/pecotcraft/pecot/pull/1423), [#1418](https://github.com/pecotcraft/pecot/issues/1418))
  workflow_install・workflow_doctor の説明も、ワークフローとして書き直す。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 16.1.0 (2026-12-21)

### 🚀 Features

- 自動レビューの指摘の印 `[cuj]` を `[scenario]` に替え、指摘の一覧の Disposition の表を削除する。 ([#1385](https://github.com/pecotcraft/pecot/pull/1385), [#1360](https://github.com/pecotcraft/pecot/issues/1360))
  スキルの手順書の CUJ の語をシナリオに替え、`cuj-run.md` を `scenario-run.md` に改名する。

- w-handoff は、前提の設定や specs/ のパスの有無にかかわらず、PR の変更の影響を受けるサブタスクにマージを知らせる。 ([#1391](https://github.com/pecotcraft/pecot/pull/1391), [#1355](https://github.com/pecotcraft/pecot/issues/1355))
  引き継ぎの雛形の版を handoff 7 にし、使わなくなった前提の読み取りのツールの許可を外す。

- w-issueize は、範囲と前提の確認のカードと、前提の食い違いの確認のカードを表示せずに Issue を作成する。 ([#1388](https://github.com/pecotcraft/pecot/pull/1388), [#1356](https://github.com/pecotcraft/pecot/issues/1356))

### 🩹 Fixes

- w-active と w-quick は、計画のシナリオのテストがパスしたら、利用者の依頼を待たずに w-pr を起動して PR を作成する。 ([#1380](https://github.com/pecotcraft/pecot/pull/1380), [#1357](https://github.com/pecotcraft/pecot/issues/1357))
- スキルの手順書で、決定のカードの選択肢の説明を指す「動きの欄」という言い方を「選択肢の説明」に修正する。 ([#1376](https://github.com/pecotcraft/pecot/pull/1376), [#1358](https://github.com/pecotcraft/pecot/issues/1358))
- w-active と w-quick は、計画の前に `.feature` の `Rule:` を読み、 ([#1382](https://github.com/pecotcraft/pecot/pull/1382), [#1381](https://github.com/pecotcraft/pecot/issues/1381))
  計画の Rule の見出しに区分（新規・変更・廃止）を記載する。
  計画のシナリオには、テストレベルを書かない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 16.0.0 (2026-12-18)

### 🩹 Fixes

- w-active は、計画のレビューの報告に利用者の判断を要する事項があれば、計画の投稿より先に、決定のカードで聞く。 ([#1267](https://github.com/pecotcraft/pecot/pull/1267), [#1252](https://github.com/pecotcraft/pecot/issues/1252))
  clarify で答えの出た事項は聞き直さず、計画を投稿して承認のカードを出す。
  w-active は、承認のカードを出す前に、手順のページを開いてカードの `Status` を `Needs Attention` に変更する。

- w-quick は、承認のカードを表示する前に、カードの `Status` を `Needs Attention` に変更する。 ([#1273](https://github.com/pecotcraft/pecot/pull/1273), [#1269](https://github.com/pecotcraft/pecot/issues/1269))
  ボードの `Status` に `Needs Attention` の選択肢が無ければ、変更せずに承認のカードを表示する。

- w-active と w-quick は、計画の Rules に、Issue で変わる振る舞いの Rule だけを記載する。 ([#1369](https://github.com/pecotcraft/pecot/pull/1369), [#1274](https://github.com/pecotcraft/pecot/issues/1274))
  シナリオは、変更の前と後で結果が異なる例だけにする。変更の前と同じ振る舞いを確かめる Rule とシナリオは、計画に含めない。

- w-active と w-quick は、承認の後に Rule を足すときの合意のカードの選択肢を「合意する」と「修正を依頼する」にする。 ([#1372](https://github.com/pecotcraft/pecot/pull/1372), [#1353](https://github.com/pecotcraft/pecot/issues/1353))
  計画のシナリオには、ポジティブシナリオを 1 つ以上含め、ネガティブシナリオも、変更の前と後で結果が異なるときに含める。

- エージェントが読む文書とテストの題・コメントの用語を、**ISTQB の語**（コンポーネントテスト・リグレッション・カバレッジなど）にそろえる。 ([#1375](https://github.com/pecotcraft/pecot/pull/1375), [#1374](https://github.com/pecotcraft/pecot/issues/1374))

### ⚠️  Breaking Changes

- スキル w-onboarding を削除した。`/pecot-w:w-onboarding` は使えなくなる。 ([#1268](https://github.com/pecotcraft/pecot/pull/1268), [#1211](https://github.com/pecotcraft/pecot/issues/1211))
  w-backlog は、集約リポジトリが未設定のときに、`project_set`（`key: "aggregation_repo"`）で設定するよう案内する。
  c-start は、設定ファイルのないリポジトリについて、直し方を案内しない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 15.0.0 (2026-12-16)

### 🚀 Features

- w-quick・w-active は、システムテストとシステム統合テストを、計画で合意した Rule のシナリオとしてだけ作成する。 ([#1243](https://github.com/pecotcraft/pecot/pull/1243), [#1218](https://github.com/pecotcraft/pecot/issues/1218))
  コンポーネントテストとコンポーネント統合テストは、計画の Rules に無い振る舞いにも作成する。
  w-plan-reviewer は、Rule の見出しの外にあるシステムテストとシステム統合テストのシナリオを指摘する。

- w-quick・w-active は、計画の承認の後で Rules に無いシステムテストかシステム統合テストが要るとき、作成する前に利用者の合意を得る。 ([#1251](https://github.com/pecotcraft/pecot/pull/1251), [#1222](https://github.com/pecotcraft/pecot/issues/1222))
  追加する Rule とシナリオを決定のカードで示し、利用者が直し方を伝えたときは、書き直して聞き直す。
  合意した Rule とシナリオは、計画のコメントの Rules に足す。

- w-quick・w-active は、シナリオの合意のカードを出さず、clarify の後に計画を書く。 ([#1241](https://github.com/pecotcraft/pecot/pull/1241), [#1239](https://github.com/pecotcraft/pecot/issues/1239))
  計画の全文をスレッドの返信にも書いてから、承認のカードを出す。
  c-start の「プランが届いています」の行は、計画を書いたスレッドへリンクする。

- エージェントが指示として読む文書で変わるシナリオは、実装の後に、変更した文書を読み込んだ子の Claude Code を 1 度起動して確かめる。 ([#1248](https://github.com/pecotcraft/pecot/pull/1248), [#1242](https://github.com/pecotcraft/pecot/issues/1242))
  PR の Verified のそのシナリオの節には、起動のコマンドと出力の返信とツールの呼び出しを載せる。
  SKILL.md の語や見出しの順だけを照合するテストを削除した。


### 🩹 Fixes

- w-pr は、PR を作成する前に、変更が画像の対象かを判定し、対象なら結果の画像を撮る。 ([#1256](https://github.com/pecotcraft/pecot/pull/1256), [#1189](https://github.com/pecotcraft/pecot/issues/1189))
  `screenshot` に理由を記載するのは、対象外の変更のときと、w-pr が画像を作成できなかったときか、w-pr が PR に画像を添付できなかったときに限る。

- push 先のブランチが決まっているとき、w-quick・w-active・w-breakdown は Issue のブランチを作る前にそのブランチを確認する。 ([#1259](https://github.com/pecotcraft/pecot/pull/1259), [#1190](https://github.com/pecotcraft/pecot/issues/1190))
  remote にあるか、手元のそのブランチに base からの commit があれば、利用者に伝えて止まる。

- w-ready は、親の Epic・Tracker とそのサブタスクを読んでから、ボードのカードの列で配下のサブタスクを確かめる。 ([#1263](https://github.com/pecotcraft/pecot/pull/1263), [#1192](https://github.com/pecotcraft/pecot/issues/1192))
  配下に同じ内容のサブタスクがあれば、その番号と列を示し、起票の内容を作らない。

- スキル w-help を削除した。スキルが読む手順は、使うスキルの references に、そのスキルが使う節だけを写した。 ([#1264](https://github.com/pecotcraft/pecot/pull/1264), [#1210](https://github.com/pecotcraft/pecot/issues/1210))
  gh のコマンドを拒否したフックの案内は、手順の場所として w-help のファイルでなく、`/pecot-w:w-pr` などのスキルを示す。
  Issue の雛形の起票ルールの行を削除し、自由形式の Issue の本文の末尾の定型の行から w-help のパスを外した。

- w-active・w-quick は、計画の Rule を、Issue で変わる製品が満たす条件で書く。 ([#1245](https://github.com/pecotcraft/pecot/pull/1245), [#1238](https://github.com/pecotcraft/pecot/issues/1238))
  w-plan-reviewer は、製品が満たす条件でない Rule を差し戻す。

- w-active・w-quick は、計画の承認を受けたとき、Issue に開いた PR がリンクされていればカードの `Status` を `In Progress` にする。 ([#1257](https://github.com/pecotcraft/pecot/pull/1257), [#1253](https://github.com/pecotcraft/pecot/issues/1253))
  開いた PR が無ければ、これまでどおり `Todo` にする。

- `app_create` の App の既定の名前を `pecot-workflow-<owner>` に、鍵の名前を `PECOT_WORKFLOW_APP_*` に変更する。 ([#1266](https://github.com/pecotcraft/pecot/pull/1266), [#1265](https://github.com/pecotcraft/pecot/issues/1265))
  前の版の `PECOT_APP_*` の鍵は読まず、登録済みとしても扱わない。

- CUJ のテスト環境のリポの clone を、作業中のリポの外の `${XDG_CACHE_HOME:-~/.cache}/pecot/cuj/` の下に作成する。 ([#1258](https://github.com/pecotcraft/pecot/pull/1258), [#1175](https://github.com/pecotcraft/pecot/issues/1175))
  子の Claude Code は、作業中のリポの `CLAUDE.md` と `.claude/rules/` を読み込まない。
  clone は、PR がマージされた後の片付けで削除する。

### ⚠️  Breaking Changes

- `issue_check`・`issue_comment_check`・`pr_check` は本文を雛形と照合しなくなった。 ([#1262](https://github.com/pecotcraft/pecot/pull/1262), [#1172](https://github.com/pecotcraft/pecot/issues/1172))
  引数 `template`・`template_text`・`screenshot` を削除し、指定するとエラーになる。
  review-finish の action も作成したコメントを照合しなくなった。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 14.1.0 (2026-12-16)

### 🚀 Features

- w-quick・w-active は、変更するものの種類でシナリオとそのテストの要否を決める。 ([#1234](https://github.com/pecotcraft/pecot/pull/1234), [#1232](https://github.com/pecotcraft/pecot/issues/1232))
  コードはシナリオとテストを作成し、エージェントが指示として読む文書はシナリオだけに合意する。
  README など人だけが読む文書はシナリオを書かない。


### 🩹 Fixes

- w-pr は、変更内容を確かめる `git status`・`git log`・`git diff` を 1 つずつ実行し、Red と Green の出力のファイルを Read ツールで読む。 ([#1230](https://github.com/pecotcraft/pecot/pull/1230), [#1196](https://github.com/pecotcraft/pecot/issues/1196))
- 計画のシナリオのテストレベルの選び方に、テストピラミッドの段の順を記載した。 ([#1226](https://github.com/pecotcraft/pecot/pull/1226), [#1217](https://github.com/pecotcraft/pecot/issues/1217))
  段は下から、コンポーネントテスト・コンポーネント統合テスト・システムテスト・システム統合テストの順になる。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 14.0.0 (2026-12-14)

### 🚀 Features

- w-active・w-quick に、シナリオに合意する発見の Step と、テストを先に commit する実装の手順を追加する。 ([#1121](https://github.com/pecotcraft/pecot/pull/1121), [#1095](https://github.com/pecotcraft/pecot/issues/1095))
  計画のテンプレートの `### E2E` は `### Scenarios` と `### Verification` に変わり、PR の Verified はシナリオごとの節になる。

- MCP ツール `app_create` を追加した。GitHub App を作成し、鍵を組織かリポの Actions に登録する。 ([#1124](https://github.com/pecotcraft/pecot/pull/1124), [#1103](https://github.com/pecotcraft/pecot/issues/1103))
  秘密鍵は会話と結果に含めない。ツールの打ち切りを 15 分にした。

- 実行の target の名前を、`test-cuj`・`test-eval` から `test-features-system` に改めた。 ([#1146](https://github.com/pecotcraft/pecot/pull/1146), [#1139](https://github.com/pecotcraft/pecot/issues/1139))
  エージェントの判断で Then が決まる Scenario には `@eval` のタグを付け、複数回の実行の score を閾値と比べて判定するようにした。
  計画のレビューは、この判定になっていない Scenario を指摘する。

- 計画のコメントを Story・Rules・Questions の h2 にし、シナリオごとに Given・When・Then の語の後ろに文を続けて書く形にした。 ([#1147](https://github.com/pecotcraft/pecot/pull/1147), [#1140](https://github.com/pecotcraft/pecot/issues/1140))
  計画の見出しと折りたたみのチェックと、CUJ の「流す先」の項目を削除した。
  Questions には、決定のカードの問いと選ばれた案をそのまま写す形にした。

- 計画のシナリオのテストレベルを、JSTQB の名前で `（システムテスト）` の形で書くようにした。 ([#1167](https://github.com/pecotcraft/pecot/pull/1167), [#1158](https://github.com/pecotcraft/pecot/issues/1158))
  w-plan-reviewer は、4 つのテストレベルのどれでもないシナリオも指摘する。
  スキルの「試験環境」「検証用のリポ」を「テスト環境」「テスト環境のリポ」に改めた。

- Epic の本文には目的と利用者にとっての変化だけを記載し、依頼から範囲が読み取れないときは本文を書く前に聞く。w-backlog は、題と本文を示して決定のカードで確かめてから起票する。 ([#1169](https://github.com/pecotcraft/pecot/pull/1169), [#1159](https://github.com/pecotcraft/pecot/issues/1159))
  c-start は、利用者の発言を引用してスレッドに w-backlog での Epic の起票を依頼する。

- w-pr が作成する PR の Verified に、計画の Rule とシナリオの見出しを同じ文と階層で写し、各シナリオの下に Red と Green の出力を載せる。 ([#1184](https://github.com/pecotcraft/pecot/pull/1184), [#1164](https://github.com/pecotcraft/pecot/issues/1164))
  計画の Rules が「なし」なら、シナリオを省いた理由を 1 行で記載する。

- w-ready は、サブタスクの Issue を作る前に、題と本文の全文を返信に書き、この内容で起票してよいかを決定のカードで聞く。 ([#1170](https://github.com/pecotcraft/pecot/pull/1170), [#1166](https://github.com/pecotcraft/pecot/issues/1166))
  依頼と Epic から、サブタスクで扱う内容を読み取れないときは、題と本文を書く前に、決定のカードで詳細を聞く。
  Claude が題と本文を示した決定のカードで起票を提案し、利用者が起票を選んだときは、聞き直さずに Issue を作る。


### 🩹 Fixes

- README と npm のパッケージの README を、公開サイトの各プラグインのページへの案内だけにした。 ([#996](https://github.com/pecotcraft/pecot/pull/996), [#992](https://github.com/pecotcraft/pecot/issues/992))
  ツールの仕様は、公開サイトの定義書にある。

- 配る雛形の claude-code-action を v1.0.290 に、create-github-app-token を v3.4.0 に上げた。 ([#1019](https://github.com/pecotcraft/pecot/pull/1019), [#1009](https://github.com/pecotcraft/pecot/issues/1009))
  雛形の 1 行目の版は変えていない。

- w-help の **CUJ の実行方法** に、作業ツリーで build した MCP サーバを子の CLI に渡す手順を足した。 ([#1016](https://github.com/pecotcraft/pecot/pull/1016), [#1013](https://github.com/pecotcraft/pecot/issues/1013))
- 計画の承認のカードの問いを、Issue の題から `[Task]` などの種別の接頭辞を外した文にした。 ([#1032](https://github.com/pecotcraft/pecot/pull/1032), [#1027](https://github.com/pecotcraft/pecot/issues/1027))
- pecot-w のスキルの文を、することを書く肯定の文にそろえ、見出しを中身を表す名詞にした。 ([#1055](https://github.com/pecotcraft/pecot/pull/1055), [#1035](https://github.com/pecotcraft/pecot/issues/1035))
  マージされた後の片付けは `w-help/references/after-merge.md` の 1 か所にまとめた。

- 自動レビュー（w-review）が、PR の本文と PR で変えた文書を読み、 ([#1045](https://github.com/pecotcraft/pecot/pull/1045), [#1038](https://github.com/pecotcraft/pecot/issues/1038))
  定義の無い符号・書かれていない経緯・指す先の定まらない参照を、`[tech]` の指摘として示すようになった。

- pecot-w のスキルで、読み手が異なる操作を推測しうる多義の動詞を置き換え、省いた項を追記した。 ([#1065](https://github.com/pecotcraft/pecot/pull/1065), [#1054](https://github.com/pecotcraft/pecot/issues/1054))
  references から別の references へのリンクを、SKILL.md の手順からの直接のリンクにした。
  w-pr の `wait-pr.cjs` と w-onboarding の `detect-sibling-config.cjs` の出力を英語にした。

- 依存パッケージを 3 件更新。 ([#1083](https://github.com/pecotcraft/pecot/pull/1083))
  `actions/setup-node` を 7.1.0 から 7.2.0 に更新。
  `anthropics/claude-code-action` を 1.0.290 から 1.0.296 に更新、ほか 1 件。

- テストの本体を **Given・When・Then の step** に分割し、テストレポートで前提・操作・結果を読めるようにした。 ([#1115](https://github.com/pecotcraft/pecot/pull/1115), [#1090](https://github.com/pecotcraft/pecot/issues/1090))
- 開発用の nx のターゲット `test-cuj` を追加した。CUJ のテストを Cucumber.js で実行し、実行の記録を残す。 ([#1117](https://github.com/pecotcraft/pecot/pull/1117), [#1096](https://github.com/pecotcraft/pecot/issues/1096))
  配布物の動作は変わらない。

- 開発用のシナリオのステップ定義を knip の入口に加えた。配布物の動作は変わらない。 ([#1151](https://github.com/pecotcraft/pecot/pull/1151), [#1097](https://github.com/pecotcraft/pecot/issues/1097))
- 開発用の nx のターゲット `test-eval` を追加した。スキルの eval を `claude plugin eval` で実行し、実行の記録を残す。 ([#1132](https://github.com/pecotcraft/pecot/pull/1132), [#1098](https://github.com/pecotcraft/pecot/issues/1098))
  配布物の動作は変わらない。

- 開発用のシナリオの実行の記録を、テストレポートに載せるテストスイートを加えた。配布物の動作は変わらない。 ([#1205](https://github.com/pecotcraft/pecot/pull/1205), [#1099](https://github.com/pecotcraft/pecot/issues/1099))
- GitHub App の manifest を同梱した。manifest を読むツールは後の版で追加するので、利用者の操作は変わらない。 ([#1111](https://github.com/pecotcraft/pecot/pull/1111), [#1102](https://github.com/pecotcraft/pecot/issues/1102))
- c-start は、スレッドが発見の Step で出したシナリオの合意のカードを、「シナリオが届いています」の定型の 1 行と一緒にプロジェクトのチャットに出す。 ([#1123](https://github.com/pecotcraft/pecot/pull/1123), [#1112](https://github.com/pecotcraft/pecot/issues/1112))
  w-active と w-quick の合意のカードの問いは、`#<Issue の番号> をこのシナリオの案で計画してよいですか` の定型にする。

- w-quick の発見の手順を、**3 段に分ける前の文**に戻した。 ([#1206](https://github.com/pecotcraft/pecot/pull/1206), [#1133](https://github.com/pecotcraft/pecot/issues/1133))
- w-help の参照「CUJ の実行方法」で、EnterPlanMode・ExitPlanMode・AskUserQuestion を使う CUJ の確かめ方を変えた。 ([#1168](https://github.com/pecotcraft/pecot/pull/1168), [#1163](https://github.com/pecotcraft/pecot/issues/1163))
  tmux の対話のセッションの代わりに、coordinator に立ててもらう試験のスレッドで確かめる。

- 雛形 board-sync と handoff の契機を `pull_request` に変更し、公開リポでの `startup_failure` を解消した。 ([#1176](https://github.com/pecotcraft/pecot/pull/1176), [#1165](https://github.com/pecotcraft/pecot/issues/1165))
  雛形の版は board-sync が 3、handoff が 6 になる。

- 依存パッケージを 3 件更新。 ([#1198](https://github.com/pecotcraft/pecot/pull/1198))
  `github/codeql-action/init` を 4.39.5 から 4.39.6 に更新。
  `github/codeql-action/analyze` を 4.39.5 から 4.39.6 に更新、ほか 1 件。

- 開発用の `test-features-eval` は、変わったスキルの `@eval` を 1 度だけ実行し、計画と PR の雛形から eval の記述を外した。 ([#1212](https://github.com/pecotcraft/pecot/pull/1212), [#1209](https://github.com/pecotcraft/pecot/issues/1209))
  c-start は Ready でなくなった Issue にスレッドを立てず、v-evidence はカードのターンの返信に xlsx の情報を記載する。

- w-help の着手前のガードの表を、`branch_check` の外れの項目と github-ops の `link-branch` の失敗に合わせた。 ([#1002](https://github.com/pecotcraft/pecot/pull/1002), [#976](https://github.com/pecotcraft/pecot/issues/976))
- スキルが利用者に聞く・承認を頼む手を、AskUserQuestion と地の文から、決定のカードだけにした。 ([#1005](https://github.com/pecotcraft/pecot/pull/1005), [#980](https://github.com/pecotcraft/pecot/issues/980))
  出し方は w-help の「利用者に聞く」にまとめた。c-coordinate は、カードで待つスレッドを再開させない。

- 本文の検証と `Closes #N` の探索が、インラインコードを GitHub と同じ形（CommonMark と GFM）で見つけるようにした。 ([#1003](https://github.com/pecotcraft/pecot/pull/1003), [#981](https://github.com/pecotcraft/pecot/issues/981))
  改行をまたぐコードスパンの中身を検証にかけず、コードスパンの中の改行を段落の改行に数えない。
  インラインコードで始まる行の前の改行は、段落の改行として止める。

### ⚠️  Breaking Changes

- **ラベル起動の自動処理を消した**。w-auto・auto の 3 つの action・`name: "auto"` が無くなる。 ([#993](https://github.com/pecotcraft/pecot/pull/993), [#990](https://github.com/pecotcraft/pecot/issues/990))
  入れているリポは、`.github/workflows/pecot-auto.yml`・起動ラベル・`PECOT_AUTO_` で始まる変数を消す。
  消すまでは、起動ラベルを付けると `pecot-auto.yml` が失敗する。

- 対応するクライアントを Claude Code だけにした。 ([#1141](https://github.com/pecotcraft/pecot/pull/1141), [#1135](https://github.com/pecotcraft/pecot/issues/1135))
  GitHub Copilot CLI 向けの manifest・hooks・エージェントの定義と、マーケットプレイスの登録を削除した。

- w-release の取り残しを消した。 ([#1012](https://github.com/pecotcraft/pecot/pull/1012), [#997](https://github.com/pecotcraft/pecot/issues/997))
  `project_link` の `changelog_file`・`package`・`clear_packages`・`release_type` が無くなる。
  `pr_check` の `pr/release`・`title-scope` と、release-check の入力 `version`・`package` も無くなる。

- 独自の worktree の機能（スキル・MCP ツール・設定・フック・wtN の扱い）を廃止した。 ([#994](https://github.com/pecotcraft/pecot/pull/994), [#991](https://github.com/pecotcraft/pecot/issues/991))
  スキル w-repo-add・w-release と、`release_check`・github-ops の `release-create` も廃止した。
  リポの登録は w-onboarding が行う。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 13.1.1 (2026-11-30)

### 🩹 Fixes

- チェックのツールが、`issue_read` の `get`・`get_comments`・`get_sub_issues` の結果を、`content` の text の形でも受けるようにした。 ([#977](https://github.com/pecotcraft/pecot/pull/977), [#960](https://github.com/pecotcraft/pecot/issues/960))
- w-active・w-quick の計画の前の clarify は、AskUserQuestion をやめ、決定のカードで 1 問ずつ聞き、答えを受けてから次へ進む。 ([#978](https://github.com/pecotcraft/pecot/pull/978), [#971](https://github.com/pecotcraft/pecot/issues/971))
  答えは利用者自身の答えだけを受け、c-coordinate は clarify の質問で待つスレッドを推奨どおりに再開させない。

- `worktree_add` は、Claude Code が `.claude/worktrees/` に作った worktree を、新しい worktree に写さなくなった。 ([#973](https://github.com/pecotcraft/pecot/pull/973), [#972](https://github.com/pecotcraft/pecot/issues/972))
  `.worktreeignore` の中身によらず除くので、今の `.worktreeignore` を直す必要は無い。

- GitHub 公式の MCP を、全部の toolset を開く `/x/all` に features を付けた URL 1 本でつなぐ。 ([#984](https://github.com/pecotcraft/pecot/pull/984), [#983](https://github.com/pecotcraft/pecot/issues/983))
  pecot-c の README の入れ方に、コネクタの名前 `GitHub-projects` と URL を書いた。

- ブランチ名を読み取る処理のコメントと w-help の参照を、今のブランチ名の組み方とカードの動かし方に合わせた。 ([#975](https://github.com/pecotcraft/pecot/pull/975), [#952](https://github.com/pecotcraft/pecot/issues/952))
- 本文の検証と `Closes #N` の探索が、コードブロックを GitHub と同じ形（CommonMark と GFM）で見つけるようにした。 ([#979](https://github.com/pecotcraft/pecot/pull/979), [#956](https://github.com/pecotcraft/pecot/issues/956))
  4 個以上の空白かタブで字下げした ```` ``` ```` の行を、フェンスとして読まない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 13.1.0 (2026-11-30)

### 🚀 Features

- pecot-workflow のすべての MCP ツールが入力 `directory` を受け、渡した Git リポジトリのルートで動くようになった。 ([#966](https://github.com/pecotcraft/pecot/pull/966), [#959](https://github.com/pecotcraft/pecot/issues/959))
  Git の外のセッションで `directory` を省くと、直下の Git リポジトリを候補に挙げて失敗を返す。instructions にも候補を並べる。

- w-active・w-quick は、計画の承認をプランモードで取らず、Issue に投稿した計画への利用者の答えで取る。 ([#965](https://github.com/pecotcraft/pecot/pull/965), [#963](https://github.com/pecotcraft/pecot/issues/963))
  承認を待つ間はカードを `Needs Attention` にして実装に触れない。ExitPlanMode の後のフックを外した。

- `workflow_doctor` の `auto` が、起動ラベル・Status の Needs Attention・ボードの既定の自動化・CI の名前を確かめるようにした。 ([#961](https://github.com/pecotcraft/pecot/pull/961), [#716](https://github.com/pecotcraft/pecot/issues/716))
  w-onboarding に、自動処理を入れる Step を足した。


### 🩹 Fixes

- 自動処理の結果のファイルの本文がテンプレートに合わないときも、`auto-finish` が本文をコードブロックに入れて結果のコメントを書くようにした。 ([#954](https://github.com/pecotcraft/pecot/pull/954), [#948](https://github.com/pecotcraft/pecot/issues/948))
  スキル w-auto に、結果のファイルの本文の書き方を書いた。

- チェックのツールが、`projects_list` の欄とアイテムの結果を、`structuredContent` と `content` の text のどちらの形でも受けるようにした。 ([#962](https://github.com/pecotcraft/pecot/pull/962), [#950](https://github.com/pecotcraft/pecot/issues/950))
- Claude Code の `context7` が、環境変数 `CONTEXT7_API_KEY` のキーを Bearer で渡すようにした。 ([#964](https://github.com/pecotcraft/pecot/pull/964), [#958](https://github.com/pecotcraft/pecot/issues/958))
  キーが無いときは、サインイン無しでつながる。

- GitHub Copilot CLI が起動した MCP サーバは、シェルから継いだ `CLAUDE_PROJECT_DIR` を使わなくなった。 ([#966](https://github.com/pecotcraft/pecot/pull/966), [#959](https://github.com/pecotcraft/pecot/issues/959))
  `directory` を省いた呼び出しは、`COPILOT_SESSION_CWD` のリポで動く。

- 自動レビューと引き継ぎの雛形が `PECOT_AGENT_APP_*` を読まなくなり、自動処理の鍵を置いても投稿者が替わらない。 ([#953](https://github.com/pecotcraft/pecot/pull/953), [#941](https://github.com/pecotcraft/pecot/issues/941))
  Claude の GitHub App を入れられないリポでは、自動レビューが動かない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 13.0.0 (2026-11-29)

### 🚀 Features

- **`github-ops` の `pr-attach`** を足し、クラウドのスレッドの w-pr が PR に画像を載せられるようにした。 ([#927](https://github.com/pecotcraft/pecot/pull/927), [#911](https://github.com/pecotcraft/pecot/issues/911))
  雛形 `pecot-github-ops.yml` は版 3 で、secret `PECOT_ATTACH_TOKEN` に fine-grained PAT を置いて使う。

- **`github-ops` の `markdown-render`** を足し、w-pr は端末とクラウドのどちらの Markdown もこれで描く。 ([#937](https://github.com/pecotcraft/pecot/pull/937), [#915](https://github.com/pecotcraft/pecot/issues/915))
  雛形 `pecot-github-ops.yml` は版 4 になったので、`workflow_install` で置き直す。

- 自動処理が作った PR の CI が落ちると、雛形 `pecot-auto.yml` が `workflow_run` で起動するようにした。 ([#945](https://github.com/pecotcraft/pecot/pull/945), [#715](https://github.com/pecotcraft/pecot/issues/715))
  スキル w-auto の `ci-fix` が、同じブランチで直して push する。
  CI を直す回数が上限に達したときの結果のコメントに、落ちている CI の名前と実行の記録の URL を書くようにした。


### 🩹 Fixes

- pecot-workflow の MCP サーバから、GitHub の API を呼ぶ処理をなくした。 ([#926](https://github.com/pecotcraft/pecot/pull/926), [#799](https://github.com/pecotcraft/pecot/issues/799))
  tracker-sync の source に issue-surface を足し、Issue の機能の写しと今のスキーマの差を Tracker に書く。

- 書き込む MCP ツールが、定義書どおりに `destructiveHint` と `idempotentHint` を明示するようにした。 ([#920](https://github.com/pecotcraft/pecot/pull/920), [#806](https://github.com/pecotcraft/pecot/issues/806))
  読むだけのツールは `readOnlyHint: true` だけを返す。ツールの動きは変わらない。

- workflow-core のテストに名前の付いた **Allure の step** を書き、 ([#910](https://github.com/pecotcraft/pecot/pull/910), [#834](https://github.com/pecotcraft/pecot/issues/834))
  step の無いテストを `test-unit` で止めるようにした。プラグインの動作は変わらない。

- pecot-workflow の CLI のテストに名前の付いた **Allure の step** を書き、 ([#922](https://github.com/pecotcraft/pecot/pull/922), [#835](https://github.com/pecotcraft/pecot/issues/835))
  step の無いテストを `test-cli` で止めるようにした。プラグインの動作は変わらない。

- pecot-workflow のフックとスキルのテストに名前の付いた **Allure の step** を書き、 ([#934](https://github.com/pecotcraft/pecot/pull/934), [#836](https://github.com/pecotcraft/pecot/issues/836))
  step の無いテストを `test-hooks`・`test-skills` で止めるようにした。プラグインの動作は変わらない。

- 開発用の、MCP 単体配布のリリースのテストを bats で書き、**Allure の結果** に説明を付けた。プラグインの動作は変わらない。 ([#898](https://github.com/pecotcraft/pecot/pull/898), [#875](https://github.com/pecotcraft/pecot/issues/875))
- 開発用の、MCP 単体配布のリリースのテストを bats で書き、**Allure の結果** に説明を付けた。プラグインの動作は変わらない。 ([#909](https://github.com/pecotcraft/pecot/pull/909), [#877](https://github.com/pecotcraft/pecot/issues/877))
- 開発用の、bash のテストを bats だけで動かすようにし、`bt_*` の確かめの仕組みを外した。プラグインの動作は変わらない。 ([#919](https://github.com/pecotcraft/pecot/pull/919), [#878](https://github.com/pecotcraft/pecot/issues/878))
- `pecot-github-ops.yml` の雛形に、`workflow-doctor` の run で出る `permission-actions-variables` の警告の理由を書いた。 ([#894](https://github.com/pecotcraft/pecot/pull/894), [#887](https://github.com/pecotcraft/pecot/issues/887))
  入力が `create-github-app-token` に宣言されていないだけで、権限は付く。雛形の版は 2 に上げた。

- nx の project 名・リリースのグループ名・定義書の名前を、タグと同じ **pecot-actions** にそろえた。action の動作は変わらない。 ([#899](https://github.com/pecotcraft/pecot/pull/899), [#892](https://github.com/pecotcraft/pecot/issues/892))
- w-pr の CI とマージの待ち受けが、GraphQL でなく REST で PR を読む。クラウドのスレッドでも待ち受けが動く。 ([#938](https://github.com/pecotcraft/pecot/pull/938), [#914](https://github.com/pecotcraft/pecot/issues/914))
  merge queue にいた時間が待ちの間隔より短くても、queue から外れたことを拾う。

- CHANGELOG の版の節から作るリリースノートに、ファイル末尾の版のリンク定義が入らないようにした。 ([#924](https://github.com/pecotcraft/pecot/pull/924), [#916](https://github.com/pecotcraft/pecot/issues/916))
  本文が使うリンクと脚注の定義だけを残し、節の外にある定義は本文の末尾に加える。
  `release_check` の返すリリースノートと、release-check の action の出すリリースノートに当たる。

- スレッドでは、Issue に紐づくブランチを push 先の名前 + `/<Issue番号>` で作る。 ([#939](https://github.com/pecotcraft/pecot/pull/939), [#921](https://github.com/pecotcraft/pecot/issues/921))
  作業の記録があるのに番号の無いブランチから PR を作ろうとすると、`pr_check` が止める。

- w-release の手順で、job `release` が skipped のときの案内から、このリポだけの variable の名前を除いた。 ([#930](https://github.com/pecotcraft/pecot/pull/930), [#928](https://github.com/pecotcraft/pecot/issues/928))

### ⚠️  Breaking Changes

- ボード・ブランチ・PR・ボードの設定・リリースを、公式の GitHub MCP と github-ops で書く形にした。 ([#913](https://github.com/pecotcraft/pecot/pull/913), [#798](https://github.com/pecotcraft/pecot/issues/798))
  チェックのツールを 5 つ足し、GitHub に読み書きしていた 11 のツールをなくした。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 12.0.0 (2026-11-27)

### 🚀 Features

- 公式の GitHub の MCP に手の無い操作を 1 つずつ行う `github-ops` の action と、雛形 `pecot-github-ops.yml` を足した。 ([#861](https://github.com/pecotcraft/pecot/pull/861), [#793](https://github.com/pecotcraft/pecot/issues/793))
  `workflow_install` と `workflow_doctor` が、この雛形も扱う。


### 🩹 Fixes

- 開発用のテストの **Allure の結果** に、重大度（severity）を付けた。プラグインとライブラリの動作は変わらない。 ([#869](https://github.com/pecotcraft/pecot/pull/869), [#812](https://github.com/pecotcraft/pecot/issues/812))
- 開発用のテストの **Allure の結果** に、テストの層（unit・integration・e2e）を付けた。プラグインとライブラリの動作は変わらない。 ([#870](https://github.com/pecotcraft/pecot/pull/870), [#813](https://github.com/pecotcraft/pecot/issues/813))
- 開発用の bash のテストの一部を bats で書き、**Allure の結果** に説明を付けた。プラグインの動作は変わらない。 ([#881](https://github.com/pecotcraft/pecot/pull/881), [#844](https://github.com/pecotcraft/pecot/issues/844))
- 開発用の依存（**nx 24.0.7・typescript-eslint 8.74.0・vitest 5.1.2** など）を更新した。プラグインとライブラリの動作は変わらない。 ([#856](https://github.com/pecotcraft/pecot/pull/856), [#854](https://github.com/pecotcraft/pecot/issues/854))
- `pecot-review.yml` の雛形のコメントに残っていた CLI のコマンドを、`workflow_install` の案内に直した。 ([#888](https://github.com/pecotcraft/pecot/pull/888), [#866](https://github.com/pecotcraft/pecot/issues/866))
  あわせて、#794 で中身を変えた auto・board-sync の雛形も版を上げた。

- w-pr が、PR を作った直後の CI の待ちから、コンフリクトと merge queue からの外れも待ち受ける。 ([#886](https://github.com/pecotcraft/pecot/pull/886), [#885](https://github.com/pecotcraft/pecot/issues/885))
  起きたら言われる前に直す。マージの待ちでも、CI が後から失敗したら直しに戻る。

### ⚠️  Breaking Changes

- Issue とコメントを公式の GitHub MCP で書く形にし、pecot-workflow は書く前に通すチェックのツールだけを持つ。 ([#891](https://github.com/pecotcraft/pecot/pull/891), [#797](https://github.com/pecotcraft/pecot/issues/797))
  Issue を読み書きする 8 つのツールをなくし、テンプレートの frontmatter を公式のツールの引数の名前にした。
  自動処理の雛形は公式の MCP サーバを Docker で起動するので、`workflow_install` で入れ直す。

- MCP のサーバを npm の `@pecot/workflow-mcp` から npx で起動するようにし、`bin/` と `pecot` の CLI をなくした。 ([#862](https://github.com/pecotcraft/pecot/pull/862), [#794](https://github.com/pecotcraft/pecot/issues/794))
  release check の判定を workflow-core に移し、同じ判定の `release-check` の action を足した。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 11.0.0 (2026-11-27)

### 🩹 Fixes

- 開発用のテストの **Allure の結果** に、機能の階層（epic・feature・story）を付けた。プラグインとライブラリの動作は変わらない。 ([#848](https://github.com/pecotcraft/pecot/pull/848), [#811](https://github.com/pecotcraft/pecot/issues/811))

### ⚠️  Breaking Changes

- Actions だけで動く処理を、ワークフローが `uses:` で呼ぶ pecot の action（`actions/`）に移した。 ([#845](https://github.com/pecotcraft/pecot/pull/845), [#792](https://github.com/pecotcraft/pecot/issues/792))
  MCP から `board_sync` など 6 つのツールを消し、雛形は npx の代わりに action を SHA で固定して呼ぶ。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 10.1.0 (2026-11-27)

### 🚀 Features

- w-active・w-pr は、CUJ の evidence を **PR に集める**。本文に収まらないログは PR のコメントに分ける。 ([#787](https://github.com/pecotcraft/pecot/pull/787), [#758](https://github.com/pecotcraft/pecot/issues/758))
  w-review は、前の指摘と対応を `## Findings`・`## Resolution` のコメントだけから読む。

- `pecot workflow install auto` で、自動処理のワークフローを書き出せます。 ([#780](https://github.com/pecotcraft/pecot/pull/780), [#714](https://github.com/pecotcraft/pecot/issues/714))
  Issue に起動ラベルを付けると、GitHub Actions が Issue を直して PR まで作ります。


### 🩹 Fixes

- ツールの output が MCP の結果の共通の項目（`kind`・`detail`・`log`・`warnings`）と同じ名前を持つと、ツールの定義で止める。プラグインの動作は変わらない。 ([#775](https://github.com/pecotcraft/pecot/pull/775), [#747](https://github.com/pecotcraft/pecot/issues/747))
- 前提の種類の名前を **スタック可**・**スタック不可** に変えます。 ([#782](https://github.com/pecotcraft/pecot/pull/782), [#756](https://github.com/pecotcraft/pecot/issues/756), [#755](https://github.com/pecotcraft/pecot/issues/755))
  w-issueize は、前の版の tasks.md の「積める」「スタックできる」「マージを待つ」も読みます。

- MCP のツールに `readOnlyHint` を付けます。 ([#784](https://github.com/pecotcraft/pecot/pull/784), [#771](https://github.com/pecotcraft/pecot/issues/771))
  読むだけの 12 個（`issue_show`・`board_show` など）は、Claude Code のプランモードでも承認なしで動きます。
  書き込むツールは、今までどおりプランモードで止まります。

- 定義書の effects の種類を MCP の annotations にそろえ、上書きと削除を `destructive` にした。ツールの動きは変わらない。 ([#805](https://github.com/pecotcraft/pecot/pull/805), [#785](https://github.com/pecotcraft/pecot/issues/785))
- pecot-workflow と GitHub Actions の処理が共有するコードを、`libs/workflow-core` に移した。プラグインの動作は変わらない。 ([#819](https://github.com/pecotcraft/pecot/pull/819), [#791](https://github.com/pecotcraft/pecot/issues/791))
- `bin/_lib.sh` のコメントから、`bin/` の無くなった pecot-visual との逐語一致の記述を外した。動作は変わらない。 ([#841](https://github.com/pecotcraft/pecot/pull/841), [#795](https://github.com/pecotcraft/pecot/issues/795))
- `bin/_lib.sh` の逐語一致の確かめから、`bin/` の無くなった pecot-tools を外した。動作は変わらない。 ([#827](https://github.com/pecotcraft/pecot/pull/827), [#796](https://github.com/pecotcraft/pecot/issues/796))
- runtime-lock.yaml から、使われなくなった @typescript-eslint の古い版を外した。動作は変わらない。 ([#828](https://github.com/pecotcraft/pecot/pull/828), [#809](https://github.com/pecotcraft/pecot/issues/809))
- 開発用の bash のテストが、確かめ 1 つずつ **Allure の結果** を残すようにした。プラグインの動作は変わらない。 ([#829](https://github.com/pecotcraft/pecot/pull/829), [#810](https://github.com/pecotcraft/pecot/issues/810))
- 開発用のテストが、テストレポートに **何を確認したかの説明** を残す。プラグインの動作は変わらない。 ([#842](https://github.com/pecotcraft/pecot/pull/842), [#815](https://github.com/pecotcraft/pecot/issues/815))
- 開発用のテストが、判定で使った **CLI・MCP・hook の出力** を Allure の添付として残す。プラグインの動作は変わらない。 ([#831](https://github.com/pecotcraft/pecot/pull/831), [#816](https://github.com/pecotcraft/pecot/issues/816))
- GitHub の今のスキーマを Issue の機能の写しと毎時比べ、差を **Tracker 1 件**に書き直してボードに載せる開発用のスクリプトを足した。プラグインの動作は変わらない。 ([#770](https://github.com/pecotcraft/pecot/pull/770), [#708](https://github.com/pecotcraft/pecot/issues/708))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 10.0.0 (2026-11-26)

### 🚀 Features

- 自動レビューは、Issue の計画と diff を照らして指摘します。 ([#667](https://github.com/pecotcraft/pecot/pull/667), [#657](https://github.com/pecotcraft/pecot/issues/657))
  雛形（review 5）は Context7・WebSearch・WebFetch で外の公式の文書を引き、
  変数 `PECOT_REVIEW_WEB_ACCESS` で止められます。

- 自動レビューの雛形（review 7）は、変数が無いと Opus・effort high で動きます。 ([#689](https://github.com/pecotcraft/pecot/pull/689), [#686](https://github.com/pecotcraft/pecot/issues/686))
  run の Summary に、使われたモデルと effort、呼んだツールと拒まれた呼び出しが出ます。

- `project_init`・`project_create` の `lanes` で、`pecot-lane` と `Lanes` のビューを作ります。 ([#740](https://github.com/pecotcraft/pecot/pull/740), [#703](https://github.com/pecotcraft/pecot/issues/703))
  `pecot-lane` が既にあれば足りない値だけを足し、ビューを作れなければ画面の手順を返します。

- `issue_create` の `lane`（ファイルでは frontmatter の `lane`）で、Issue を `pecot-lane` の値に分類できます。 ([#765](https://github.com/pecotcraft/pecot/pull/765), [#704](https://github.com/pecotcraft/pecot/issues/704))
  指定が無く親の Epic に値があれば、親と同じ値を入れます。
  `board_show` は、各 Item の `lane` と、値ごとの件数の `lanes` を返します。w-active の候補は値ごとに分かれます。

- 新しい MCP ツール `issue_attributes` で、Issue に付けられる機能の名前・種類・取りうる値を一覧にできます。 ([#725](https://github.com/pecotcraft/pecot/pull/725), [#705](https://github.com/pecotcraft/pecot/issues/705))
  `issue_show` の結果に、値の入っている機能をすべて並べた `attributes` と、扱えない種類の `unsupported` が加わります。

- `issue_create` の `attributes` と新しい `issue_edit` で、Issue の機能の値を名前で書き、変え、外せます。 ([#741](https://github.com/pecotcraft/pecot/pull/741), [#706](https://github.com/pecotcraft/pecot/issues/706))
  機能は、ボードのフィールド・Issue fields・担当者・マイルストーン・Issue type・ラベルです。
  書く前にすべての値を定義と照らし、1 つでも合わなければ何も書きません。

- 設定の同期が、既定の Status の In Progress の ID を `status.options.in_progress` に書きます。 ([#726](https://github.com/pecotcraft/pecot/pull/726), [#711](https://github.com/pecotcraft/pecot/issues/711))
  `board sync`・`issue block`・`issue unblock` は、自動処理が書いた `Needs Attention` を戻しません。

- ラベルを契機にした自動処理のコマンド `pecot auto gate`・`start`・`finish` を足しました。 ([#745](https://github.com/pecotcraft/pecot/pull/745), [#712](https://github.com/pecotcraft/pecot/issues/712))
  MCP ツール `auto_gate`・`auto_start`・`auto_finish` としても使えます。

- スキル `w-auto` を足しました。自動処理のワークフローが起こし、起動ラベルの付いた Issue を、計画の投稿から PR の作成と結果のコメントまで、人を待たずに進めます。 ([#764](https://github.com/pecotcraft/pecot/pull/764), [#713](https://github.com/pecotcraft/pecot/issues/713))
  直し方が決まらないときは、質問を結果のコメントに書いて止まり、答えを書いて起動し直すと続きから進めます。

- w-pr は、レビューの指摘の採否を自分で決めて対応し、終わってから報告します。 ([#724](https://github.com/pecotcraft/pecot/pull/724), [#720](https://github.com/pecotcraft/pecot/issues/720))
  直さない指摘には、根拠を添えた理由をスレッドに返信してから resolve します。

- w-pr は、PR を出した後も GitHub の画面でのマージを待ち受けます。 ([#735](https://github.com/pecotcraft/pecot/pull/735), [#730](https://github.com/pecotcraft/pecot/issues/730))
  マージされたら、その場で `session finish` の片付けまで済ませます。

- `session start` が前の PR の後片付けの取りこぼしを警告し、w-active などがそれを片付けます。 ([#743](https://github.com/pecotcraft/pecot/pull/743), [#731](https://github.com/pecotcraft/pecot/issues/731))
- マージ後の Epic・後続へのコメントは、新しい雛形 `pecot-handoff.yml` が Actions で書き、セッションは書きません。 ([#748](https://github.com/pecotcraft/pecot/pull/748), [#732](https://github.com/pecotcraft/pecot/issues/732))
  `pecot-board-sync.yml` は、マージで閉じた PR の Issue を閉じ、head ブランチを消してからボードを直します。

- Claude Code が作る worktree では、最初のセッション開始で `setup_command` を流します。 ([#759](https://github.com/pecotcraft/pecot/pull/759), [#751](https://github.com/pecotcraft/pecot/issues/751))
  `session finish` は、この worktree では `worktree-<name>` のブランチに戻ります。

- MCP のすべてのツールが、`tools/list` で表示名（`title`）を返します。 ([#674](https://github.com/pecotcraft/pecot/pull/674), [#643](https://github.com/pecotcraft/pecot/issues/643))

### 🩹 Fixes

- MCP のツールから、入力 `dry_run` と結果の `dryRun` を外しました。予行は CLI の `--dry-run` で行います。 ([#685](https://github.com/pecotcraft/pecot/pull/685), [#661](https://github.com/pecotcraft/pecot/issues/661))
  予行のときだけ欠けていた結果の項目は、成功のときにいつも入ります。

- MCP の `tools/list` の説明の文から、CLI のフラグ（`--repo` など）を外し、引数名で書きます。 ([#683](https://github.com/pecotcraft/pecot/pull/683), [#669](https://github.com/pecotcraft/pecot/issues/669))
  CLI の `--help` は、同じ文の引数名をフラグの形にして出します。各ツールの `repo` の入力に説明を付けます。

- MCP のツールの失敗の `detail` と `warnings` から、CLI の書式（`error:`・Usage の枠）を外します。 ([#676](https://github.com/pecotcraft/pecot/pull/676), [#671](https://github.com/pecotcraft/pecot/issues/671))
  案内は `call pr_restack` のようにツール名で書き、git の出力の全文は `log` に入れます。

- MCP のツール `review_finish` を `dry_run` で呼ぶと、書くはずのコメントの本文を結果の `body` に返します。 ([#678](https://github.com/pecotcraft/pecot/pull/678), [#672](https://github.com/pecotcraft/pecot/issues/672))
  `session_show` は、作業中の Issue の本文を結果の `activeIssue.body` に返します。

- MCP のツール `release_check` に `X.Y.Z` の形でない版を渡すと、alert を調べる前に止まり、`kind` が `invalid-input` の失敗を返します。 ([#692](https://github.com/pecotcraft/pecot/pull/692), [#673](https://github.com/pecotcraft/pecot/issues/673))
- 開いた時点でコンフリクトしていた PR にも、自動レビューが付きます。 ([#684](https://github.com/pecotcraft/pecot/pull/684), [#682](https://github.com/pecotcraft/pecot/issues/682))
  雛形（review 6）は push でも起動し、まだ自動レビューの付いていない PR だけをレビューします。
  レビュー中に書いた `@pecotbot review` は、後の push で取り消されなくなります。

- スキル・MCP ツールの説明・定義書で、スタック PR を表す語をそろえます。 ([#718](https://github.com/pecotcraft/pecot/pull/718), [#690](https://github.com/pecotcraft/pecot/issues/690))
  「積める」は「スタックできる」に、「下の段」「上の段」は「親 PR」「子 PR」に、「載せ直す」は「スタックし直す」に変えます。
  w-issueize は、前の版の w-breakdown が tasks.md に書いた「積める」も「スタックできる」と同じに扱います。

- 開発用の vitest の設定が、nx のレーンから動いたときに **Allure の結果** も残すようにした。プラグインの動作は変わらない。 ([#719](https://github.com/pecotcraft/pecot/pull/719), [#693](https://github.com/pecotcraft/pecot/issues/693))
- 開発用のテストの `verifies` が、振る舞いの項目の ID を **Allure のリンクと tag** でも残すようにした。プラグインの動作は変わらない。 ([#727](https://github.com/pecotcraft/pecot/pull/727), [#695](https://github.com/pecotcraft/pecot/issues/695))
- GitHub の Issue の機能の写しと担保の一覧を置き、扱いの決まっていない項目があると開発用のテストが落ちるようにした。プラグインの動作は変わらない。 ([#761](https://github.com/pecotcraft/pecot/pull/761), [#707](https://github.com/pecotcraft/pecot/issues/707))
- w-pr は、CI 待ちとマージの待ち受けが終わるたびに自分を呼び直し、待ちの後の操作で確認を出しません。 ([#760](https://github.com/pecotcraft/pecot/pull/760), [#738](https://github.com/pecotcraft/pecot/issues/738))
  既定の権限で出るのは、スキルを使うかの確認だけで、一度許せば同じリポでは出ません。

- 自動レビューの雛形（review 8）は、合言葉を書いた人の権限を `permission` の admin・write で比べます。 ([#768](https://github.com/pecotcraft/pecot/pull/768), [#746](https://github.com/pecotcraft/pecot/issues/746))
  書き込みを基にしたカスタムロールの人が `@pecotbot review` と書いても、レビューが起動します。

- 引き継ぎの雛形は、自前の App が無いと実行の `GITHUB_TOKEN` で動き、Claude の GitHub App を要しません。 ([#754](https://github.com/pecotcraft/pecot/pull/754), [#749](https://github.com/pecotcraft/pecot/issues/749))

### ⚠️  Breaking Changes

- テンプレートを MCP の resource（`pecot-template://`）で出し、`prepare` と `issue_create` の `dry_run` を外した。 ([#668](https://github.com/pecotcraft/pecot/pull/668), [#651](https://github.com/pecotcraft/pecot/issues/651))
  予行は新しい `issue_check` で行い、`project_activate` の一覧は `project_search` の `initialized`・`active` で見る。

- `/pecot-w:w-merge` を廃止しました。PR は GitHub の画面でマージし、w-pr が待ち受けて後片付けまで済ませます。 ([#753](https://github.com/pecotcraft/pecot/pull/753), [#733](https://github.com/pecotcraft/pecot/issues/733))
  `session finish` は、マージされていない PR に、GitHub の画面でのマージを案内します。

- `pecot-priority`・`pecot-size` を作らず、値も入れません。`issue_create` の `priority`・`size` を外しました。 ([#736](https://github.com/pecotcraft/pecot/pull/736), [#702](https://github.com/pecotcraft/pecot/issues/702))
  既存の 2 つは、承認の後に `project_init` へ `confirm_delete` を付けて消します。
  security の Tracker の列 Priority は Severity になりました。

- 進行の欄の名前を `pecot-status` にし、`project_create`・`project_init` の入力 `suffix` を外しました。 ([#728](https://github.com/pecotcraft/pecot/pull/728), [#701](https://github.com/pecotcraft/pecot/issues/701))
  既存のボードは、`project_init` が旧い名前の欄を改名し、設定ファイルを `<host>_<owner>_<番号>.json` に移します。
  移した設定は旧い版で読めないので、共有する人と Actions の版をそろえてください。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 9.0.0 (2026-11-18)

### 🚀 Features

- `worktree add` の `wt9` までの上限をなくす。`wt1` から `wt9` までのセットがすべて使われていても、`wt10` 以降のセットを作る。 ([#558](https://github.com/pecotcraft/pecot/pull/558), [#556](https://github.com/pecotcraft/pecot/issues/556))
- ワークフローの雛形をリポに置く `pecot workflow install` と、雛形と要る secret・変数がそろっているかを確かめる `pecot workflow doctor` を足す。 ([#615](https://github.com/pecotcraft/pecot/pull/615), [#569](https://github.com/pecotcraft/pecot/issues/569))
- コマンド `review finish`（MCP ツール `review_finish`）を足す。 ([#605](https://github.com/pecotcraft/pecot/pull/605), [#570](https://github.com/pecotcraft/pecot/issues/570))
  自動レビューが失敗・上限・設定の不足で止まったときだけ、止まったことを知らせるコメントを PR に 1 つ書く。

- w-onboarding が、カレントリポに自動レビューのワークフローを入れるかを聞き、入れるなら雛形を置いて設定の順を示し、最後に確かめる。導入と運用の説明を w-help に足す。 ([#620](https://github.com/pecotcraft/pecot/pull/620), [#573](https://github.com/pecotcraft/pecot/issues/573))
- 自動レビューの 2 巡目は、前の指摘が直ったかを先に書き、F-NN を PR の中の通し番号で振ります（`R2/F-01` の形をやめました）。 ([#642](https://github.com/pecotcraft/pecot/pull/642), [#574](https://github.com/pecotcraft/pecot/issues/574))
  `pr show --reviews` の行コメントに `url` が加わりました。雛形（review 3）は、合言葉より後に push されたコミットをレビューしません。

- `pr create` の head に **`owner:branch`** を渡すと、fork のブランチから PR を作れる。 ([#631](https://github.com/pecotcraft/pecot/pull/631), [#613](https://github.com/pecotcraft/pecot/issues/613))
  作る前の確かめは、その owner の fork を指す remote に push 済みかを見て、足りなければ remote とブランチ名を添えた直し方を出す。
  `--head` で今と別のブランチを指したときも、そのブランチの push を確かめる。

- 自動レビューの雛形を `review 4` に上げ、変数 `PECOT_REVIEW_PROJECT` でプロジェクトの設定を指定できるようにしました。 ([#660](https://github.com/pecotcraft/pecot/pull/660), [#640](https://github.com/pecotcraft/pecot/issues/640))
  リポが 2 つ以上の設定に入っているときに置くと、w-review がその設定で動きます。
  `pecot workflow install review --force` で入れ直してください。


### 🩹 Fixes

- `issue reopen` で開き直した Issue が、ボードの自動化（Auto-close issue）で**閉じ直されることがある**不具合を修正。 ([#550](https://github.com/pecotcraft/pecot/pull/550), [#536](https://github.com/pecotcraft/pecot/issues/536))
  ボードの組み込みの `Status` が `Done` なら、開き直す前に値を消す。消したかどうかを MCP の結果の `doneCleared` で返す。

- w-onboarding と w-pr が本文に埋め込んでいたスクリプトを、スキルの `scripts/` に移した。 ([#559](https://github.com/pecotcraft/pecot/pull/559), [#548](https://github.com/pecotcraft/pecot/issues/548))
  w-onboarding の兄弟リポの検出で、エージェントがスクリプトを動かして出力で決めるようになる。
  使われていない w-onboarding の `open_browser.sh` を消した。

- GitHub Copilot CLI で、エージェントが使えるツールを**定義のとおり絞る**ようにした。 ([#563](https://github.com/pecotcraft/pecot/pull/563), [#551](https://github.com/pecotcraft/pecot/issues/551))
  w-reviewer は編集のツールを使えず、`/agent` の警告も出ない。

- 前提の Issue が開いたまま PR がマージ済みのとき、着手の判定が `no PR` でなく **`PR merged, Issue open`** と出して止まる。 ([#560](https://github.com/pecotcraft/pecot/pull/560), [#553](https://github.com/pecotcraft/pecot/issues/553))
  止める文に、Issue を閉じるか閉じてから打ち直す手当てを添える。

- 検証用の設定の比べと片付けのスクリプトを、プラグインの `scripts/sandbox/` に移す。利用者の使い方は変わらない。 ([#578](https://github.com/pecotcraft/pecot/pull/578), [#562](https://github.com/pecotcraft/pecot/issues/562))
- 自動レビューのワークフローの雛形 `pecot-review.yml` を、`cli/templates/workflow/` に同梱する。 ([#602](https://github.com/pecotcraft/pecot/pull/602), [#568](https://github.com/pecotcraft/pecot/issues/568))
  雛形を置くコマンドはまだ無いので、利用者の動きは変わらない。

- 設定とトークンの無い clone で `pr create --prepare` が止まらず、`Closes` を空のままテンプレートを書く。 ([#584](https://github.com/pecotcraft/pecot/pull/584), [#583](https://github.com/pecotcraft/pecot/issues/583))
  `.pecot/config/` の無い clone では `.env` を作らず、`gh auth login` と起動前の環境変数で渡す案内を出す。

- `pr restack` の push が、pre-push のフックを含めて **10 分まで待つ**。フックが 60 秒を超えるリポでも、push と base の記録の書き直しまで終わる。 ([#599](https://github.com/pecotcraft/pecot/pull/599), [#585](https://github.com/pecotcraft/pecot/issues/585))
  時間切れで止まったときは、時間切れだと分かる文と、手で push してから打ち直す案内を出す。MCP から呼んだ push は、待つ間も要求の取り消しを受けて止まる。

- MCP のツールが git・gh・`setup_command` を待つ間も、ping へ答えるようにした。 ([#610](https://github.com/pecotcraft/pecot/pull/610), [#593](https://github.com/pecotcraft/pecot/issues/593))
  取り消すと、子プロセスへ SIGTERM を送り、残ればその子ごと止める。子は端末に入力を尋ねられなくなる。
  `release` の ls-remote と `session finish` の `git pull` は、時間切れで止まる。

- 積んだ PR の Issue が、下の段のマージの後も**ボードで In Progress にならず、閉じない**不具合を修正。 ([#604](https://github.com/pecotcraft/pecot/pull/604), [#603](https://github.com/pecotcraft/pecot/issues/603))
  `pr restack` は開発ブランチへ載せ直した後、PR の本文を変えずに保存し直す。GitHub が `Closes` をリンクにする。
  保存し直した PR の番号を、MCP の結果の `relinked` で返す。

- 表を回すテストの題の **`$キー` が読めない形**だと lint が止め、**同じファイルで題が重なる**とテストが止める。 ([#626](https://github.com/pecotcraft/pecot/pull/626), [#606](https://github.com/pecotcraft/pecot/issues/606))
- board sync・自動レビューの雛形の setup-node が、npm のキャッシュを戻さず保存もしなくなる。 ([#627](https://github.com/pecotcraft/pecot/pull/627), [#617](https://github.com/pecotcraft/pecot/issues/617))
  置いた `pecot-board-sync.yml` の setup-node にも `package-manager-cache: false` を足す。

- 自動レビューの雛形を `review 2` に上げ、w-review が `gh pr diff` で PR の diff を読むようにしました。 ([#635](https://github.com/pecotcraft/pecot/pull/635), [#633](https://github.com/pecotcraft/pecot/issues/633))
  `pecot workflow install review --force` で入れ直してください。

- 検証用の設定を比べるスクリプトが、自動レビューの workflow の写しも比べる。 ([#662](https://github.com/pecotcraft/pecot/pull/662), [#639](https://github.com/pecotcraft/pecot/issues/639))
  このリポだけの運用の ruleset は比べない。利用者の使い方は変わらない。

- w-quick と w-active は、計画を書く前に、Issue と依頼の曖昧な点を Spec Kit の clarify と同じ進め方で聞きます。 ([#653](https://github.com/pecotcraft/pecot/pull/653), [#649](https://github.com/pecotcraft/pecot/issues/649))
  plan テンプレの Notes から「判断を仰ぐ点」を外し、聞いて決めた点を書く欄にしました。

- フェーズの前提の種類を決める文に**試験環境**を足した。前提の変更を試験環境で動かして確かめられるなら「積める」になり、マージを待たずに着手できる。「マージを待つ」の例から、プラグインを外した。 ([#557](https://github.com/pecotcraft/pecot/pull/557), [#479](https://github.com/pecotcraft/pecot/issues/479))

### ⚠️  Breaking Changes

- w-e2e-planner を消し、計画の CUJ は main が w-help の「CUJ の流し方」に従って流すようにしました。w-e2e-planner を使う手順は、この形に替えてください。 ([#565](https://github.com/pecotcraft/pecot/pull/565), [#478](https://github.com/pecotcraft/pecot/issues/478))
  CUJ に「流す先」の項目が加わり、外へ書き込む CUJ はプロジェクトの指示にある検証用で流します。
  w-reviewer は、流す先の欠けと、検証用があるのに作業中のリポで流す計画を挙げます。

- Issue・PR などのツールが `.active` ではなく、対象のリポを含むプロジェクトの設定を使う。 ([#581](https://github.com/pecotcraft/pecot/pull/581), [#579](https://github.com/pecotcraft/pecot/issues/579))
  `.active` の無い checkout でも動き、候補が 2 つ以上で選べなければ `--project` を求める。
  対象のリポを含まない設定では動かず、`.active` の切り替えで動かしていた使い方は止まる。

- `w-revise` を `w-review` に改め、PR のレビューと指摘の投稿だけにした。指摘への対応は `w-pr` の Step 5 で行う。 ([#623](https://github.com/pecotcraft/pecot/pull/623), [#571](https://github.com/pecotcraft/pecot/issues/571))
  エージェント `w-reviewer` は `w-plan-reviewer` に改め、計画のレビューだけに使う。

- w-tech-advisor を除き、clone の置き場所を `.pecot/work/<番号>/reviewer/` に、設定キーを `reviewer-clone-allow` に改めた。 ([#564](https://github.com/pecotcraft/pecot/pull/564), [#552](https://github.com/pecotcraft/pecot/issues/552))
  古いキー `tech-advisor-clone-allow` は読まないので、`false` にしていたなら新しいキーで書き直す。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 8.0.0 (2026-11-17)

### 🚀 Features

- `git-no-verify-check` と `git-sync` を初期値で無効にしました。hooks-config.json の `true` で有効になります。 ([#511](https://github.com/pecotcraft/pecot/pull/511), [#464](https://github.com/pecotcraft/pecot/issues/464))
  compact の後も `.pecot/.gitignore` を補い、`develop-aist` への commit を止めなくなりました。
  w-pr・w-revise は、CI を待つ前にコンフリクトを確かめます。

- 計画の承認の後の案内を、w-active・w-quick を起動したセッションにだけ出すようにしました。 ([#510](https://github.com/pecotcraft/pecot/pull/510), [#466](https://github.com/pecotcraft/pecot/issues/466))
  GitHub Copilot CLI では、この案内を出しません。`.pecot/state/.pecot-quick-mode` は作らなくなり、古いものが残っていても読みません。

- w-breakdown が、分解の作業を Epic の下のタスクとして起票し、そのタスクのブランチで speckit を進めるようになりました。 ([#494](https://github.com/pecotcraft/pecot/pull/494), [#467](https://github.com/pecotcraft/pecot/issues/467))
  speckit の git 拡張に `NNN-<名前>` のブランチを作らせず、成果物はタスクを閉じる PR で開発ブランチに入ります。

- PR 作成・起票・マージで、フックが承認を求めなくなりました。 ([#481](https://github.com/pecotcraft/pecot/pull/481), [#462](https://github.com/pecotcraft/pecot/issues/462))
  Bash の `pecot` と GitHub MCP の PR 作成も止めません。承認を省くフラグと設定キーを除きました。

- フックのリマインダー・決まりの注入・開始時の案内・通知音・自動 push を撤廃しました。 ([#496](https://github.com/pecotcraft/pecot/pull/496), [#463](https://github.com/pecotcraft/pecot/issues/463))
  通知は組み込みの設定を使ってください。撤廃した設定キーは残っていても無視します。
  `wip/<branch>` は作らず消しもしないので、古いものは手で消してください。WebSearch の自動許可も外しました。


### 🩹 Fixes

- フックの README に、プラグインの自動更新と通知の推奨設定を足しました。 ([#535](https://github.com/pecotcraft/pecot/pull/535), [#468](https://github.com/pecotcraft/pecot/issues/468))
  最低対応版を、実機で確かめた Claude Code 2.1.325・GitHub Copilot CLI 1.0.112 に上げました。

- 設定ファイルを渡した `project activate` が、進行の欄が複数あるボードで**別の suffix の設定ファイルに切り替える**不具合を修正。 ([#485](https://github.com/pecotcraft/pecot/pull/485), [#469](https://github.com/pecotcraft/pecot/issues/469))
- `issue create` がボードの欄を書けなかったとき、**警告を出さずに列が空のまま成功で終わる**不具合を修正。 ([#485](https://github.com/pecotcraft/pecot/pull/485), [#469](https://github.com/pecotcraft/pecot/issues/469))
  書けなかった欄と値を `warning` で出し、`project activate` の案内を添える。

- MCP の `issue_block`・`issue_unblock` の結果に、**動かした列と札が `moves` で入る**ようにした。ボードを読み直さなくても、列が動いたかが分かる。 ([#486](https://github.com/pecotcraft/pecot/pull/486), [#470](https://github.com/pecotcraft/pecot/issues/470))
- `issue create` をファイルと `--dry-run` で打つと、ファイルごとの `dry-run` の行を出す。 ([#488](https://github.com/pecotcraft/pecot/pull/488), [#471](https://github.com/pecotcraft/pecot/issues/471))
  MCP の `issue_create` の要約の文は、表の見出しでなく、この行になる。

- `pr check` と `pr create` の事前確認が、remote とずれたブランチに `git push` を勧めなくなった。 ([#491](https://github.com/pecotcraft/pecot/pull/491), [#472](https://github.com/pecotcraft/pecot/issues/472))
  載せ直しが要る積んだブランチには `pr restack` を、それ以外には `git pull --rebase` などを案内する。

- `.pecot-base` の無い作業ディレクトリでも、積んだ先を作業中の Issue の判定と git から求める。 ([#534](https://github.com/pecotcraft/pecot/pull/534), [#473](https://github.com/pecotcraft/pecot/issues/473))
  別の worktree や clone で続けた積んだ作業で、PR の操作が下の段を base にする。

- `board add` が Status を書けないと、**追加に失敗したと読める error で止まる**不具合を修正。 ([#525](https://github.com/pecotcraft/pecot/pull/525), [#483](https://github.com/pecotcraft/pecot/issues/483))
  列を書く各コマンドは、ID が古いときだけ `project activate` を案内する（`issue create` も同じ条件に絞る）。
  `issue reopen` は列を書けなくても開き直しとコメントを続け、**終了コード 0** で終わる。

- board sync の雛形が **npm の最新の正式版（`@latest`）を取る**ようにし、major が上がっても直さずに動く。 ([#502](https://github.com/pecotcraft/pecot/pull/502), [#499](https://github.com/pecotcraft/pecot/issues/499))
  互換の無い変更を止めたいときは `@<版>` に替える。main の開発版は `@next` で取れる。

- `pr restack` が載せ直し済みのブランチを rebase し直さず、push と記録の書き直しだけを行うようになった。 ([#509](https://github.com/pecotcraft/pecot/pull/509), [#503](https://github.com/pecotcraft/pecot/issues/503))
  `branch delete` が、origin の URL が手元のパスのリポでも削除するようになった。

- origin の URL から `owner/repo` を読めないリポでも、**`--repo` を渡したコマンドが止まらない**ようにした。 ([#524](https://github.com/pecotcraft/pecot/pull/524), [#506](https://github.com/pecotcraft/pecot/issues/506))
  `warning` を出して `--repo` を使う。`--repo` を省くと、読めない理由を添えて止まる。

- remote の URL から `owner/repo` を、**GitHub のリポを指せる git の標準の形（スキーム付きと scp 形式）**で読むようにした。 ([#545](https://github.com/pecotcraft/pecot/pull/545), [#515](https://github.com/pecotcraft/pecot/issues/515))
  `user@host:`・ssh config の別名・`git://`・末尾に `/` の付いた `https://` などの remote でも、`--repo` を省いたコマンドが止まらない。

- w-active・w-quick で計画が承認された後、エージェントが止まらずに実装を始めるようにしました。 ([#519](https://github.com/pecotcraft/pecot/pull/519), [#518](https://github.com/pecotcraft/pecot/issues/518))
  承認の後の案内が届かないときや、GitHub Copilot CLI でも、スキルの本文に従って実装に進みます。

- `issue create` の `--freeform` は、題を `--message` の 1 行目だけから作る。 ([#547](https://github.com/pecotcraft/pecot/pull/547), [#520](https://github.com/pecotcraft/pecot/issues/520))
  1 行目が短くても、2 行目の頭が題に入らない。1 行目が 50 文字を超えるときは、今までどおり 50 文字で切る。

- `issue reopen` でコメントを投稿できないと、**開き直しに失敗したと読める error で止まる**不具合を修正。 ([#544](https://github.com/pecotcraft/pecot/pull/544), [#522](https://github.com/pecotcraft/pecot/issues/522))
  `could not comment on Issue …` で止まる。空白だけの `--comment` は、開き直す前に止める。

- `session finish` が、**すでに閉じた Issue を閉じ直さない**ようにした。not planned で閉じた Issue の理由が、completed に書き換わらない。 ([#546](https://github.com/pecotcraft/pecot/pull/546), [#533](https://github.com/pecotcraft/pecot/issues/533))
  既定ブランチ宛ての PR では、閉じる Issue を GitHub の closing issues にそろえ、本文のコードブロックの中の `Closes #N` を数えない。

### ⚠️  Breaking Changes

- 作業中の Issue を、`.pecot-active` ではなく git の remote とブランチ名から求める。 ([#482](https://github.com/pecotcraft/pecot/pull/482), [#465](https://github.com/pecotcraft/pecot/issues/465))
  `session_start` の `allow_cross_repo`・`force_overwrite_active` と、`session_restore` を消した。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 7.0.0 (2026-11-16)

### 🚀 Features

- w-ready が、先に終える Issue を前提に付けてサブタスクを作り、前提に応じて `Ready` か `Blocked` に置く。 ([#459](https://github.com/pecotcraft/pecot/pull/459), [#385](https://github.com/pecotcraft/pecot/issues/385))
  w-help に、前提の PR の上に積んで着手し、下の段からマージして載せ直す流れを足した。

- w-pr が PR を作った後に `gh pr checks --watch` で CI を待ち、落ちたら直すようになった。 ([#454](https://github.com/pecotcraft/pecot/pull/454), [#453](https://github.com/pecotcraft/pecot/issues/453))
  w-merge も同じ待ち方にそろえ、`merge-wait.sh` を削除した。

- `pecot pr merge`（`pr_merge`）で、**単独の PR とスタックの最下段の PR をマージできる**。 ([#450](https://github.com/pecotcraft/pecot/pull/450), [#383](https://github.com/pecotcraft/pecot/issues/383))
  `session finish` は、待っていた Issue の判定の変化と、上の段の載せ直しの案内を出す。
  hook は `gh stack` を止め、`pr_merge` を確認にかける。

- `pr restack`（MCP ツール `pr_restack`）を足した。積んだブランチを、base の新しい位置へ載せ直す。 ([#451](https://github.com/pecotcraft/pecot/pull/451), [#384](https://github.com/pecotcraft/pecot/issues/384))
  `session show` は、`needs restack` と `stacked above` の行を出す。
  w-revise は、レビューの前に載せ直しを確かめ、上の段の載せ直しを報告する。


### 🩹 Fixes

- w-reviewer・w-tech-advisor・w-implementer が、**標準や公式の仕様とのズレを不適合として扱う**。 ([#438](https://github.com/pecotcraft/pecot/pull/438), [#437](https://github.com/pecotcraft/pecot/issues/437))
  計画のレビューは仕様と項目ごとに比べ、標準と違う計画は実装せずに返す。

- `eslint` を 10.14.0 から 10.15.0 に更新。 ([#448](https://github.com/pecotcraft/pecot/pull/448), [#446](https://github.com/pecotcraft/pecot/issues/446))
- `XDG_DATA_HOME` が空か相対パスの環境で、**初回の起動が止まる**不具合を修正。 ([#455](https://github.com/pecotcraft/pecot/pull/455), [#452](https://github.com/pecotcraft/pecot/issues/452))
- 前提の Issue への言及が 20 件を超えると、**判定が `unknown` になり Blocked のまま動かない**不具合を修正。 ([#458](https://github.com/pecotcraft/pecot/pull/458), [#457](https://github.com/pecotcraft/pecot/issues/457))
- w-revise が**計画の CUJ を初めて実行する場所と読めた**のを直し、修正後の再実行だけを持つようにした。 ([#458](https://github.com/pecotcraft/pecot/pull/458), [#457](https://github.com/pecotcraft/pecot/issues/457))

### ⚠️  Breaking Changes

- 計画と PR のレビューを、エージェント `w-reviewer` の 1 体が 3 つの視点で行う。 ([#445](https://github.com/pecotcraft/pecot/pull/445), [#444](https://github.com/pecotcraft/pecot/issues/444))
  w-tech-advisor は実装中の技術の質問だけ、w-e2e-planner は CUJ の実行だけを担う。
  w-revise の小さな修正は main が直し、指摘には視点の印が付く。

- MCP ツールの結果を、MCP の仕様の形にした。`ok`・`exitCode`・`data`・`artifacts`・`message` が無くなった。 ([#441](https://github.com/pecotcraft/pecot/pull/441), [#436](https://github.com/pecotcraft/pecot/issues/436))
  ツールごとの項目は `structuredContent` の最上位、成否は `isError`、失敗は `kind` と `detail` で読む。

- MCP ツールの結果から `stdout` と `stderr` が無くなった。成功の中身は、ツールごとの項目で返す。 ([#435](https://github.com/pecotcraft/pecot/pull/435), [#433](https://github.com/pecotcraft/pecot/issues/433))
  作ったファイルの絶対パスは `file` などの項目、警告は `warnings`、失敗の文は `detail` に入る。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 6.0.0 (2026-11-15)

### 🚀 Features

- `pecot issue block` と `pecot issue unblock` を足し、既存の Issue の前提と種類を後から直せるようにする。 ([#423](https://github.com/pecotcraft/pecot/pull/423), [#379](https://github.com/pecotcraft/pecot/issues/379))
- `pecot session start` が着手の判定で base を選び、ブロック中の Issue では止まる。 ([#419](https://github.com/pecotcraft/pecot/pull/419), [#380](https://github.com/pecotcraft/pecot/issues/380))
- `pecot pr create` が、積んで着手したブランチの PR を下の段のブランチ向けに作ってスタックに登録し、その PR を待っていた Issue の列を動かす。 ([#430](https://github.com/pecotcraft/pecot/pull/430), [#381](https://github.com/pecotcraft/pecot/issues/381))
- w-breakdown が、tasks の工程でできる tasks.md に、4 列の前提の表（Phase・前提・種類・理由）を書かせる。 ([#427](https://github.com/pecotcraft/pecot/pull/427), [#382](https://github.com/pecotcraft/pecot/issues/382))
  できた表は、承認の前に確かめる。
  w-issueize が、見出しの行と区切りの行だけの表を「前提が無い」と読み、`reason` を表の理由のとおりに写す。

- 列と札を判定に合わせて直す `pecot board sync`（`board_sync`）を足した。 ([#410](https://github.com/pecotcraft/pecot/pull/410), [#404](https://github.com/pecotcraft/pecot/issues/404))
  GitHub Actions から打つワークフローの雛形も足した。置くかは利用者が選ぶ。

- レビューのエージェントが main のモデルを引き継がず opus で動き、実装者は計画の作業単位ごとに選んだモデルで起きる。 ([#411](https://github.com/pecotcraft/pecot/pull/411), [#408](https://github.com/pecotcraft/pecot/issues/408))
- `pecot board show` と `pecot issue show` が着手の判定を出す。 ([#402](https://github.com/pecotcraft/pecot/pull/402), [#377](https://github.com/pecotcraft/pecot/issues/377))
- `pecot issue create` が、Issue ファイルの `blocked_by` を blocked by として付ける。 ([#414](https://github.com/pecotcraft/pecot/pull/414), [#378](https://github.com/pecotcraft/pecot/issues/378))
  `--plan` で、投稿せずに進め方の表を出す。番号は通し番号になり、`parallel` は使えない。


### 🩹 Fixes

- python3 の無い端末でも、w-onboarding と w-pr の手順が通る。 ([#401](https://github.com/pecotcraft/pecot/pull/401), [#399](https://github.com/pecotcraft/pecot/issues/399))
- GitHub Copilot CLI でも、プランの承認の後に、計画の打ち直しと実装の引き継ぎの案内が出る。 ([#409](https://github.com/pecotcraft/pecot/pull/409), [#403](https://github.com/pecotcraft/pecot/issues/403))
- w-help の Issue 起票の規則が、消えた Python のファイルと関数を示さない。 ([#407](https://github.com/pecotcraft/pecot/pull/407), [#406](https://github.com/pecotcraft/pecot/issues/406))
- board sync のワークフローの案内に、1 回の実行の GraphQL の点数の式と、merge queue のリポでの動き、fine-grained PAT を使えない場面を足した。 ([#432](https://github.com/pecotcraft/pecot/pull/432), [#413](https://github.com/pecotcraft/pecot/issues/413))
- コマンドの `--help` が、定義書の **`help` の欄**（英語の文）から Details・Examples・初期値の補足を読む。出る文は変わらない。 ([#421](https://github.com/pecotcraft/pecot/pull/421), [#415](https://github.com/pecotcraft/pecot/issues/415))
- GitHub Copilot CLI の auto でも、レビューと実装のエージェントが起きて結果を返す。 ([#425](https://github.com/pecotcraft/pecot/pull/425), [#416](https://github.com/pecotcraft/pecot/issues/416))

### ⚠️  Breaking Changes

- `issue quick` を消し、入力名を `issue_ref`・`repo`・`branch`・`dry_run` にそろえた。 ([#431](https://github.com/pecotcraft/pecot/pull/431), [#428](https://github.com/pecotcraft/pecot/issues/428))
  読むコマンドは何も書き換えず、書き込むコマンドは `--dry-run` で予行できる。
  古い入力名は使えない。README の「コマンド名の移行」で書き換える。

- MCP ツールの結果を、pecot-tools・pecot-visual と同じ JSON の形にした。 ([#429](https://github.com/pecotcraft/pecot/pull/429), [#422](https://github.com/pecotcraft/pecot/issues/422))
  失敗の原因の名前を `kind` で返す。文だけの結果と `exit code: <n>` の行は無くなった。

- コマンド名とツール名を、対象のグループと決めた動詞の 2 語にそろえ、17 個の名前が変わった。 ([#424](https://github.com/pecotcraft/pecot/pull/424), [#412](https://github.com/pecotcraft/pecot/issues/412))
  古い名前は使えない。許可の設定とスクリプトは、README の「コマンド名の移行」で書き換える。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 5.0.0 (2026-11-13)

### 🚀 Features

- MCP サーバを npm の `@pecot/workflow-mcp` として単体で配る。 ([#393](https://github.com/pecotcraft/pecot/pull/393), [#352](https://github.com/pecotcraft/pecot/issues/352))
  プラグインを入れなくても、MCP クライアントに 1 エントリを登録すれば使える。

- `pecot project init` が、既にあるボードに `Blocked` と `Needs Attention` を足す。 ([#395](https://github.com/pecotcraft/pecot/pull/395), [#376](https://github.com/pecotcraft/pecot/issues/376))
  `Blocked` の無いボードでも、設定の読み込みは止まらない。
  旧版の CLI で設定ファイルを保存し直すと、`fields.status` は消える。


### 🩹 Fixes

- 外部投稿のフックが、`pecot issue create` などに `--help` を付けた呼び出しを実投稿として止めない。 ([#330](https://github.com/pecotcraft/pecot/pull/330), [#261](https://github.com/pecotcraft/pecot/issues/261))
- 公開面のテストのいちばん外の `describe` の題が定義書の `name` に無いと、lint が止める。 ([#331](https://github.com/pecotcraft/pecot/pull/331), [#279](https://github.com/pecotcraft/pecot/issues/279))
- `pecot worktree remove <名前>` は、機能ブランチに移った worktree も削除する。 ([#320](https://github.com/pecotcraft/pecot/pull/320), [#316](https://github.com/pecotcraft/pecot/issues/316))
  `worktree add` が記録した名前、`<project root>/<名前>/<repo>` の置き場所、ブランチ名の順で worktree を探す。
  `pecot worktree` のコマンドは、空白を含むパスの worktree を一覧から正しく読む。

- `pecot worktree add` は、origin の無いリポで、アクティブなプロジェクトに登録済みのリポを指す remote（無ければ最初の remote）を使う。 ([#319](https://github.com/pecotcraft/pecot/pull/319), [#317](https://github.com/pecotcraft/pecot/issues/317))
- Node への移植の準備で、配布物の振る舞いは変わらない。定義書の `environment` に、データ置き場と枠の幅を決める環境変数の説明を足す。 ([#354](https://github.com/pecotcraft/pecot/pull/354), [#340](https://github.com/pecotcraft/pecot/issues/340))
- Node への移植の準備で、配布物の振る舞いは変わらない。project の 10 個と `create-branch`・`delete-branch` を、Node の CLI に移す。 ([#356](https://github.com/pecotcraft/pecot/pull/356), [#341](https://github.com/pecotcraft/pecot/issues/341))
- Node への移植の途中で、配布物の振る舞いは変わらない。issue と session のコマンド 9 個が、Node でも同じ結果を返す。 ([#360](https://github.com/pecotcraft/pecot/pull/360), [#342](https://github.com/pecotcraft/pecot/issues/342))
- Node への移植の途中で、配布物の振る舞いは変わらない。pr の 4 コマンド（`create`・`read`・`preflight`・`cleanup`）を Node の CLI に足す。 ([#359](https://github.com/pecotcraft/pecot/pull/359), [#343](https://github.com/pecotcraft/pecot/issues/343))
- 配布物の振る舞いは変わらない。 ([#358](https://github.com/pecotcraft/pecot/pull/358), [#344](https://github.com/pecotcraft/pecot/issues/344))
  TypeScript への移行の途中で、`pecot worktree` の 4 個と `pecot release` の 3 個を、開発用の Node の CLI に移した。

- hooks に、MCP ツールの投稿の確認（ask）を足す。Bash の `pecot` の deny と移行後の案内文も用意するが、まだ呼ばないので、配布物の振る舞いは変わらない。 ([#357](https://github.com/pecotcraft/pecot/pull/357), [#345](https://github.com/pecotcraft/pecot/issues/345))
- hooks のテストを vitest からも流せるようにした。pytest は残す。配布物の振る舞いは変わらない。 ([#361](https://github.com/pecotcraft/pecot/pull/361), [#346](https://github.com/pecotcraft/pecot/issues/346))
- 配布物の振る舞いは変わらない。 ([#365](https://github.com/pecotcraft/pecot/pull/365), [#347](https://github.com/pecotcraft/pecot/issues/347))
  TypeScript への移行の途中で、同期の 2 個を開発用の Node の CLI に移した。
  対象は `pecot security sync` と `pecot dependabot sync` で、34 個のコマンドがそろった。

- 配布物の振る舞いは変わらない。 ([#369](https://github.com/pecotcraft/pecot/pull/369), [#348](https://github.com/pecotcraft/pecot/issues/348))
  開発用の `pecot mcp` が、34 個のコマンドを MCP のツールとして公開する（プラグインには登録しない）。
  利用者の runtime の依存として、MCP の SDK が増える。

- Python の CLI と pytest を消し、Node の CLI の置き場を `cli/` にした。配布物の振る舞いは変わらない。 ([#388](https://github.com/pecotcraft/pecot/pull/388), [#351](https://github.com/pecotcraft/pecot/issues/351))
- Node への移植の途中で、配布物の振る舞いは変わらない。Node の CLI の help が同じ書式になり、定義書の説明を出す。 ([#366](https://github.com/pecotcraft/pecot/pull/366), [#362](https://github.com/pecotcraft/pecot/issues/362))
- Node への移植の途中で、配布物の振る舞いは変わらない。Node の CLI で、`-D` の検証や終了の扱いなど、コマンドの間で重なっていた実装を 1 つにまとめた。 ([#368](https://github.com/pecotcraft/pecot/pull/368), [#363](https://github.com/pecotcraft/pecot/issues/363))
- w-merge のマージ待ちが、チェックが通ったあとにルールで止まった PR を待ち続けない。 ([#367](https://github.com/pecotcraft/pecot/pull/367), [#364](https://github.com/pecotcraft/pecot/issues/364))
  待つのは merge queue の中とチェックの実行中だけで、ほかは止まった理由を出して抜ける。

- 配布物の振る舞いは変わらない。 ([#372](https://github.com/pecotcraft/pecot/pull/372), [#371](https://github.com/pecotcraft/pecot/issues/371))
  開発用の `pecot mcp` が、GitHub Copilot CLI のプラグインから起動されたときも、セッションのリポを対象にする。
  対象のリポを決められないときは、別のリポを使わず、どのツールも理由を返して止まる。

- Issue の前提（blocked by）の読み書きと、着手の判定の関数を足す。コマンドからはまだ呼ばず、配布物の振る舞いは変わらない。 ([#394](https://github.com/pecotcraft/pecot/pull/394), [#375](https://github.com/pecotcraft/pecot/issues/375))
- MCP の単体配布の登録例が、pnpm の `devEngines` を持つリポを cwd にしても起動する。 ([#398](https://github.com/pecotcraft/pecot/pull/398), [#391](https://github.com/pecotcraft/pecot/issues/391))
  登録例はパッケージを位置引数で渡し、`npm_config_package` をサーバの子の npx に残さない。

- **pytest の JUnit** を `cli/test-results/junit.xml` に残し、テストが失敗した回の結果も残す。 ([#322](https://github.com/pecotcraft/pecot/pull/322), [#260](https://github.com/pecotcraft/pecot/issues/260))

### ⚠️  Breaking Changes

- `pecot` の CLI が Node（`^24.22.1` か `>=26.12.1`）で動き、スキルは MCP ツールを呼ぶ。Python と uv は要らない。 ([#386](https://github.com/pecotcraft/pecot/pull/386), [#350](https://github.com/pecotcraft/pecot/issues/350))
  エージェントの Bash の `pecot` は hooks が deny する（設定のキー `pecot-cli-deny`）。
  GitHub Copilot CLI は 1.0.106 以降が要る。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 4.1.0 (2026-11-11)

### 🚀 Features

- `pecot release`・`worktree`・`session`・`create-branch`・`delete-branch` の行を英語にし、 ([#265](https://github.com/pecotcraft/pecot/pull/265), [#213](https://github.com/pecotcraft/pecot/issues/213))
  データ以外の行を stderr に移す。`create-branch` は切り替えの案内を出さない。


### 🩹 Fixes

- pecot-tools の診断行の前置きを `error:` にそろえ、MCP ツールの文言と進捗通知を英語にした。 ([#276](https://github.com/pecotcraft/pecot/pull/276), [#215](https://github.com/pecotcraft/pecot/issues/215))
  3 プラグインの launcher（`bin/`・`setup.sh`）が出す文言も英語にした。

- `pecot worktree` が link の作成で出す警告の行に、`warning:`・`error:` の前置きを付ける。 ([#280](https://github.com/pecotcraft/pecot/pull/280), [#216](https://github.com/pecotcraft/pecot/issues/216))
  ほかのコマンドの警告と同じ形で読める。

- lock の作り直しで推移依存が変わった。 ([#270](https://github.com/pecotcraft/pecot/pull/270), [#247](https://github.com/pecotcraft/pecot/issues/247))
  `@babel/parser` を 7.29.9 から 7.29.13 に更新し、重複した `@typescript-eslint/*` と `parse5` を 1 つの版にまとめた。

- CLI のコマンドの定義を `interface/generated.json` に書き出す開発用のスクリプトを足した。 ([#283](https://github.com/pecotcraft/pecot/pull/283), [#248](https://github.com/pecotcraft/pecot/issues/248))
  CLI の振る舞いは変わらない。

- `project` の 10 コマンドの定義を `interface/authored.yaml` に書き起こした。 ([#291](https://github.com/pecotcraft/pecot/pull/291), [#251](https://github.com/pecotcraft/pecot/issues/251))
  CLI の振る舞いは変わらない。

- `pecot release merge` は、`--repo` が今の Git remote から外れていれば終了コード 1 で止まる。 ([#300](https://github.com/pecotcraft/pecot/pull/300), [#254](https://github.com/pecotcraft/pecot/issues/254))
  `--repo` を使わないコマンドに短い形 `N` を渡したときの error は、フル形式だけを案内する。

- w-help の `commands.md` を、定義書（`interface/generated.json`）から作る生成物にした。 ([#304](https://github.com/pecotcraft/pecot/pull/304), [#255](https://github.com/pecotcraft/pecot/issues/255))
  説明は CLI の help と同じ英語の文になる。
  一部のコマンドの help の 1 行目に、使い分けの補足を足した。

- テストが、確かめる振る舞いの項目の ID を JUnit に書き出す。定義書に無い ID を書いたテストは、CI が止める。 ([#314](https://github.com/pecotcraft/pecot/pull/314), [#256](https://github.com/pecotcraft/pecot/issues/256))
- 太字の中にインラインコードだけを置いた行や、水平線の記号のうしろに HTML コメントを置いた行を、 ([#272](https://github.com/pecotcraft/pecot/pull/272), [#267](https://github.com/pecotcraft/pecot/issues/267))
  本文の検証が水平線と見なして止めないようにする。

- w-merge のマージ待ちが、auto-merge の予約が残ったままのコンフリクトと、必須チェックの失敗で抜けるようにした。 ([#273](https://github.com/pecotcraft/pecot/pull/273), [#268](https://github.com/pecotcraft/pecot/issues/268))
  抜けた後は、取り込んで直す手順か、落ちたチェックを読む手順を示し、片付けをせずに止まる。

- Tracker が、minor・patch の playwright の PR を人の判断待ちとして載せなくなった。 ([#277](https://github.com/pecotcraft/pecot/pull/277), [#274](https://github.com/pecotcraft/pecot/issues/274))
  major の PR は、これまでどおり `major` の理由で載る。

- `pecot worktree add`・`pecot worktree link` で、link の作成と `setup_command` の失敗が ([#294](https://github.com/pecotcraft/pecot/pull/294), [#286](https://github.com/pecotcraft/pecot/issues/286))
  2 行で出ていた。これを `warning:` の 1 行にした。

- **w-merge** の片付けで worktree が汚れていたら、WIP commit か名前付きの stash で退避する手順にした。 ([#293](https://github.com/pecotcraft/pecot/pull/293), [#292](https://github.com/pecotcraft/pecot/issues/292))
  **w-quick** の Step 1 で、同じ禁止を 2 回書いていた段落を消した。

- worktree・release・security・dependabot・session の失敗のうち traceback を出していた場面が、`error:` の行と終了コード 1 で止まる。 ([#305](https://github.com/pecotcraft/pecot/pull/305), [#298](https://github.com/pecotcraft/pecot/issues/298))
  `session status` は、アクティブな設定ファイルが不正なら warning の行を出して表を続ける。

- `add-to-project`・`delete-branch`・`worktree remove`・`worktree init` が失敗を流さずに知らせる。 ([#303](https://github.com/pecotcraft/pecot/pull/303), [#299](https://github.com/pecotcraft/pecot/issues/299))
  release 系は origin が無ければ最初の remote を使い、`worktree add --base` の help は実際の既定を示す。

- `pecot worktree add --path` は、リンクも `--path` の worktree に作る。 ([#308](https://github.com/pecotcraft/pecot/pull/308), [#301](https://github.com/pecotcraft/pecot/issues/301))
  `pecot worktree link --dry-run` は、本番が飛ばすリンクを skip と予定する。
  短い形 `N` の help は、`--repo` が無いと git の remote で解決すると書く。

- `pecot worktree add` は、`--path` で作った worktree が使う wtN を避け、作った worktree に wtN を記録する。 ([#312](https://github.com/pecotcraft/pecot/pull/312), [#306](https://github.com/pecotcraft/pecot/issues/306))
  `pecot pr cleanup` は、記録した wtN に戻る。

- `pecot pr cleanup --delete-branch` は、`wip/<head>` があるのに削除できなかったとき、warning の行で知らせる。 ([#313](https://github.com/pecotcraft/pecot/pull/313), [#309](https://github.com/pecotcraft/pecot/issues/309))
  `pecot session` と `pecot pr` のコマンドは、origin の無いリポで最初の remote を使う。

- w-release の手順を、承認の待ちが無い形にする。dry-run で案を見てから、同じ commit を指定して本番を起動する。 ([#311](https://github.com/pecotcraft/pecot/pull/311), [#310](https://github.com/pecotcraft/pecot/issues/310))
- pecot-visual の MCP ツールの説明文・結果・エラー、slide_lint の規則の文言、CLI の行を英語にする。 ([#269](https://github.com/pecotcraft/pecot/pull/269), [#214](https://github.com/pecotcraft/pecot/issues/214))
  `slide sync` が書く talk-dir の設定のコメントも英語になり、PPTX の変換が 1 回やり直しになる。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 4.0.0 (2026-11-10)

### 🚀 Features

- `pecot pr create`・`read`・`preflight`・`cleanup` の行を英語の共通の形にし、1 事柄 1 行で stderr に出す。 ([#242](https://github.com/pecotcraft/pecot/pull/242), [#211](https://github.com/pecotcraft/pecot/issues/211))
  stdout に出るのは PR の URL・`--prepare` のパス・preflight の節・`pr read` の本文だけになる。

- `pecot project` のコマンドの行を英語にし、データ以外の行を stderr に移す。 ([#241](https://github.com/pecotcraft/pecot/pull/241), [#212](https://github.com/pecotcraft/pecot/issues/212))
  `project info` の見出しも英語になる。

- コマンドが `error:` の後ろに出す例外の文言と、テンプレ・フロントマター・参照の検証の文言を英語にする。 ([#266](https://github.com/pecotcraft/pecot/pull/266), [#239](https://github.com/pecotcraft/pecot/issues/239))
  トークンのフォールバックの警告は `warning:` の行で出す。

- `pecot dependabot sync` を足し、人の判断を待つ dependabot の PR を Tracker 1 件の一覧にそろえる。 ([#176](https://github.com/pecotcraft/pecot/pull/176), [#174](https://github.com/pecotcraft/pecot/issues/174))
- `pecot release preflight` は、open の Dependabot alert があっても止まらず、件数・severity・一覧を警告に出す。 ([#217](https://github.com/pecotcraft/pecot/pull/217), [#202](https://github.com/pecotcraft/pecot/issues/202))
  例外ファイル `.github/dependabot-exceptions.json` は読まなくなった。

- `pecot security sync`・`pecot dependabot sync` の行を英語にし、すべて stderr に出す。 ([#223](https://github.com/pecotcraft/pecot/pull/223), [#206](https://github.com/pecotcraft/pecot/issues/206))
  dry-run なら `dry-run: would ...`、そうでなければ `<past>: ...` の 1 事柄 1 行になる。

- `pecot issue` 系・`add-to-project`・`update-issue-status` の行を英語にする。 ([#243](https://github.com/pecotcraft/pecot/pull/243), [#210](https://github.com/pecotcraft/pecot/issues/210))
  data だけを stdout に出し、ほかは `error:`・`warning:`・`<past>:` の行で stderr に出す。


### 🩹 Fixes

- w-release の手順から、依存の更新の version plan を作る段を外した。 ([#224](https://github.com/pecotcraft/pecot/pull/224), [#220](https://github.com/pecotcraft/pecot/issues/220))
  plan は dependabot の PR で作られる。

- vite の catalog の範囲の確認を、@slidev/cli の宣言との一致ではなく、その範囲に入るかで見るようにした。入る vite の版と配布物の挙動は変わらない。 ([#240](https://github.com/pecotcraft/pecot/pull/240), [#236](https://github.com/pecotcraft/pecot/issues/236))
- w-issueize が Issue 化の後に tasks.md を削除する手順を外し、Issue 化済みのフェーズを対象から外す。 ([#194](https://github.com/pecotcraft/pecot/pull/194), [#62](https://github.com/pecotcraft/pecot/issues/62))
  w-active が、フェーズの Issue の計画に tasks.md のチェックの更新を入れる。

- w-release のリリースを workflow から起動する手順にした。 ([#161](https://github.com/pecotcraft/pecot/pull/161), [#67](https://github.com/pecotcraft/pecot/issues/67))
- nx が undici の修正版を宣言したので、`runtime-workspace.yaml` から **undici の override** を外した。 ([#169](https://github.com/pecotcraft/pecot/pull/169), [#168](https://github.com/pecotcraft/pecot/issues/168))
  lock の作り直しで、推移依存の patch 更新も入った。

- vite の版を、pnpm の catalog の 1 か所で決めるようにした。実行用の依存の lock は catalog の項目を持つ。入る vite の版は変わらない。 ([#196](https://github.com/pecotcraft/pecot/pull/196), [#170](https://github.com/pecotcraft/pecot/issues/170))
  単体配布の `setup` は、配布物の実行時依存の manifest に `catalog:` が残っていると、npm を起動せずに配布物の破損として止まる。

- `commander` を 15.0.0 から 15.1.0 に更新。(#172) ([#224](https://github.com/pecotcraft/pecot/pull/224), [#220](https://github.com/pecotcraft/pecot/issues/220))
- `pecot dependabot sync` の Tracker の表を、security alert の Tracker と同じ形にする。 ([#182](https://github.com/pecotcraft/pecot/pull/182), [#180](https://github.com/pecotcraft/pecot/issues/180))
  列は `title | PR | checks` で、3 列目は最後の commit の検証の結果を書く。0 件では `none` と書く。

- jsdom を 31 に上げた（テスト用の devDependency）。 ([#203](https://github.com/pecotcraft/pecot/pull/203), [#198](https://github.com/pecotcraft/pecot/issues/198))
  lock の作り直しで、推移依存も変わった。

- CLI の出力の行を作る共通の関数を、Python と Node に足した。 ([#219](https://github.com/pecotcraft/pecot/pull/219), [#205](https://github.com/pecotcraft/pecot/issues/205))
  コマンドの出力はまだ変わらない。

- `pecot` の全コマンドの `--help` の文言を英語にした。 ([#227](https://github.com/pecotcraft/pecot/pull/227), [#207](https://github.com/pecotcraft/pecot/issues/207))
  コマンドが出す行の文言は変わらない。

- hooks がエージェントへ返すメッセージを英語にした。行の頭は `error:`・`warning:`・`note:` のどれかになる。 ([#228](https://github.com/pecotcraft/pecot/pull/228), [#209](https://github.com/pecotcraft/pecot/issues/209))
  eslint・validator・textlint が出す文言と、参照の YAML の抜粋は変わらない。

- auto-push は、active な Issue のブランチだけを wip/ へ push する。 ([#152](https://github.com/pecotcraft/pecot/pull/152), [#147](https://github.com/pecotcraft/pecot/issues/147))
  push の後で wip/ の追跡 ref を消すので、最初の push でも pre-push の hook が動く。

- 依存パッケージを 2 件更新。(#150) ([#224](https://github.com/pecotcraft/pecot/pull/224), [#220](https://github.com/pecotcraft/pecot/issues/220))
  `pydantic` を 2.14.2 から 2.14.3 に更新。
  `typer` を 0.27.3 から 0.28.0 に更新。

### ⚠️  Breaking Changes

- `pecot pr create` が、Summary に画像も `screenshot` の理由も無い本文を止める。 ([#190](https://github.com/pecotcraft/pecot/pull/190), [#183](https://github.com/pecotcraft/pecot/issues/183))
  本文の検証の失敗の終了コードが、1 から 3 に変わる。

- `pecot pr merge` を廃止し、マージ後の片付けを `pecot pr cleanup` に分けた。 ([#163](https://github.com/pecotcraft/pecot/pull/163), [#162](https://github.com/pecotcraft/pecot/issues/162))
  マージは `gh pr merge` で行い、merge queue のあるリポでも w-merge が queue のマージを待ってから片付ける。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 3.1.0 (2026-11-09)

### 🚀 Features

- Playwright の MCP サーバが、pnpm を宣言したリポジトリで起動しない問題を直した。 ([#140](https://github.com/pecotcraft/pecot/pull/140), [#139](https://github.com/pecotcraft/pecot/issues/139))
  GitHub Copilot CLI では、どのリポジトリでも起動しなかった。
  pecot-workflow にも、同じ Playwright の MCP サーバ `pecot-workflow-playwright` を登録した。

- pecot security sync は、security alert を 1 件ずつ Issue にせず、Tracker 1 件の一覧を alert の今の状態で書き直す。 ([#108](https://github.com/pecotcraft/pecot/pull/108), [#105](https://github.com/pecotcraft/pecot/issues/105))
  Issue の種類に tracker を足し、月 1 回の見直しの Issue を作る security review-exceptions をやめる。

- 計画の自動投稿をやめ、w-active / w-quick が確認の前に Issue へ投稿する形にした。 ([#109](https://github.com/pecotcraft/pecot/pull/109), [#106](https://github.com/pecotcraft/pecot/issues/106))
  `pecot issue comment` は投稿したコメントの URL を書き戻し、次からはそのコメントを書き換える。
  プランモードの前後のリマインダーは、ExitPlanMode の後の案内だけにした。

- `.pecot/.gitignore` を利用リポで追跡する許可の一覧にし、hook が動く前でも生成物を管理外にする。 ([#127](https://github.com/pecotcraft/pecot/pull/127), [#122](https://github.com/pecotcraft/pecot/issues/122))
  session-start の案内の設定キーは `gitignore-track-notice` に変わる。

- pecot security sync が、main の security alert をボードの Issue にし、閉じた alert の Issue を閉じる。 ([#100](https://github.com/pecotcraft/pecot/pull/100), [#84](https://github.com/pecotcraft/pecot/issues/84))
  review-exceptions が例外の見直しの Issue を作り、preflight は 3 種の open の alert で止まる。


### 🩹 Fixes

- w-release の nx の手順で、**`versionPlans` をオブジェクトで書いたリポ**も同じ扱いになることを書く。 ([#149](https://github.com/pecotcraft/pecot/pull/149), [#143](https://github.com/pecotcraft/pecot/issues/143))
- `pecot issue comment <ファイル>` が、PR へのコメントも同じファイルで書き換えられるようにした。 ([#148](https://github.com/pecotcraft/pecot/pull/148), [#146](https://github.com/pecotcraft/pecot/issues/146))
  書き戻した `comment_url` が `/pull/<番号>#issuecomment-<id>` の形のときに、`comment_url の形が違います` で止まっていた。
  `comment_url` のホストが設定のホストと違えば、書き換えずに止まる。

- テストの target の説明文を、CI がテストを動かす前提に直した。動きは変わらない。 ([#144](https://github.com/pecotcraft/pecot/pull/144), [#66](https://github.com/pecotcraft/pecot/issues/66))
- security alert の Tracker の題を `[Tracker] security alert — <立てた日>` にする。 ([#114](https://github.com/pecotcraft/pecot/pull/114), [#111](https://github.com/pecotcraft/pecot/issues/111))
  本文は、判断の要る open の alert を種類ごとの見出しと表に分けた一覧だけにし、直った alert の行は消す。
  例外の見直しの条件は Tracker に出さず、`pecot release preflight` が表示する。

- リポジトリを root の 1 つの pnpm workspace にまとめ、lock を root の 1 つにした。libs/text-rules は workspace: で参照する。 ([#115](https://github.com/pecotcraft/pecot/pull/115), [#113](https://github.com/pecotcraft/pecot/issues/113))
- hook のスクリプトの置き場を変えた参照を直した。 ([#107](https://github.com/pecotcraft/pecot/pull/107), [#64](https://github.com/pecotcraft/pecot/issues/64))
- hosts.json の無い checkout でも、github.com のトークンを環境変数 `PECOT_GITHUB_COM_TOKEN` から読むようにした ([#104](https://github.com/pecotcraft/pecot/pull/104), [#84](https://github.com/pecotcraft/pecot/issues/84))
- 違うパッケージマネージャの install を、各 package.json の devEngines.packageManager で止めるようにした。 ([#81](https://github.com/pecotcraft/pecot/pull/81), [#52](https://github.com/pecotcraft/pecot/issues/52))
- ホスト名や URL を部分一致で調べていたテストの assert を、期待する値全体の比較に改めた。利用者から見える振る舞いは変わらない。 ([#73](https://github.com/pecotcraft/pecot/pull/73), [#58](https://github.com/pecotcraft/pecot/issues/58))
- pecot pr merge が、既に消えた head ブランチを削除済みとして扱い、wip ブランチも消すようにした。 ([#76](https://github.com/pecotcraft/pecot/pull/76), [#72](https://github.com/pecotcraft/pecot/issues/72))
- pecot pr merge が、Closes の自動クローズと重なった Issue を既にクローズ済みとして扱う。ほかの失敗では、GitHub が返した理由を警告に添える。 ([#79](https://github.com/pecotcraft/pecot/pull/79), [#78](https://github.com/pecotcraft/pecot/issues/78))
- w-release の手順書の例のリポ名を pecot にした。 ([05e4403](https://github.com/pecotcraft/pecot/commit/05e4403))

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 3.0.0 (2026-11-04)

pecotcraft/pecot で公開した最初の版。
