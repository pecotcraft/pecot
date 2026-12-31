---
name: sandbox-check
description: |
  pecot-workflow の変更を、テスト環境のリポ pecotcraft/pecot-sandbox とボード pecot sandbox で確認します。
  Use when a change must be checked on GitHub before merging — creating Issues, pull requests or branches in the test repository, running the distributed workflows there, and comparing or cleaning up the test repository's settings; also when making even one pull request in the test repository.
  Do NOT use for checks that only run a child CLI without writing to GitHub (use agent-cli-check) or for reproducing a failed CI job (use ci-repro).
when_to_use: "テスト環境で確かめたい、テスト環境に Issue・PR・ブランチを作りたい、配布するワークフローをマージの前に動かしたい、テスト環境の設定のずれを比べたい、テスト環境を片付けたい"
---

# テスト環境のリポでの確認

**設定の比較→clone の作成とボードの選択→書き込み先のボードの確認→名前の決定→チェックと書き込み→片付け。**

GitHub へ書き込む変更をマージの前に確かめる場面で使い、Step 6 でテスト環境と clone を片付けたら終わる。確かめで使う Issue・PR・ブランチは、テスト環境のリポとボードだけに作成する。

## 手順

テスト環境に Issue・PR を作成するときは、PR を 1 本作成するだけの場合も、Step 1 から進める。`<作業ツリー>` は、修正している worktree の絶対パスを指す。
リポ・ボード・clone の名前と場所は、[テスト環境の一覧と書き込む処理](references/environments.md) の「テスト環境の一覧」にある。

### Step 1: 設定の比較

テスト環境の設定がこのリポとずれていないことを、sandbox-ops の `diff` で確かめる。起動の手順と結果の読み方は、[sandbox-ops での比較と片付け](references/sandbox-ops.md) の「起動と結果の読み方」にある。
ずれがあれば、同じページの「ずれの修正」の表でテスト環境を修正してから進める。

### Step 2: clone の作成とボードの選択

テスト環境の clone を作成し、テスト環境のボードを選ぶ。ボードの設定ファイルはテスト環境のリポに含まれている。

```bash
git clone https://github.com/pecotcraft/pecot-sandbox ~/.cache/pecot/sandbox-check/<Issue番号>-<乱数>/pecot-sandbox
cd ~/.cache/pecot/sandbox-check/<Issue番号>-<乱数>/pecot-sandbox
<呼ぶ> project_activate '{"project":"github.com_pecotcraft_3.json","reads":{...}}'
```

- `<呼ぶ>` の形は、[作業ツリーのツールの呼び出し](references/tool-call.md) にある
- `<乱数>` には、Step 4 で作成するものの名前に使う値を、ここで先に決めて使う
- `reads` には、3 番のボードを公式の MCP で読んだ結果を渡す
- clone は、確かめるセッションごとに 1 つ作成する。Step 5 で clone の中のブランチを切り替えるので、共有すると作業が衝突する

### Step 3: 書き込み先のボードの確認

書き込む前に、毎回 `project_list` を呼び、`active` の行の `project_number` が `3` であることを確かめる。ボードの題は出ないので、番号で確かめる。

### Step 4: 名前の決定

作成するものの名前を決める。`<乱数>` は `[0-9a-z]{4}` の 4 文字、`<Issue番号>` はこのリポで確かめている Issue の番号にする。

| 作成するもの | 名前の形 |
|:---|:---|
| ブランチ | `cuj/<Issue番号>-<乱数>`（後ろに `/<テスト環境の Issue 番号>` を付けた形も含む） |
| Issue・PR の題 | `[cuj <Issue番号>-<乱数>]` を含める。pecot が題の先頭に `[Task]` などを付けるので、先頭には置かない |

### Step 5: チェックと書き込み

clone の中で、作業ツリーのチェックのツールに通してから、公式の MCP と github-ops で書く。`gh pr create`・`gh issue create` は、`-R pecotcraft/pecot-sandbox` を付けても pecot-workflow のフックが止める。

| 順 | 通すチェック | 通った後に書く手 |
|:---|:---|:---|
| 1 | `<呼ぶ> issue_check '{"method":"create","issues":[<Issue の値>]}'` | 公式の MCP の `issue_write` |
| 2 | `<呼ぶ> branch_check '{"owner":"pecotcraft","repo":"pecot-sandbox","issue":<番号>,"branch":"<ブランチ>","reads":{...}}'` | github-ops の `link-branch` |
| 3 | `<呼ぶ> session_start '{"issue_ref":"<Issue>","base":"<base>","sha":"<sha>","title":"<題>"}'`（`link-branch` の結果を渡す。checkout はしない） | `git fetch origin && git checkout <作ったブランチ>` の後、変更を commit して push する |
| 4 | `<呼ぶ> pr_check '{"method":"create","owner":"pecotcraft","repo":"pecot-sandbox","title":"<題>","head":"<ブランチ>","base":"<base>","body":"<本文>","reads":{...}}'` | 公式の MCP の `create_pull_request` |

書く手順と `reads` に渡すものは、書くスキルの references の `github-operations.md` にある。
確かめる変更の種類に合わせて、次のページを読む。

| 確かめる変更 | 読むページ |
|:---|:---|
| スキル・フック（子の Claude Code に実行させる） | [修正した pecot-workflow の起動](references/plugin-run.md) |
| 利用者に配布するワークフローと pecot の action | [配布するワークフローの確認](references/workflow-check.md) |
| `pecot-review.yml`・w-pr-review | [自動レビューの確認](references/review-check.md) |
| `pecot-handoff.yml`・w-handoff | [引き継ぎの確認](references/handoff-check.md) |

### Step 6: 片付け

確かめが終わったら、sandbox-ops の `sweep` で片付ける。起動の手順は [sandbox-ops での比較と片付け](references/sandbox-ops.md) の「起動と結果の読み方」にある。先に `dry-run` を `true` にして対象を読み、続けて `false` で片付ける。

- 対象は、名前の形に合う開いた PR・ブランチ・Issue・カード・リリースと、題に名前の形のある Issue の番号で終わるブランチと、題に名前の形のある開いた組織のボード
- sweep は、名前の形に合わないものと、テスト環境の `main`・設定ファイルを残す。`issue` を空にすると、名前の形に合うものをすべて片付ける
- sweep で片付かないものの片付け方は、[テスト環境の一覧と書き込む処理](references/environments.md) の「GitHub に書き込む処理の一覧」にある

最後に、clone の外へ出てから、`<Issue番号>-<乱数>` のディレクトリごと clone を削除する。

```bash
cd <作業ツリー>
rm -rf ~/.cache/pecot/sandbox-check/<Issue番号>-<乱数>
```
