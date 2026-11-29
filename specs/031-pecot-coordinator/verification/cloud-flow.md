# 検証: クラウドのスレッドで流れを確かめ、プロジェクト指示を書き直す（Phase 14）

Issue #801（T172〜T179）の記録。書き込みは、このリポの Issue の作業そのものと、検証用のリポ `pecotcraft/pecot-sandbox`・ボード `pecot sandbox`（Projects の 3 番）と、利用者の claude.ai の account に行った。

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

## プロジェクト指示の書き直し（T174）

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
