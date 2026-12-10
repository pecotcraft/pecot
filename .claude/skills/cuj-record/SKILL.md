---
name: cuj-record
description: 各プラグインの tests/features/*.feature の @eval の無い @system の Scenario を本番と同じ経路で流し、実行の記録（features/runs/*.json）を取る手順。記録の無い Scenario や変更の後の Scenario を流し直すときに使う。
---

# システムテストのシナリオの記録

**記録の準備→流し方の決定→cucumber-js の起動→頼みへの答え→記録の確認と commit。**

@eval の無い @system の Scenario の記録を取るように頼まれたとき、このスキルを使う。選んだ Scenario の記録を commit し、push したら終わる。

Scenario の step は、GitHub の読み書きと、スレッドの記録の取得を、このスキルを使うスレッド（記録を取るスレッド）に頼む。頼みと答えは、実行のディレクトリ（`~/.cache/pecot/scenario-runs/<実行>/bridge/`）のファイルで受け渡す。

## 手順

### Step 1: 記録の準備

記録の中のプラグインのファイルは、試験のスレッドが読み込む版と同じにする。試験のスレッドは、立った時の `main` の先頭を clone してプラグインを読み込む。記録を取るブランチに `origin/main` を取り込み、プラグインの本体が `origin/main` と同じことを確かめる。

```bash
git fetch origin main
git merge --no-edit origin/main
git diff --quiet origin/main HEAD -- ':(glob)plugins/*/.claude-plugin/**' ':(glob)plugins/*/.mcp.json' ':(glob)plugins/*/skills/**' ':(glob)plugins/*/agents/**' ':(glob)plugins/*/hooks/**' ':(glob)plugins/*/cli/src/**' ':(glob)plugins/*/cli/templates/**'
node libs/scenario-runs/bin/scenario-runs.mjs select
```

`git diff` の対象は、試験のスレッドが読み込むプラグインの本体。違いを返したら、その変更を `main` にマージしてから記録を取る。`select` が返す `kind` が `assert` の Scenario が、記録を取る対象になる。頼まれた Scenario があれば、それを対象にする。

### Step 2: 流し方の決定

`.feature` の When の step で、Scenario ごとの流し方を決める。

| When の step | 流し方 |
|:---|:---|
| `利用者が次の依頼を送る`（`利用者が同じスレッドで続けて次の依頼を送る` が続くものを含む） | 試験のスレッド。このスレッドで Step 3 に進む |
| `利用者が次のコマンドを実行する` | 利用者の端末。端末の `gh`・AWS のログインを使うので、端末で流す |
| `pecot-tools-aws-read.feature` の Scenario | Actions の `scenario-aws-read.yml`。AWS のロールを OIDC で引き受けて流す。手順は [Actions で記録を取る](references/actions-run.md) |
| ほかの、文に `build した` を含む step | 利用者の端末。プラグインの build したサーバを直に呼ぶので、端末で流す |

利用者の端末で流す Scenario は、hearthbot の `start_remote_control` で端末のセッションに任せる。フォルダには端末の作業ツリーを渡す。指示には「cuj-record スキルに従って、次の Scenario の記録を取る」と、`<feature>:<line>` を書く。端末のセッションは、Step 1 から同じ手順で進める。

### Step 3: cucumber-js の起動

リポのルートで、Scenario を 1 本ずつ background で起動する。雛形の Scenario は、検証用のリポの `main` を共有するので、同時に 2 本を動かさない。

```bash
NODE_USE_ENV_PROXY=1 node libs/scenario-runs/bin/test-features.mjs --project <nx project> <feature>:<line>
```

試験のスレッドは同時に 10 本まで立てられる。試験のスレッドの Scenario は、10 本までなら同時に起動してよい。

### Step 4: 頼みへの答え

`node libs/scenario-runs/bin/scenario-runs.mjs bridge pending` で、答えの無い頼みを読む。頼みの `kind` ごとに、[頼みへの答え方](references/bridge-requests.md) のとおりに答える。
頼みが無ければ、Monitor で頼みのファイルが出るのを待つか、cucumber-js の終わりの通知を待つ。待つ間にターンを終えるときは、hearthbot の `send_later` で次に確かめる時刻を決める。

cucumber-js が終わったら、結果の `passed`・`failed` を控える。

### Step 5: 記録の確認と commit

記録を取った後に `main` のプラグインの本体が進んでいないことを確かめる。進んでいれば、試験のスレッドが読み込んだ版と記録がずれるので、Step 1 からやり直す。

```bash
git fetch origin main
git diff --quiet origin/main HEAD -- ':(glob)plugins/*/.claude-plugin/**' ':(glob)plugins/*/.mcp.json' ':(glob)plugins/*/skills/**' ':(glob)plugins/*/agents/**' ':(glob)plugins/*/hooks/**' ':(glob)plugins/*/cli/src/**' ':(glob)plugins/*/cli/templates/**'
node libs/scenario-runs/bin/scenario-runs.mjs list
```

`list` で、記録を取った Scenario の `result` と `commit` を確かめ、`features/runs/*.json` を commit して push する。`failed` の Scenario は、記録の commit に加えて、失敗した step と理由を利用者に伝える。
