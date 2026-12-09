---
name: cuj-record
description: CUJ のテスト（各プラグインの tests の cuj/*.feature）を本番と同じ経路で流し、実行の記録（cuj/runs/*.json）を取る手順。CUJ のテストの記録を取るとき、記録の無い CUJ のテストや変更の後の CUJ のテストを流し直すときに使う。
---

# CUJ のテストの記録

**記録の準備→流し方の決定→cucumber-js の起動→頼みへの答え→記録の確認と commit。**

CUJ のテストの記録を取るように頼まれたとき、このスキルを使う。選んだ CUJ のテストの記録を commit し、push したら終わる。

CUJ のテストの step は、GitHub の読み書きと、スレッドの記録の取得を、このスキルを使うスレッド（記録を取るスレッド）に頼む。頼みと答えは、実行のディレクトリ（`~/.cache/pecot/scenario-runs/<実行>/bridge/`）のファイルで受け渡す。

## 手順

### Step 1: 記録の準備

記録の中のプラグインのファイルは、試験のスレッドが読み込む版と同じにする。試験のスレッドは、立った時の `main` の先頭を clone してプラグインを読み込む。記録を取るブランチに `origin/main` を取り込み、プラグインの本体が `origin/main` と同じことを確かめる。

```bash
git fetch origin main
git merge --no-edit origin/main
git diff --quiet origin/main HEAD -- ':(glob)plugins/*/.claude-plugin/**' ':(glob)plugins/*/.mcp.json' ':(glob)plugins/*/skills/**' ':(glob)plugins/*/agents/**' ':(glob)plugins/*/hooks/**' ':(glob)plugins/*/cli/src/**' ':(glob)plugins/*/cli/templates/**'
pnpm exec scenario-runs select --kind cuj
```

`git diff` の対象は、試験のスレッドが読み込むプラグインの本体。違いを返したら、その変更を `main` にマージしてから記録を取る。`select` が返す CUJ のテストが、記録を取る対象になる。頼まれた CUJ のテストがあれば、それを対象にする。

### Step 2: 流し方の決定

`.feature` の When の step で、CUJ のテストごとの流し方を決める。

| When の step | 流し方 |
|:---|:---|
| `利用者が次の依頼を送る`・`利用者が次の依頼と答えを順に送る` | 試験のスレッド。このスレッドで Step 3 に進む |
| `利用者が本番の作業で次の発言を順に送った` | 本番の作業の観測。このスレッドで Step 3 に進む |
| `利用者が次のコマンドを実行する`、Given に `利用者が Copilot CLI で` がある | 利用者の端末。端末の Copilot・`gh`・AWS のログインを使うので、端末で流す |

利用者の端末で流す CUJ のテストは、hearthbot の `start_remote_control` で端末のセッションに任せる。フォルダには端末の作業ツリーを渡す。指示には「cuj-record スキルに従って、次の CUJ のテストの記録を取る」と、`.feature` のパスを書く。端末のセッションは、Step 1 から同じ手順で進める。

### Step 3: cucumber-js の起動

リポのルートで、CUJ のテストを 1 本ずつ background で起動する。雛形の CUJ のテストは、検証用のリポの `main` を共有するので、同時に 2 本を動かさない。

```bash
NODE_USE_ENV_PROXY=1 pnpm exec cucumber-js --config <プラグインの tests>/cuj/cucumber.mjs <.feature のパス>
```

試験のスレッドは同時に 10 本まで立てられる。試験のスレッドの CUJ のテストは、10 本までなら同時に起動してよい。

### Step 4: 頼みへの答え

`pnpm exec scenario-runs bridge pending` で、答えの無い頼みを読む。頼みの `kind` ごとに、[頼みへの答え方](references/bridge-requests.md) のとおりに答える。
頼みが無ければ、Monitor で頼みのファイルが出るのを待つか、cucumber-js の終わりの通知を待つ。待つ間にターンを終えるときは、hearthbot の `send_later` で次に確かめる時刻を決める。

cucumber-js が終わったら、結果の `passed`・`failed`・`skipped` を控える。`skipped` は本番の作業に合う場面がまだ無い CUJ のテストで、記録は作らない。

### Step 5: 記録の確認と commit

記録を取った後に `main` のプラグインの本体が進んでいないことを確かめる。進んでいれば、試験のスレッドが読み込んだ版と記録がずれるので、Step 1 からやり直す。

```bash
git fetch origin main
git diff --quiet origin/main HEAD -- ':(glob)plugins/*/.claude-plugin/**' ':(glob)plugins/*/.mcp.json' ':(glob)plugins/*/skills/**' ':(glob)plugins/*/agents/**' ':(glob)plugins/*/hooks/**' ':(glob)plugins/*/cli/src/**' ':(glob)plugins/*/cli/templates/**'
pnpm exec scenario-runs list --kind cuj
```

`list` で、記録を取った CUJ のテストの `result` と `commit` を確かめ、`cuj/runs/*.json` を commit して push する。`failed` の CUJ のテストは、記録の commit に加えて、失敗した step と理由を利用者に伝える。
