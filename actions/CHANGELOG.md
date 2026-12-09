## 1.3.1 (2026-11-30)

### 🩹 Fixes

- ブランチ名を読み取る処理のコメントと w-help の参照を、今のブランチ名の組み方とカードの動かし方に合わせた。 ([#975](https://github.com/pecotcraft/pecot/pull/975), [#952](https://github.com/pecotcraft/pecot/issues/952))
- 本文の検証と `Closes #N` の探索が、コードブロックを GitHub と同じ形（CommonMark と GFM）で見つけるようにした。 ([#979](https://github.com/pecotcraft/pecot/pull/979), [#956](https://github.com/pecotcraft/pecot/issues/956))
  4 個以上の空白かタブで字下げした ```` ``` ```` の行を、フェンスとして読まない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 1.3.0 (2026-11-30)

### 🚀 Features

- `workflow_doctor` の `auto` が、起動ラベル・Status の Needs Attention・ボードの既定の自動化・CI の名前を確かめるようにした。 ([#961](https://github.com/pecotcraft/pecot/pull/961), [#716](https://github.com/pecotcraft/pecot/issues/716))
  w-onboarding に、自動処理を入れる Step を足した。


### 🩹 Fixes

- 自動処理の結果のファイルの本文がテンプレートに合わないときも、`auto-finish` が本文をコードブロックに入れて結果のコメントを書くようにした。 ([#954](https://github.com/pecotcraft/pecot/pull/954), [#948](https://github.com/pecotcraft/pecot/issues/948))
  スキル w-auto に、結果のファイルの本文の書き方を書いた。

- pecot-workflow のすべての MCP ツールが入力 `directory` を受け、渡した Git リポジトリのルートで動くようになった。 ([#966](https://github.com/pecotcraft/pecot/pull/966), [#959](https://github.com/pecotcraft/pecot/issues/959))
  Git の外のセッションで `directory` を省くと、直下の Git リポジトリを候補に挙げて失敗を返す。instructions にも候補を並べる。

- 自動レビューと引き継ぎの雛形が `PECOT_AGENT_APP_*` を読まなくなり、自動処理の鍵を置いても投稿者が替わらない。 ([#953](https://github.com/pecotcraft/pecot/pull/953), [#941](https://github.com/pecotcraft/pecot/issues/941))
  Claude の GitHub App を入れられないリポでは、自動レビューが動かない。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 1.2.0 (2026-11-29)

### 🚀 Features

- pecot-workflow の MCP サーバから、GitHub の API を呼ぶ処理をなくした。 ([#926](https://github.com/pecotcraft/pecot/pull/926), [#799](https://github.com/pecotcraft/pecot/issues/799))
  tracker-sync の source に issue-surface を足し、Issue の機能の写しと今のスキーマの差を Tracker に書く。

- **`github-ops` の `pr-attach`** を足し、クラウドのスレッドの w-pr が PR に画像を載せられるようにした。 ([#927](https://github.com/pecotcraft/pecot/pull/927), [#911](https://github.com/pecotcraft/pecot/issues/911))
  雛形 `pecot-github-ops.yml` は版 3 で、secret `PECOT_ATTACH_TOKEN` に fine-grained PAT を置いて使う。

- **`github-ops` の `markdown-render`** を足し、w-pr は端末とクラウドのどちらの Markdown もこれで描く。 ([#937](https://github.com/pecotcraft/pecot/pull/937), [#915](https://github.com/pecotcraft/pecot/issues/915))
  雛形 `pecot-github-ops.yml` は版 4 になったので、`workflow_install` で置き直す。

- 自動処理が作った PR の CI が落ちると、雛形 `pecot-auto.yml` が `workflow_run` で起動するようにした。 ([#945](https://github.com/pecotcraft/pecot/pull/945), [#715](https://github.com/pecotcraft/pecot/issues/715))
  スキル w-auto の `ci-fix` が、同じブランチで直して push する。
  CI を直す回数が上限に達したときの結果のコメントに、落ちている CI の名前と実行の記録の URL を書くようにした。

- ボード・ブランチ・PR・ボードの設定・リリースを、公式の GitHub MCP と github-ops で書く形にした。 ([#913](https://github.com/pecotcraft/pecot/pull/913), [#798](https://github.com/pecotcraft/pecot/issues/798))
  チェックのツールを 5 つ足し、GitHub に読み書きしていた 11 のツールをなくした。


### 🩹 Fixes

- auto-gate・auto-finish の action が、プロジェクトの設定を選べないときに止まらず、Issue に結果のコメントを書くようにした。 ([#935](https://github.com/pecotcraft/pecot/pull/935), [#850](https://github.com/pecotcraft/pecot/issues/850))
  コメントは `setup-missing` で、原因と直し方を書き、起動ラベルを外す。

- `pecot-github-ops.yml` の雛形に、`workflow-doctor` の run で出る `permission-actions-variables` の警告の理由を書いた。 ([#894](https://github.com/pecotcraft/pecot/pull/894), [#887](https://github.com/pecotcraft/pecot/issues/887))
  入力が `create-github-app-token` に宣言されていないだけで、権限は付く。雛形の版は 2 に上げた。

- nx の project 名・リリースのグループ名・定義書の名前を、タグと同じ **pecot-actions** にそろえた。action の動作は変わらない。 ([#899](https://github.com/pecotcraft/pecot/pull/899), [#892](https://github.com/pecotcraft/pecot/issues/892))
- `lint-dist` が、commit した `<処理>/dist` の中のファイルを比べるようにした。 ([#912](https://github.com/pecotcraft/pecot/pull/912), [#906](https://github.com/pecotcraft/pecot/issues/906))
  build は `<処理>/dist` を消してから作るので、source の無くなった古い dist も見つかる。action の動作は変わらない。

- CHANGELOG の版の節から作るリリースノートに、ファイル末尾の版のリンク定義が入らないようにした。 ([#924](https://github.com/pecotcraft/pecot/pull/924), [#916](https://github.com/pecotcraft/pecot/issues/916))
  本文が使うリンクと脚注の定義だけを残し、節の外にある定義は本文の末尾に加える。
  `release_check` の返すリリースノートと、release-check の action の出すリリースノートに当たる。

- `link-branch` がブランチを作れなかったとき、同じ名前のブランチの有無を読み、エラーの文で理由と直し方を示すようにした。 ([#925](https://github.com/pecotcraft/pecot/pull/925), [#917](https://github.com/pecotcraft/pecot/issues/917))
  同じ名前のブランチが Issue につながっていれば、`gh issue develop` と同じく作らずに返す。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 1.1.0 (2026-11-27)

### 🚀 Features

- MCP のサーバを npm の `@pecot/workflow-mcp` から npx で起動するようにし、`bin/` と `pecot` の CLI をなくした。 ([#862](https://github.com/pecotcraft/pecot/pull/862), [#794](https://github.com/pecotcraft/pecot/issues/794))
  release check の判定を workflow-core に移し、同じ判定の `release-check` の action を足した。

- Issue とコメントを公式の GitHub MCP で書く形にし、pecot-workflow は書く前に通すチェックのツールだけを持つ。 ([#891](https://github.com/pecotcraft/pecot/pull/891), [#797](https://github.com/pecotcraft/pecot/issues/797))
  Issue を読み書きする 8 つのツールをなくし、テンプレートの frontmatter を公式のツールの引数の名前にした。
  自動処理の雛形は公式の MCP サーバを Docker で起動するので、`workflow_install` で入れ直す。

- 公式の GitHub の MCP に手の無い操作を 1 つずつ行う `github-ops` の action と、雛形 `pecot-github-ops.yml` を足した。 ([#861](https://github.com/pecotcraft/pecot/pull/861), [#793](https://github.com/pecotcraft/pecot/issues/793))
  `workflow_install` と `workflow_doctor` が、この雛形も扱う。


### 🩹 Fixes

- 開発用のテストの **Allure の結果** に、重大度（severity）を付けた。プラグインとライブラリの動作は変わらない。 ([#869](https://github.com/pecotcraft/pecot/pull/869), [#812](https://github.com/pecotcraft/pecot/issues/812))
- 開発用のテストの **Allure の結果** に、テストの層（unit・integration・e2e）を付けた。プラグインとライブラリの動作は変わらない。 ([#870](https://github.com/pecotcraft/pecot/pull/870), [#813](https://github.com/pecotcraft/pecot/issues/813))
- 開発用の依存（**nx 24.0.7・typescript-eslint 8.74.0・vitest 5.1.2** など）を更新した。プラグインとライブラリの動作は変わらない。 ([#856](https://github.com/pecotcraft/pecot/pull/856), [#854](https://github.com/pecotcraft/pecot/issues/854))
- `pecot-review.yml` の雛形のコメントに残っていた CLI のコマンドを、`workflow_install` の案内に直した。 ([#888](https://github.com/pecotcraft/pecot/pull/888), [#866](https://github.com/pecotcraft/pecot/issues/866))
  あわせて、#794 で中身を変えた auto・board-sync の雛形も版を上げた。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

# 1.0.0 (2026-11-27)

### ⚠️  Breaking Changes

- Actions だけで動く処理を、ワークフローが `uses:` で呼ぶ pecot の action（`actions/`）に移した。 ([#845](https://github.com/pecotcraft/pecot/pull/845), [#792](https://github.com/pecotcraft/pecot/issues/792))
  MCP から `board_sync` など 6 つのツールを消し、雛形は npx の代わりに action を SHA で固定して呼ぶ。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

<!-- この行は初回リリース前に必要。nx release は先頭へ追記する -->
