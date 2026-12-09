# CUJ の流し方

w-active の Step 12 と w-quick の Step 8 の実装、w-pr の Step 3・5 で読む。

計画の Scenarios の CUJ は、起点の操作から実行するテストとして記述し、利用者のリポのテストの道具（テストランナー）で実行する。
テストはテストファーストの順で実行する。テストを commit して失敗を確かめ、実装の後に同じテストを実行してパスを確かめる。
失敗とパスの出力は、PR の Verified のシナリオの節に載せる。w-pr でレビューの指摘を直した後も、直したファイルを読む CUJ のテストを main が再実行する。

## CUJ の定義

CUJ = 利用者（人またはエージェント）が製品の起点から始め、利用者が観測する結果で終わる操作フロー。
起点はスキル起動・MCP ツール呼出・実ツール発火による hook・利用者が打つ CLI コマンドのいずれか。
同じコマンドでも、利用者が成果を得るために打つなら CUJ で、実装者が変更の健全性を確かめるために打つなら CUJ ではない。
起点のコマンドに付ける `--dry-run` は副作用を防ぐ手段なので、利用者が打つ形なら起点に含む。
CUJ ごとに「誰が・起点・観測結果」の 3 要素を必須とし、いずれかを書けない項目を CUJ と呼ばない。
テストランナー実行（run-tests.sh / pytest / vitest）・ベースライン計測・健全性確認のための dry-run は CUJ にしない。
CUJ のテストでは、テストランナーが起点を起動する。テストランナーの実行は起点ではない。
スクリプトや hook の直接実行（`echo '{}' | bash hook.sh`）も同じく CUJ にしない。
CUJ ごとに「流す先」を書く。外へ書き込む CUJ は、プロジェクトの指示にある検証用の場所を書き、指示に無ければ作業中のリポを書く。外へ書き込まない CUJ は「手元」と書く。
外へ書き込むとは、Issue・PR・ブランチ・ボード・リリースなど、リポの外から見えるものを作成・変更することを指す。

観測結果は、Scenario の Then に、利用者が観測する出力・状態で書く。
Then の語・書式は plan テンプレート（`cli/templates/comment/plan.md`）など配布物に実在するものを使う。定義の無い語では、テストの成否を判定できないため。

## 実行方法

CUJ のテストは、Given に誰が・流す先を、When に起点を、Then に観測結果を記述する。テストランナーは起点を起動して Then を確かめる。失敗とパスの出力を、PR の Verified のシナリオの節に書く。残し方は [evidence の残し方](#evidence-の残し方) に従う。

次の項目は、CUJ のテストが子の CLI を起動するときの形にする。テストは、これらのコマンドで子の CLI を起動し、その出力を Then で確かめる。

- 変えたものが Claude Code・GitHub Copilot CLI のプラグイン（スキル・hook・MCP サーバ・エージェント）なら、作業ツリーのプラグインで起動する。`--plugin-dir` に作業ツリーのプラグインの絶対パスを渡して、新しいセッションを起動する。省くと、インストール版が動く
  - スキル・hook・エージェントは `--plugin-dir` で作業ツリーのものが動く
  - MCP サーバはプラグインの MCP の設定から起動する。設定のファイルは、Claude Code は `.mcp.json`、GitHub Copilot CLI は `mcp.json`
  - 設定が公開したパッケージ（`npx` で起動する npm の版など）でサーバを起動するなら、`--plugin-dir` だけでは公開版が動く。次の項目の形で起動する
- MCP サーバを変えた CUJ: MCP の設定だけを作業ツリーのサーバに差し替えたプラグインのディレクトリを作り、`--plugin-dir` に渡す。Claude Code と GitHub Copilot CLI で同じディレクトリを使う
  - ディレクトリは `.pecot/work/<Issue番号>/plugin-<プラグイン>/` に作り、作業ツリーのプラグインを写す。写しのシンボリックリンクはすべて削除する。プラグインの外を指すリンクを、CLI は読まずに拒否するため
    - `vendor/` や `node_modules/` のリンクも削除する。サーバは作業ツリーのものを起動する
  - `.mcp.json` と `mcp.json` の両方で、変えたサーバの項目だけを、作業ツリーで build したサーバを `node` で起動する形に替える。パスは絶対パスで書く。ほかのサーバの項目は残す
  - サーバの名前・resource・hook はインストール版と同じ形で動く。ツール名も同じで、Claude Code は `mcp__plugin_<プラグイン>_<サーバ名>__<ツール>`、Copilot CLI は `<サーバ名>-<ツール>`
  - スキル・hook・エージェントは、写したものが動く。作業ツリーのプラグインを直したときは、ディレクトリを作り直す

  ```bash
  P=<作業ツリーの絶対パス>/<プラグイン>
  D=<作業ツリーの絶対パス>/.pecot/work/<Issue番号>/plugin-<プラグイン>
  rm -rf "$D" && mkdir -p "$D" && cp -R "$P/." "$D/" && find "$D" -type l -delete
  for f in .mcp.json mcp.json; do
    jq --arg m "$P/<build したサーバ>" '.mcpServers["<サーバ名>"] = {"type": "stdio", "command": "node", "args": [$m]}' "$P/$f" > "$D/$f"
  done
  # Claude Code
  claude --plugin-dir "$D" -p "<自然文の依頼>" --output-format stream-json --verbose
  # GitHub Copilot CLI
  COPILOT_PLUGIN_DIR_ONLY=true copilot --plugin-dir "$D" --trust-folder -p "<自然文の依頼>" --output-format json
  ```

- hook: 新しいセッションでスキルを起動し、hook の発火と出力を記録で確かめる。依頼は自然文で書く。スラッシュコマンドは Skill ツールを経ず、`PostToolUse:Skill` が発火しないため

  ```bash
  # Claude Code
  claude --plugin-dir <作業ツリーの絶対パス>/<プラグイン> -p "<自然文の依頼>" \
    --output-format stream-json --verbose --include-hook-events
  # GitHub Copilot CLI
  COPILOT_PLUGIN_DIR_ONLY=true copilot --plugin-dir <作業ツリーの絶対パス>/<プラグイン> \
    --trust-folder -p "<自然文の依頼>" --output-format json
  ```

- 子の CLI の `-p` は承認の要る呼び出しを止まらずに拒否する。使うツールを、Claude Code は `--allowedTools=<ツール>`、GitHub Copilot CLI は `--allow-tool='<ツール>'` で許可する
  - Copilot CLI で MCP のツールを許可するときは、ツール名でなく `--allow-tool='<サーバ名>(<ツール>)'` と書く。サーバのツールをすべて許可するときは `--allow-tool='<サーバ名>'`

- EnterPlanMode / ExitPlanMode / AskUserQuestion を含む CUJ: `-p` では動かない。tmux の新しい session で対話のセッションを起動し、`send-keys` で依頼を送り、`capture-pane` で画面を読む
  - tmux が無ければ、tmux を導入してから流す。導入できなければ、その CUJ のテストを書けない理由を計画の Scenarios に書く
- 流す先が検証用の CUJ: 検証用の clone を作業ディレクトリにして流す。プラグインの CUJ はその clone で子の CLI を起動する
  - clone の作り方・検証用のリポに書き込む前の確認・作るものの名前の形・片付けは、プロジェクトの指示に従う。指示に片付けが無ければ、作ったものを Verified に並べる
  - 子の CLI の中の MCP ツールは clone の設定で動く。clone でプロジェクトが有効でなければ、先に `project_activate` を呼び出させる
  - 今のセッションの MCP ツールで検証用を扱うときは、検証用の clone を `directory` に渡す。MCP ツールは `directory` のリポ（省くとセッションのリポ）の設定でボードを決めるため、`repo` だけで検証用を指すと止まる
  - Verified に、できたものの URL を載せる
- 流す先が作業中のリポの CUJ: 作業中のリポに書き込む。作ったものを Verified に並べる

## evidence の残し方

CUJ の evidence は、PR を読む人が開ける場所に、中身で残す。手元のファイルは、PR を読む人が開けないため、パスでなく中身を載せる。

| evidence | 記録先 |
|---|---|
| 実行したコマンドと出力 | Verified。失敗とパスを決めた行は折りたたみの外に配置し、全文の要るログ（子の CLI の stream-json など）は `<details>` で折りたたむ |
| ログが本文の上限（65,536 文字）を超える場合 | PR のコメントの `<details>`。1 件に収まらなければ分割し、Verified から各コメントへリンクする。載せ方は w-pr スキルの references の「PR に添付するログとスクリーンショット」の「ログ」 |
| 画像・動画 | Summary か Verified に載せる。載せ方は w-pr スキルの references の「PR に添付するログとスクリーンショット」の「スクリーンショット」 |
| テキストでないファイル（HTML のレポート・xlsx など） | 開いた画面のスクリーンショットにして、画像と同じく載せる |

`.pecot/work/<Issue番号>/` は、CUJ を流す間のスクラッチ（検証用の clone・書き出したファイル）の置き場所にする。中身を PR に載せた後は消えてもよい。
