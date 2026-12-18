---
name: agent-cli-check
description: Claude Code のスキルの発火・フック・プラグインの読み込み・画面の表示を、子の CLI を動かして自分で確かめる手順。これらの挙動を確かめたいとき、利用者に「試してください」と頼もうとしたときに使う。
---

# Claude Code の挙動を自分で確かめる

挙動の確認を利用者に頼みません。子の CLI を起動して、出力を読んで確かめます。
利用者に頼むのは、人の資格情報が要る操作と、エージェントから見えない画面（デスクトップアプリ・IDE）だけです。

1. 最新のやり方を調べる。フラグ・出力の形式・eval の仕組みは版ごとに変わるので、毎回確かめる
   - 公式の文書を開いて読む。`--help` だけで済ませない。`--help` には、既定の権限・出力のイベントの全体が載っていない
   - 手元の版: `claude --version`・`claude --help`
   - Claude Code の公式の文書: `https://code.claude.com/docs/llms.txt` の索引から、当たるページを開く
     - よく使うページは `headless.md`・`plugin-evals.md`・`hooks.md`・`settings.md`
2. 確かめたいことに合わせて手段を選ぶ

   | 確かめたいこと | 手段 |
   |:---|:---|
   | 1 回の挙動（フック・プラグインの読み込み・画面の表示） | `claude -p` と `--output-format stream-json --verbose` |
   | スキルの発火・ツールの呼び出しの順（発火率・リグレッション・プラグインの有無の差） | `features/` の `@eval` の Scenario（`claude plugin eval`） |
   | TUI にだけ出るもの（ダイアログ・ステータス行） | tmux で `claude` を起動し、`send-keys` と `capture-pane` を使う |
   | フック・MCP の詳しいログ | `--debug-file` |

   - スキルの発火とツールの呼び出しの順は、1 回の実行では決まらないので、`@eval` の Scenario で測る。`claude -p` の 1 回の実行で確かめるのは、フック・プラグインの読み込み・画面の表示に限る
   - `@eval` の Scenario の書き方は、`.claude/rules/test-conventions.md` の「シナリオの書式（Gherkin）」にある
3. 動かして読む
   - 子の作業ディレクトリは、確かめたい変更がある worktree のルートにする
     - スキルの変更をテスト環境のリポで確かめる場合は、`sandbox-check` スキルの手順でテスト環境の clone を作成し、その clone にする
     - Claude Code は `.claude/settings.json` を作業ディレクトリからだけ読む。親をたどって読むのはスキルと CLAUDE.md だけ
     - 子を `.pecot/work/` の下で起動しない。子の出力の保存先だけを `.pecot/work/<Issue番号>/` にする
   - 作業中のプラグインは、`--plugin-dir <worktree の絶対パス>/plugins/<name>` で読み込む。相対パスは子の作業ディレクトリから解かれる
   - 出力の stream-json で見るもの

     | 見るもの | 出力の箇所 |
     |:---|:---|
     | プラグインの読み込み | `system/init` の `plugins`・`plugin_errors`。同名のインストール済みプラグインと入れ替わるので、`plugins[].path` が `--plugin-dir` の先かを見る |
     | ツール・スキルの呼び出し | `tool_use` |
     | フック | `--include-hook-events` で出るフックのイベント |

4. 結果を伝える。読んだ公式の文書の URL と、子の CLI の版を添える
5. 環境構築やツールが要るとき（コマンドの不在・古い版・ログインの切れ）は、その旨と必要な操作を利用者に伝えてから進める

落としやすい点

- Claude Code の `--bare` は、フックを動かさず、OAuth のログインも読まない。フック・スキルの確認には使わない
- `-p` は、承認が要る呼び出しを止まらずに拒否する。Claude Code では、拒否が stream-json の `permission_denied` に出る
  - 要るものを許すには、`--allowedTools` か `--permission-mode` を使う
  - Claude Code の `--permission-mode auto` では、`--allowedTools` に書いた素の `Bash` が捨てられる
- `claude plugin eval` で Bash を許すと、OS のサンドボックス（bubblewrap・socat）が要る
