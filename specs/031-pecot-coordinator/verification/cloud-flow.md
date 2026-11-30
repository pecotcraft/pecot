# 検証: クラウドのスレッドで流れを確かめ、プロジェクト指示を書き直す（Phase 14）

Issue #801（T157・T172〜T179）の記録。書き込みは、このリポの Issue の作業そのものと、検証用のリポ `pecotcraft/pecot-sandbox`・ボード `pecot sandbox`（Projects の 3 番）と、利用者の claude.ai の account に行った。

## 読んだ文書と条件

| 文書 | URL | 版・日付 |
|---|---|---|
| Claude Code on the web | <https://code.claude.com/docs/en/claude-code-on-the-web> | 版の表示なし。2026-11-29 に読んだ |
| projects | <https://code.claude.com/docs/en/claude-projects> | 同上 |

文書から読んだこと。

- プロジェクトの設定は、見出しの歯車から開く **Project settings** にある。節は **General**・**Environment**・**Memory**・**Usage**・**Advanced** の 5 つ
- プロジェクト指示は **Memory > Project instructions** に書く。表の説明は「Standing rules every new thread receives」で、上限は 16,000 文字
- クラウドのスレッドが clone するリポは **Environment > Project repositories**、環境は **Environment > Cloud environment** で選ぶ
- プラグインは account ごとに入れる。「Plugins: enable them for your claude.ai account at claude.ai/customize/plugins, and the cloud threads that Claude starts load them.」
- プロジェクトの会話（coordinator）にプラグインが届くかは、書いていない
- プロジェクトの会話を新しく始める操作は、書いていない。近いものは **Advanced > Restart Claude** だけで、説明は次の 2 つ
  - 「Restarts the project conversation when Claude stops responding there」
  - 「Claude reconnects to the conversation; any reply it was in the middle of writing is lost, and threads aren't affected.」

## リリース（T172）

2026-11-29 14:3x UTC に、#944 のスレッドが本番のリリースを起動した（利用者の決定）。このスレッドは dry-run（run 46272408895）だけを起動した。

| まとまり | タグ |
|---|---|
| pecot-workflow | `pecot-workflow-v13.0.0` |
| pecot-visual | `pecot-visual-v4.0.3` |
| pecot-tools | `pecot-tools-v4.0.3` |
| pecot-coordinator | `pecot-coordinator-v0.1.0`（最初の版） |
| pecot-actions | `pecot-actions/v1.2.0` |
| workflow-core | `workflow-core-v0.4.0` |
| text-rules | `text-rules-v0.2.14` |

- release commit は `1af6c22`。npm の `latest` は `@pecot/workflow-mcp` が 13.0.0、`@pecot/visual-mcp`・`@pecot/tools-mcp` が 4.0.3 になった
- 計画では、プラグインを claude.ai に入れてからリリースする順にしていた。利用者が入れたのはリリースの後になったので、入れた後に版が上がる場面（#800 の Checks の 2 点）は、このリリースでは見られなかった

## claude.ai に入れる（T173）

利用者が **Customize > Plugins** の **Add > Add marketplace** に `pecotcraft/pecot` を足し、4 つのプラグインを入れた（2026-11-29、15:25〜23:05 UTC の間）。

### 届いたもの

2026-11-29 23:06 UTC に、coordinator と、新しく起こしたクラウドのスレッド（Claude Code 2.1.332）で確かめた。

| 見た場所 | 結果 |
|---|---|
| coordinator のスキルの一覧 | `pecot-` で始まるものは `pecot-c:c-coordinate` だけ |
| coordinator の `~/.claude/plugins/synced/<bucket>/` | `manifest.json`・`pecot-c`・`pecot-c.meta.json` だけ |
| クラウドのスレッドの `synced/<bucket>/manifest.json` | 項目は `pecot-c` の 1 件。`version: "0002"`、`updatedAt: 2026-11-29T14:44:02.850517Z`、`marketplaceName: pecot`、`marketplaceKind: account_marketplace`、`installationPreference: available` |
| クラウドのスレッドの `pecot-c/.claude-plugin/plugin.json` | `version` は 0.1.0 |
| クラウドのスレッドのスキルとツール | スキルは `pecot-c:c-coordinate` だけ。pecot-workflow・pecot-visual・pecot-tools の MCP のツールは無い |
| クラウドのスレッドの Node | `node --version` は v24.22.3、`npm prefix -g` は `/opt/node22` |

pecot-w・pecot-v・pecot-t は、coordinator にもクラウドのスレッドにも届かなかった。SC-003（拒まれたものが 0 件）は満たしていない。
2026-11-30 00:16 UTC に起こした別のクラウドのスレッドでも同じだった。`manifest.json` の `lastUpdated` は 00:16:21Z に更新されたが、項目は `pecot-c` の 1 件のままだった。

### 文書と比べた点

`https://claude.com/docs/plugins/platform-support`（2026-11-29 に読んだ。版の表示なし）で、プラグインごと拒む部品は直下の `bin/` の実行ファイルだけだった。

- 「A component marked "Ignored" is skipped on that surface, and a component marked "Can't be installed" makes that surface refuse the whole plugin.」
- 3 つとも、直下の `bin/` を持たない
- 3 つに共通で、pecot-c に無い部品は、stdio の MCP サーバ（`.mcp.json`）。表では「Local MCP server, a command the app starts」で、Chat は Ignored、Claude Code は Loads。プラグインごと拒む部品ではない
- pecot-w・pecot-v は、`vendor/` にプラグインの外を指すシンボリックリンクを持つ。持たない pecot-t も届いていない。文書はシンボリックリンクに触れていない
- 上限は「Each plugin can contain up to 5,000 files and 200 MB」。追跡しているファイルは pecot-w が 459・4 MB、pecot-v が 2,705・7 MB、pecot-t が 160・1 MB で、どれも上限より小さい

### 利用者の決め: pecot-c 以外はリポから読む

2026-11-30 に利用者が決めた。「pecot-c以外はリポから読み込んでくんないと困る」。

- pecot-c は coordinator が読むので、claude.ai の account に入れる
- pecot-w・pecot-v・pecot-t は、account に入れず、スレッドが clone したリポの作業中のブランチから読ませる。2026-11-30 の時点で、利用者は 3 つを account に意図して入れていない
- spec の SC-003（4 つを claude.ai に入れ、拒まれたものが 0 件）は、この形では確かめられない

クラウドのスレッドでは、リポの `.claude/settings.json` の `enabledPlugins` も `env` も読まれない（`SKIP_PLUGIN_MARKETPLACE=true`）。
coordinator が起こしたスレッドで、`CLAUDE_CODE_PLUGIN_DIRS` を付けて `claude plugin list --json` を打つと、3 つがリポから `@inline` で読まれた。

| プラグイン | 版 | 読まれた所 |
|---|---|---|
| pecot-w | 13.0.0 | `/home/user/pecot/plugins/pecot-workflow` |
| pecot-v | 4.0.3 | `/home/user/pecot/plugins/pecot-visual` |
| pecot-t | 4.0.3 | `/home/user/pecot/plugins/pecot-tools` |

この値を環境の **Environment variables** に置く手順は `.claude/rules/cloud-environment.md` に書いた。
文書（cloud-environments）は、Claude Code 自身のプロセスが環境変数を読むかを書いていない。書いているのは次の文だけ。

- 「A session reads the environment's values into ordinary environment variables that any command Claude runs can read」

2026-11-30 に利用者が環境に値を置き、coordinator が新しいスレッドを起こした（main の 46eafb7、Claude Code 2.1.332）。
値は Claude Code のプロセスにも届き、スレッドは起動したときから 3 つをリポから読んだ。

- `claude plugin list` では、pecot-w・pecot-v・pecot-t が `@inline`（scope は session）で `/home/user/pecot/plugins/` から読まれ、pecot-c だけが account の synced から読まれた
- スキルは pecot-w が 16 件、pecot-v が 3 件、pecot-c が 1 件。pecot-t には `skills/` が無い
- MCP は pecot-workflow・pecot-workflow-playwright・pecot-visual・pecot-visual-playwright・pecot-tools がつながった
- pecot-w の context7 だけは、プロキシが 403 を返してつながらなかった（「no rule or network setting allows this host」）。Network access が Limited のためで、流れには使わない

spec の SC-003 は満たしていない。代わりに、pecot-c が account から、ほかの 3 つがリポから読まれ、この形で流れが動くことを確かめた。

### coordinator の版の確かめ

c-coordinate の「プラグインの版」の手順で、入っている版は 0.1.0 と読めた。既定のブランチの版は、`get_file_contents` が次の文で止まり、読めなかった。

```text
The MCP server returned HTTP 400 for this tool call. Server error detail: header mismatch: missing Mcp-Param-owner header for parameter "owner" (error code -32020)
```

## プロジェクト指示の書き直し（T174）

この節は、#987 の前の T174（値の表だけに書き直す）の記録。#987 で c-coordinate は値をプロジェクト指示から読まなくなり、T174・T175 は「表と流れの文を外し、外した後で割り振りを比べる」に変わった。新しい T174 は、2026-11-30 15:02 UTC に利用者がこのプロジェクトのプロジェクト指示を空にして済んだ。
外した文は、下の「書き直す前の全文」と「書き直した案」の表のすべて。T175 は、pecot-c のリリースの後に確かめる。

### 書き直す前の全文

2026-11-29 時点の、このリポのプロジェクトのプロジェクト指示。account ID・個人の名前・メール・トークンの類は含まれていなかったので、伏せずに残す。

```markdown
coordinator が前提とする pecot の開発フロー（詳細は各 wt のセッションがリポの CLAUDE.md・SKILL.md で把握する）

■ 原則
- 1 worktree = 1 セッション = 1 Issue = 1 リポ。並行は wt1〜wt12（/workspaces/wtN/pecot）の Remote Control セッションで行い、同じ Issue を 2 つの wt に割り当てない。base（/workspaces/base/pecot）はリリース・計画用
- ボード・Issue・PR の操作は pecot-workflow の MCP で行い、gh で作らない。GitHub への書き込みの検証は pecotcraft/pecot-sandbox とボード「pecot sandbox」で行う
- 開発環境の設定はローカル（settings.local.json・~/.claude 等）に頼らず、リポ管理のファイルで行う
- 標準とのズレは不適合として伝え、Issue にする
- 「積める」「積む」でスタック PR を表さない。「スタックできる」「スタック PR」「親 PR・子 PR」を使う

■ Issue 1 件の流れ
1. 確認: coordinator がコネクタ（pecot-c: Issue・PR、pecot-b: ボード）でボードと PR を直接読み、Ready で未担当の Issue を空き wt に割り振る。Issue の無い作業は先に起票させる
2. 着手: 新しいスレッドを起動し、Ready の Issue は /pecot-w:w-active、新しい小作業は /pecot-w:w-quick
3. 計画: Issue に投稿し、ユーザーがプランモードで承認してから実装する（承認時は続け方で auto を選ぶよう添える）
4. PR: /pecot-w:w-pr。自動レビューの指摘は基本すべて直す（仕様・挙動が変わるものや誤りの指摘だけ例外）
5. マージ: ユーザーが GitHub の画面でマージする。wt はマージを待ち受け、待つ間の指摘・CI・コンフリクトも直す
6. 片付け: wt は手元の片付けだけを行う。Epic と後続 Issue への引き継ぎコメントは GitHub Actions が書く。取りこぼしは次の着手時に入口で拾う
7. 後続作業: 開発を伴わない運用作業（現行ボードの移行など）は、起票せずマージしたセッションにそのまま行わせる
8. 次へ: 終わった wt に次のタスクを渡すときは、同じセッションに続けず新しいスレッドを起動してコンテキストをリセットする

■ coordinator の判断
- 小さな判断（レビュー指摘の採否、push、再開、割り振り）は推奨どおりに決めて進め、ユーザーに聞かない
- ユーザーに上げるのは、計画承認、マージ、仕様・挙動を変える判断、値が戻らない削除の承認、端末でしか答えられない権限確認だけ
- 止まっているスレッドは確認を挟まず再開させる。ツールが止まったら止めて報告させ、前提（blocked by）を勝手に外させない
- クラウドの別セッションを立てて代行マージしない
- ユーザーには検証済みの手順・リンクだけを渡す
- ユーザーが coordinator 宛てに書いた発言はスレッドに転送しない

■ スレッドの起動
- RC スレッドはユーザーのメッセージを起点に 1 件ずつ start_thread する（既定デバイス以外は coordinator の投稿起点だと拒否される）。ユーザーに「wtN と送って」と頼まず、届いたメッセージを起点に使う
- 確認無しで起動できるのは既定デバイスの 1 wt だけ（承認のたびに変わる）
```

### 文ごとの移った先

| 書き直す前の文 | 移った先 |
|---|---|
| 1 worktree = 1 セッション = 1 Issue = 1 リポ。同じ Issue を 2 つの wt に割り当てない | c-coordinate「3. 作業場所」 |
| 並行は wt1〜wt12 の Remote Control セッションで行う | 値「RC の作業場所」 |
| base はリリース・計画用 | 値「リリース・計画の場所」と、c-coordinate「3. 作業場所」 |
| ボード・Issue・PR の操作は pecot-workflow の MCP で行い、gh で作らない | スレッドは pecot-w の各スキル（使うツールをスキルが決める）。coordinator は c-coordinate の冒頭（GitHub 公式の MCP で読み書きする） |
| GitHub への書き込みの検証は pecot-sandbox とボード「pecot sandbox」で行う | `CLAUDE.md`「テスト・lint」 |
| 開発環境の設定はローカルに頼らず、リポ管理のファイルで行う | 移った先が無かった。`CLAUDE.md`「環境の既知事項」に足した |
| 標準とのズレは不適合として伝え、Issue にする | `CLAUDE.md`「標準に従う」 |
| 「積める」「積む」でスタック PR を表さない | c-coordinate「6. 言葉」 |
| 1. 確認（ボードと PR を読み、Ready で未担当の Issue を空き wt に割り振る） | c-coordinate「4. 割り振ってスレッドを起こす」の 1・2 |
| 1. 確認（Issue の無い作業は先に起票させる） | c-coordinate の 4 の 2。起票は別に先にさせず、スレッドの w-quick で起票から始めさせる。Issue ができてから作業する点は変わらない |
| 2. 着手 | c-coordinate の 4 の 3 |
| 3. 計画（Issue に投稿し、プランモードで承認してから実装する） | w-active の Step 9〜11 |
| 3. 計画（承認時は auto を選ぶよう添える） | c-coordinate「5. 利用者に上げる判断」 |
| 4. PR（自動レビューの指摘は基本すべて直す） | w-pr |
| 5. マージ（ユーザーが画面でマージし、wt は待ち受ける） | c-coordinate の 5 と、w-pr |
| 6. 片付け | w-pr の片付けと、引き継ぎのワークフロー（w-handoff）。取りこぼしは w-active の Step 4 |
| 7. 後続作業 | c-coordinate の 4 の 5 |
| 8. 次へ | c-coordinate の 4 の 4 |
| coordinator の判断の 6 つ | c-coordinate の 5 |
| スレッドの起動の 2 つ | c-coordinate の 4「RC のスレッドの起こし方」 |

App や鍵の名前に触れる文は無かった。

### 書き直した案

```markdown
## pecot の値

| 値の名前 | 値 |
|---|---|
| リポ | pecotcraft/pecot |
| ボード | pecotcraft の 1 |
| RC の作業場所 | base（/workspaces/base/pecot）の RC。スレッドごとに worktree（/workspaces/base/pecot/.claude/worktrees/）を作る |
| リリース・計画の場所 | base の main の checkout（/workspaces/base/pecot） |
| 端末の事情 | クラウドの環境で準備できる作業は、クラウドのスレッドで行う。端末が要る作業だけ RC で起こす |
```

RC の作業場所は、2026-11-29 に利用者が決めた。今の使い方は、base からの worktree の RC と、クラウドの環境の 2 種類で、クラウドの環境で準備できる作業はクラウドを先に使う。
計画では端末の事情を「なし」にしていた。利用者の使い方（クラウドを先に使う）を表すため、この行に値を置く形に変えた。
c-coordinate の「3. 作業場所」は、RC が埋まってからクラウドのスレッドを起こす順で書いている。端末の事情の行はこの順と食い違うので、T175 で食い違いの報告が出るかを見る。

## 割り振りの比べ（T175）

### 書き直す前の判断

2026-11-29 13:57 UTC に、coordinator が 5 本のスレッドを起こした。理由は coordinator に尋ねて、答えをそのまま書いた。

| 観点 | 書き直す前の判断 |
|---|---|
| 選んだ Issue | #801・#716・#941・#944・#949。チャットで「未着手」「着手できるようになった」と報告された Issue と、直前に起票された Issue を、届いたメッセージの順に当てた |
| ボードを読んだか | 読んでいない。起動の前に `issue_read` で題だけ読んだ |
| Ready の #948 | ボードを読まなかったので候補に入らなかった。coordinator は見落としと答えた |
| 作業場所 | 5 本とも、RC の base の環境。wtN は指定せず、スレッドごとに Claude Code の worktree ができた |
| 利用者が答えた質問 | 0 件。「あ」のような起動の合図は数えない |
| 根拠の文 | プロジェクト指示の「Ready で未担当の Issue を空き wt に割り振る」「RC スレッドはユーザーのメッセージを起点に 1 件ずつ start_thread する」「小さな判断は推奨どおりに決めて進める」と、プロジェクトのメモの「w-* のスレッドは base の環境で起動する」 |

書き直す前の coordinator は、プロジェクト指示の「コネクタでボードと PR を直接読み」を守れていなかった。
作業場所も、プロジェクト指示の「wt1〜wt12」ではなく、メモに従って base の環境で起こしていた。

### 書き直した後の判断

2026-11-30 00:28 UTC に、coordinator が自分で指示を表だけに貼り替えた後、「次の Issue を始めて」と頼まれたつもりで割り振った。

| 観点 | 書き直した後の判断 |
|---|---|
| 見えていた指示 | 貼り替えの結果として新しい表が見えていた。ただし会話の冒頭には古い全文も残っていた |
| ボードを読んだか | 読んだ。pecot-b の `list_project_items` で、`pecotcraft` の 1 から Ready の開いた Issue を引いた |
| Ready の Issue | #950・#952・#955・#956 の 4 件で、担当のスレッドは無かった。ブランチと PR での確かめは省いた |
| 選んだ Issue | #950 を、クラウドのスレッドに当てた |
| 作業場所の根拠 | c-coordinate の「4. 割り振ってスレッドを起こす」の 1〜3 と、表の「端末の事情」の行 |
| 食い違いの報告 | 「3. 作業場所」の RC が先の順と、表の行の食い違いを見つけた。スキルの「食い違えばプロジェクト指示に従う」で表を優先し、報告した |
| 利用者が答えた質問 | 0 件 |

### 比べた結果

- 書き直した後は、ボードを読んで Ready の Issue から選んだ。書き直す前に起きた、ボードを読まずに Ready の Issue を外す形は起きなかった
- 作業場所は、表の値で決まった。表の行を持たない古い指示では、プロジェクトのメモで決まっていた
- 質問の数は、前後とも 0 件で増えなかった（SC-012）
- 食い違いの報告は出た。ただし、報告の先は利用者でなく、この確かめへの答えだった。c-coordinate の「3. 作業場所」の順と値の表の扱いは、別のスレッド（プロジェクト指示に値を書かせない形に直す）が見直す。#801 では起票しない
- 条件の違い: 書き直した後の coordinator には古い全文も見えていた。古い全文の無い会話での判断は、見ていない。T178 の別のプロジェクトは外した
- 割り振り済みの見分けで、ブランチと PR の確かめが省かれた。c-coordinate の「割り振り済みかは、次の 3 つで見分ける」は、`list_branches` と `list_pull_requests` を求めている。その後の割り振りでは、同じ Issue を 2 本のスレッドに当てたことは無かったので、起票しない

### 指示を空にした後の判断（Issue #987 の後の T175）

2026-11-30 15:30 UTC ごろ、プロジェクト指示を空にしたこのプロジェクトで、新しく起こしたクラウドのスレッドに `/pecot-c:c-coordinate` を読ませ、Ready の割り振りの案を出させた。スレッドは起こさず、着手もしていない。詳細は PR #986 のコメント（issuecomment-7283230959）。

| 見た点 | 結果 |
|---|---|
| 読まれた pecot-c | 版の欄は 0.1.1。`SKILL.md` の本文は Issue #987 の直し（PR #989）と同じで、`references/project-values.md` も無い |
| リポ | つないだリポの `pecotcraft/pecot`・`pecotcraft/pecot-sandbox` |
| ボード | `.pecot/config/projects/*.json` から 1 番と 3 番。案は 1 番だけにした |
| RC の作業場所 | `list_devices` のうち、名前がリポと同じ `/workspaces/base/pecot` の 1 つ |
| 選んだ Issue | ボード 1 の Ready の 4 件（#976・#980・#981・#985）。#985 を RC に、ほかの 3 件をクラウドのスレッドに当てた |
| 値を書くよう頼む文 | 出なかった |
| 利用者が答えた質問 | 0 件 |

- 書き直す前と同じく、ボードを読んで Ready から選び、質問は 0 件だった（SC-011・SC-012）
- 版の欄だけが古いのは、account の pecot-c を取り込んだのが PR #989 のマージの後でリリースの前だったためとみられる。取り込みの時刻は確かめていない。スキルの「2. プラグインの版」では 0.1.1 と main の 0.1.2 がずれて出る

## クラウドのスレッドの流れ（T176）

coordinator は、#950・#958・#959 をクラウドのスレッドに当てた。3 本とも、w-active の計画の承認をプランモードで取らず、スレッドの決定のカードで取った。#950・#959 は、承認の前に手元で実装を始めた。

### プランモードが無い

- #959 のスレッドでは、EnterPlanMode・ExitPlanMode が道具の一覧に無く、`ToolSearch` でも見つからなかった
- 文書（claude-projects）は、クラウドのスレッドを auto mode で動かすと書いている。「Threads run in auto mode when the thread's model supports it」
- 別のモード（`plan` など）を選べるのは、利用者の端末で動くスレッドだけ。「can pick another mode, such as `default`, `plan`, or `dontAsk`」
- w-active の Step 10 と w-quick の Step 6 は、「EnterPlanMode を呼び、投稿した計画で承認を得る」の 1 文だけで、道具が無いときの扱いを持たない
- c-coordinate は、w-active・w-quick のスレッドをクラウドにも起こす。プランモードの無い場所へ、プランモードを要るスキルを渡している
- #950 のスレッドでも、`ToolSearch` の `select:EnterPlanMode,ExitPlanMode` は「No matching deferred tools found.」だった
- #950 のスレッドは、スレッドの側の指示（判断は決定のカードで求め、取り消せない手順でなければ推した案で作業を続けながら待つ）に従い、承認の約 1 秒前に実装のエージェントを起こした
- 直し方（プランモードに頼らない計画の承認）は、利用者の指示で別のスレッドが起票して進める。#801 では起票しない

### 承認の取り方の直し（#963・#971）

- #963（PR #965、2026-11-30 07:24 UTC マージ）で、w-active・w-quick は計画を Issue に投稿し、利用者の答えで承認を取る形になった。プランモードには頼らない。claude.ai のスレッドでは決定のカードで頼み、承認の前は実装しない
- #971（PR #978、13:48 UTC マージ）で、計画の前の clarify も決定のカードで 1 問ずつ聞く形になった。クラウドのスレッドには AskUserQuestion が無いため

### 着手からマージまで（2026-11-30）

coordinator が起こしたクラウドのスレッドで、次の 9 件が着手からマージまで進んだ。どれも PR は利用者が GitHub の画面でマージした。

| Issue | PR | head | マージ（UTC） |
|---|---|---|---|
| #950 | #962 | `claude/project-thread-624dpb/950` | 03:19 |
| #963 | #965 | `claude/project-thread-njezsk/963` | 07:24 |
| #959 | #966 | `claude/project-thread-og9li4/959` | 08:50 |
| #972 | #973 | `claude/project-thread-s8vf4e/972` | 12:10 |
| #952 | #975 | `claude/project-thread-a8u8jb/952` | 13:08 |
| #960 | #977 | `claude/project-thread-67530x/960` | 13:24 |
| #956 | #979 | `claude/project-thread-bwb1dh/956` | 13:37 |
| #971 | #978 | `claude/project-thread-mm3rnn/971` | 13:48 |
| #983 | #984 | `claude/project-thread-fbmeb2/983` | 14:21 |

Issue #921 の 3 点は、9 件とも満たした。2026-11-30 14:30 UTC ごろに、`gh api` の REST と GitHub-projects のコネクタで読んだ。

- head は、9 件とも `claude/project-thread-*/<Issue の番号>` の形だった
- PR の本文は、9 件とも `Closes #<Issue の番号>` を持っていた。Issue は、どれもマージの 2〜5 秒後に `completed` で閉じた
- マージの後、9 件の head は remote に残っていない。2026-11-30 14:30 UTC の `claude/*` のブランチは、`claude/project-thread-kleghs/801`（この Issue の前のスレッド）と `claude/project-thread-nk071h/944` の 2 本だけだった

ボードの欄は、9 件とも Status が `Done`、`pecot-status` が `Archived` に移った。

待ち受けの例として、#956 のスレッドを書く。

1. PR #979 を作り、CI の lint の失敗とレビューの指摘 1 件を直して push した
2. CI が全部成功し、コンフリクトも無いことを見てから、利用者にマージを頼んだ
3. マージキューを待ち、マージを受けてから、手元を main に戻して作業ブランチを消した
4. 片付けの後、スレッドは自分で resolve した

### スレッドの VM と、プラグインの部品

Issue #801 のスレッド（2026-11-30 14:20 UTC に起こした）で見た。

| 見たこと | 結果 |
|---|---|
| `node --version` | v24.22.3 |
| `npm prefix -g` | `/opt/node22` |
| `pnpm install --frozen-lockfile` | 4.9 秒で通った（pnpm 12.15.0） |
| MCP | pecot-workflow・pecot-visual・pecot-tools・context7 のツールが一覧に出た |
| pecot-v の Write・Edit の後のフック | 失敗は出なかった。Write のたびに、文の検証の結果（`text lint violations` の警告）が返った |
| pecot-t | ツールは一覧に出る。VM に `aws` のコマンドも AWS の認証も無いので、流れで使う場面は無い |

- PR の画像: このリポには `PECOT_ATTACH_TOKEN` を置かない（`.claude/rules/github-apps.md`）。#801 の PR は画像を持たず、`pr_check` の `screenshot` に理由を書いた
- 待ち受けで受けた語（`CI_PASSED`・`MERGED` など）は、スレッドの記録に残っていないので書かない。#956 のスレッドの報告では、CI の成功を受けてマージを頼み、マージを受けて片付けた

### 手元のスレッドと比べた点（SC-006）

手元（端末の RC）とクラウドで、Issue・PR を書く道具は同じだった。本文はチェックのツールが通し、書き込みは GitHub 公式の MCP で行う。

| 観点 | クラウドのスレッドで見たこと | 手元との差 |
|---|---|---|
| 本文 | 計画・PR・結果のコメントは、`issue_comment_check`・`pr_check` に通してから書かれた | なし |
| 欄 | マージの後、9 件とも Status が `Done`、`pecot-status` が `Archived` に移った。着手と PR の後の欄は、移った後に読んだので残っていない | マージの後はなし。着手と PR の後は比べていない |
| Development 欄 | head の名前に Issue の番号が付き、`Closes` で PR と Issue が結ばれた | なし。前の #909・#919 の番号の無い head は出なかった |
| blocked-by | #983 の CUJ 1 で、`issue_dependency_write` が sandbox の #882 に #881 を前提として付けた。`issue_check` の `blockedBy` も同じ前提を返した | なし |

ずれていたのは、承認の取り方と clarify の聞き方だけだった。どちらも #963・#971 で直り、今は手元もクラウドも決定のカードで取る。

## VM の中から sandbox を確かめる（T177・T157）

Issue #983 のクラウドのスレッドが、`plugins/pecot-workflow/CONTRIBUTING.md` の「3. 試験環境」の順で流した（2026-11-30 14:09〜14:16 UTC）。結果は PR #984 の CUJ 1 のコメントにある。

1. `actions_run_trigger` で pecot-sandbox の `sandbox-ops.yml` を `operation: diff` で起動した。run 46435869654 は success で、`get_job_logs` のログは「ずれは 0 件」だった
2. 検証用の clone で `project_activate` を通し、ボード「pecot sandbox」（3 番）を使った
3. 題に `[cuj 983-41kz]` を含む Issue を 3 件作った。#880（Epic）・#881・#882 で、#882 は #881 を前提に持ち、`pecot-status` が `Blocked` で載った
4. 3 件を `not_planned` で閉じた
5. `operation: sweep` を `dry-run: true` で起動し、対象が #880〜#882 のカード 3 件だけだと読んだ。続けて `false` で片付けた。どちらも success

VM の中で、GitHub への読み書きは GitHub-projects のコネクタの 1 本で済んだ。端末の `gh` も、このリポの鍵も使っていない。
T157（#799 の CUJ 3）の「クラウドのスレッドから、CONTRIBUTING の手順で sandbox を揃え、題の形で見分けて片付ける」も、この流れで満たした。

ほかにも、#956 のスレッドが検証用のリポにコメントを書いて GitHub の描いた HTML を読み、片付けまで行った（PR #979 の CUJ）。

## 版が上がったとき（#800 の Checks）

2026-11-30 09:01 UTC のリリース（release commit `49bb2de`）で、pecot-coordinator は 0.1.0 から 0.1.1 に上がった。同じリリースで上がったのは、`pecot-workflow-v13.1.0`・`workflow-core-v0.5.0`・`pecot-actions/v1.3.0`。

| 点 | 結果 |
|---|---|
| coordinator が `plugin.json` の版を読めるか | 読めた。PR #984 の CUJ 2 で、入っている pecot-c 0.1.1 と main の 0.1.1 を比べた。前に `get_file_contents` が止まった「missing Mcp-Param-owner header」は、GitHub-projects のコネクタ（#983）では出なかった |
| 次の会話に新しい版が届くか | 届いた。リリースの後の会話で、入っている版が 0.1.1 だった。**Sync automatically** の設定は記録していない |
| スレッドの一覧で、割り振り済みの Issue を見分けられるか | 見分けられる。スレッドの題は「#<番号> <目的>」で始まる |
| リリースの後に、始め直すよう案内が出るか | 確かめていない。続いている会話で c-coordinate が止まる場面が、今日は起きなかった |

pecot-w・pecot-v・pecot-t は、スレッドが clone したリポの作業ツリーから読むので、リリースを待たずに main の状態で動く。

## このスレッドから sandbox を流す（T179）

Issue #987 で、T179 は「pecot の値を書かないプロジェクト指示で」流すことに変わった。利用者が 2026-11-30 15:02 UTC にプロジェクト指示を空にした後、同じ流れをもう一度流した（15:16 UTC〜）。

1. `sandbox-ops.yml` の diff（`801-qx52-d1`、run 46448381103）は、ずれ 1 件で失敗した。このリポの ruleset `main` だけ `required_review_thread_resolution` が `true` で、検証用は `false` だった。決まりは検証用を先に変える形だが、このリポが先に変わっていた
2. 利用者が検証用の ruleset を同じ値にし、diff（`801-qx52-d2`、run 46450579379）は「ずれは 0 件」で成功した。この環境からは ruleset を書き換えられない（プロキシが拒み、公式の MCP に更新の道具が無い）
3. 題に `[cuj 801-qx52]` を含む [pecot-sandbox#885](https://github.com/pecotcraft/pecot-sandbox/issues/885) を `issue_check` に通して作り、`pecot-status` を `Ready` にした
4. `branch_check` に通し、`link-branch`（`801-qx52-lb1`、run 46450675095）で `claude/project-thread-3ogyy5/885` を作った。`session_start` の後、カードを `Active` にした
5. `cuj-801/qx52.txt` を足して push し、`pr_check` に通して [pecot-sandbox#886](https://github.com/pecotcraft/pecot-sandbox/pull/886) を作った。カードを `In Review` にし、auto merge を入れた
6. PR は 15:30:04 UTC にマージされ、#885 は 15:30:07 UTC に `completed` で閉じた。head は remote に残らなかった
7. sweep は `dry-run: true`（`801-qx52-sw1`、run 46451060731）で #885 のカード 1 件だけを挙げ、`false`（`801-qx52-sw2`、run 46451171864）で片付けた

結果は、下の CUJ 5 の表と同じ。プロジェクト指示に値が無くても、スレッドの流れは変わらなかった。スレッドは値をプロジェクト指示から読まず、リポの `.pecot/config/projects/*.json` から読むためだ。

以下は、値の表がプロジェクト指示に残っていたときの 1 回目の記録。

T178（sandbox を扱う別の claude.ai のプロジェクトを作る）は外した。2026-11-30 の利用者の決めで、確かめたいのは sandbox を操作できることで、別のプロジェクトは要らない。
T179 は、coordinator が起こしたこのリポのクラウドのスレッド（#801 のスレッド）から、pecot-sandbox の Issue を着手からマージ・片付けまで流して確かめた（2026-11-30 14:39 UTC〜）。

1. `actions_run_trigger` で `sandbox-ops.yml` を `operation: diff`（`801-ij78-d1`）で起動した。run 46441384853 は success で、ログは「ずれは 0 件」だった
2. 検証用のボードに、題に `[cuj 801-ij78]` を含む Issue [pecot-sandbox#883](https://github.com/pecotcraft/pecot-sandbox/issues/883) を `issue_check` に通して作り、`pecot-status` を `Ready` にした
3. `branch_check` に通し、github-ops の `link-branch`（`801-ij78-lb1`、run 46441474198）で `claude/project-thread-3ogyy5/883` を作った。結果は `{"ok":true,"result":{"issue":883,"branch":"claude/project-thread-3ogyy5/883","base":"main","sha":"e8c665b…"}}`
4. `session_start` で手元に作業を記録し、カードを `Active` に動かした
5. `cuj-801/ij78.txt` を足して push し、`pr_check` に通してから `create_pull_request` で [pecot-sandbox#884](https://github.com/pecotcraft/pecot-sandbox/pull/884) を作った。カードを `In Review` に動かし、auto merge（squash）を入れた
6. CI が全部成功し、PR は 14:42:07 UTC にマージされた。#883 は 2 秒後に `completed` で閉じ、head の `claude/project-thread-3ogyy5/883` は remote に残らなかった
7. ボードのカードは、マージの直後に Status が `Done` になり、`pecot-status` は `In Review` のままだった。このリポのボードでは、`pecot-status` は後の board-sync の実行で `Archived` に移っている
8. 手元は main に戻し、作業ブランチを消した
9. `operation: sweep` を `dry-run: true`（`801-ij78-sw1`、run 46441954859）で起動し、対象が #883 のカード 1 件だけだと読んだ。続けて `false`（`801-ij78-sw2`、run 46442148739）で片付けた。どちらも success

結果は、計画の CUJ 5 の合格基準と比べて次のとおり。

| 合格基準 | 結果 |
|---|---|
| Issue を 1 つのスレッドだけに割り振る | 合格。#883 を進めたのは #801 のスレッドだけ |
| 小さな判断を利用者に聞かない | 合格。ブランチ・PR・auto merge・sweep のどれも、利用者に聞かずに進めた |
| 計画の承認とマージを利用者に上げる | 対象外。検証用の中の承認とマージは利用者に上げない決まり（2026-11-30）に従い、スレッドが自分で進めた |
| 本文・欄・Development 欄・blocked-by が手元と同じ形（SC-006） | 合格。本文は `issue_check`・`pr_check` に通して書き、Development 欄は `link-branch` と `Closes` で結ばれた。blocked-by は #983 の CUJ 1 で確かめた |

`cuj-801/ij78.txt` は、検証用の main に残る。sweep は main に触らない。

## 見つけた欠陥

- c-coordinate の「3. 作業場所」は、RC の作業場所が埋まってからクラウドのスレッドを起こす順で書いている。利用者の使い方はクラウドが先で、このリポは値「端末の事情」で順を変えている。値の表の扱いと一緒に、別のスレッド（プロジェクト指示に値を書かせない形に直す）が見直すので、#801 では起票しない
- 割り振り済みの見分けで、coordinator がブランチと PR の確かめを省いた（T175）。その後の割り振りでは、同じ Issue を 2 本のスレッドに当てたことは無かったので、起票しない
