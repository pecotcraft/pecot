---
name: agent-cli-check
description: |
  Claude Code のスキルの発火・フック・プラグインの読み込み・画面の表示を、子の CLI を起動して確認します。
  Use when you need to check how Claude Code behaves — whether a skill fires, a hook runs, a plugin loads, or what the screen shows — and when you are about to ask the user to "try it"; runs a child CLI and reads its output instead.
  Do NOT use for reproducing a failed CI job (use ci-repro) or for checks that write to the test repository (use sandbox-check).
when_to_use: "スキルが発火するか確かめたい、フックが動くか確かめたい、プラグインが読み込まれるか確かめたい、利用者に「試してください」と頼もうとした"
---

# Claude Code の挙動の確認

**最新のやり方の調査→手段の選択→子の CLI の起動と出力の確認→結果の報告。**

Claude Code の挙動を確かめたいときに使い、Step 4 で結果を伝えたら終わる。利用者に「試してください」と頼む前にも使う。

## 手順

利用者に頼むのは、人の資格情報が要る操作と、エージェントから見えない画面（デスクトップアプリ・IDE）の確認だけにする。

### Step 1: 最新のやり方の調査

フラグ・出力の形式・eval の仕組みは版ごとに変わるので、公式の文書を毎回開いて読む。`--help` には、既定の権限と出力のイベントの全体が載っていない。

- 手元の版は、`claude --version` と `claude --help` で読む
- Claude Code の公式の文書は、`https://code.claude.com/docs/llms.txt` の索引から、該当するページを開く
  - よく使うページは `headless.md`・`plugin-evals.md`・`hooks.md`・`settings.md`

### Step 2: 手段の選択

確かめたいことに合わせて、次の表から手段を選ぶ。

| 確かめたいこと | 手段 |
|:---|:---|
| 1 回の挙動（フック・プラグインの読み込み・画面の表示） | `claude -p` と `--output-format stream-json --verbose` |
| スキルの発火・ツールの呼び出しの順（発火率・リグレッション・プラグインの有無の差） | `features/` の `@eval` の Scenario（`claude plugin eval`） |
| TUI にだけ出るもの（ダイアログ・ステータス行） | tmux で `claude` を起動し、`send-keys` と `capture-pane` を使う |
| フック・MCP の詳しいログ | `--debug-file` |

スキルの発火とツールの呼び出しの順は、1 回の実行では決まらないので、`@eval` の Scenario で測る。`claude -p` の 1 回の実行で確かめるのは、フック・プラグインの読み込み・画面の表示に限る。
`@eval` の Scenario の書き方は、`.claude/rules/test-features.md` の「eval」にある。

### Step 3: 子の CLI の起動と出力の確認

子の CLI を起動し、出力を読む。権限の渡し方と、`--bare`・`claude plugin eval` を使うときの注意は、[子の CLI の権限と環境](references/cli-permissions.md) にある。

- 子の作業ディレクトリは、確かめたい変更がある worktree のルートにする
  - スキルの変更をテスト環境のリポで確かめる場合は、`sandbox-check` スキルの手順でテスト環境の clone を作成し、その clone にする
  - Claude Code は `.claude/settings.json` を作業ディレクトリからだけ読む。親をたどって読むのはスキルと CLAUDE.md だけ
  - 子の出力の保存先だけを `.pecot/work/<Issue番号>/` にし、子は worktree のルートで起動する
- 作業中のプラグインは、`--plugin-dir <worktree の絶対パス>/plugins/<name>` で読み込む。相対パスは子の作業ディレクトリから解かれる
- コマンドの不在・古い版・ログインの切れで環境構築やツールが要るときは、その旨と必要な操作を利用者に伝えてから進める

出力の stream-json では、次の箇所を読む。

| 見るもの | 出力の箇所 |
|:---|:---|
| プラグインの読み込み | `system/init` の `plugins`・`plugin_errors`。同名のインストール済みプラグインと入れ替わるので、`plugins[].path` が `--plugin-dir` の先かを見る |
| ツール・スキルの呼び出し | `tool_use` |
| フック | `--include-hook-events` で出るフックのイベント |

- フックは自然文の依頼で確かめる。スラッシュコマンドでは `PostToolUse:Skill` が発火しない
- `-p` で動かないツール（AskUserQuestion など）を含む確認は、[試験のスレッド](references/test-thread.md) で行う

### Step 4: 結果の報告

結果を利用者に伝える。読んだ公式の文書の URL と、子の CLI の版を添える。
