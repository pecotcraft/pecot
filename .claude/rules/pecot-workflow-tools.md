---
paths:
  - "plugins/pecot-workflow/cli/**"
  - "plugins/pecot-workflow/skills/**"
  - "libs/workflow-core/src/**"
---

# pecot-workflow のツールと雛形の決まり

## 成果物テンプレートは cli/templates/ に置く

スキルが作る Issue・PR・コメントの本文の雛形は、`plugins/pecot-workflow/cli/templates/<種別>/<名前>.<ext>` に置きます。スキル（`plugins/pecot-workflow/skills/*/`）には置きません。
MCP サーバは、雛形を `pecot-template://<種別>/<名前>` の resource として出します。スキルは resource を読んで作業ファイルに写し、書き込んでから、そのパスを投稿のツールに渡します。

雛形の定義元を 1 か所にするための決まりです。利用者に聞く対話を伴う雛形でも、雛形は `cli/templates/` に置き、対話はスキルが受け持ちます。

| 置き場所 | 置くもの |
|:---|:---|
| `plugins/pecot-workflow/cli/templates/` | Issue・PR・コメントの本文の雛形。複数のスキルが使うテンプレート |
| `plugins/pecot-workflow/skills/*/` | 手順書（`plugins/pecot-workflow/skills/w-active/references/github-write.md` など）、説明用の例、再利用しない素材 |

スキルの下に雛形が紛れていないかは、次のコマンドで候補を一覧にして確かめます。

```bash
find plugins/pecot-workflow/skills -type f \( -name "*.json" -o -name "*.yaml" -o -name "*.yml" \)
```

## ツール名の決まり

MCP のツールの名前は、グループと動詞を `_` でつないだ `<グループ>_<動詞>` にします。名前の最後の `_` の前がグループ、後ろが動詞です。

- グループは次のグループの表、動詞は次の動詞の語彙の表から選ぶ。どちらも英小文字と `_` だけで構成し、ハイフンと数字は使わない
- グループには `issue_dependency` のように `_` を含むものがある。公式の MCP のツールの対象（`issue_dependency_write` の `issue_dependency`）と一致させるため
- 同じ対象を扱うツールは同じグループを使う

### グループ

| グループ | 扱うもの |
|:---|:---|
| `project` | プロジェクトへの接続と設定ファイル。ボードの上の Issue には触りません |
| `board` | ボードの上の Issue の置き場所。設定ファイルは書きません |
| `issue` | Issue そのもの |
| `issue_dependency` | Issue の前提（blocked by） |
| `issue_comment` | Issue のコメント |
| `session` | 1 つの Issue の作業の始まりから終わりまで（`start`・`show`・`finish`） |
| `pr` | PR そのもの |
| `pr_attachment` | PR に添付する画像と、画像にする Markdown |
| `release` | リリース |
| `branch` | Issue につないだブランチ |
| `workflow` | 導入先のリポに置く GitHub Actions のワークフロー |
| `app` | 利用者が作成する GitHub App |

### 動詞の語彙

| 種類 | 動詞 |
|:---|:---|
| 読む | `list`（複数を並べる）・`show`（1 件を出す）・`get`（設定の値を出す）・`check`（次の操作の前に確かめる）・`doctor`（導入に要る設定がそろっているかを確かめる）・`wait`（状態が変わるまで待ち、変わった後の状態を出す） |
| 書き出す | `install`（ワークフローをリポに書き出す） |
| 作成 | `create`（新しく作成する）・`render`（Markdown を GitHub の描画で HTML のページにする） |
| 設定 | `set`・`unset`（キーの値）・`link`（リポをプロジェクトにつなぐ）・`activate`（使うプロジェクトを切り替える） |
| 作業の流れ | `start`（作業を始める）・`finish`（作業を終えて片付ける）・`restack`（スタックしたブランチを、base の新しい位置へスタックし直す） |

読む動詞のツールは、何も書き換えません。書き込むツールは、ほかの種類の動詞に置きます。
語彙に無い語を使うときは、先に `libs/workflow-core/src/commands-shared/names.ts` の一覧へ意味と一緒に追加します。追加しないとテストが失敗します。
Issue の作成と作業の開始を 1 つのツールで行う動詞（以前の `quick`）は置きません。作成は公式の MCP の `issue_write`（`issue_check` に通してから）、開始は `session_start` が行います。

GitHub に読み書きするツールは置きません。読み書きは GitHub の公式の MCP のツールが担い、pecot は書く前に通すチェックのツールだけを置きます。
公式の MCP に書く手が無い操作は、導入先のリポの `pecot-github-ops.yml` の operation が書きます。読み取りは、公式の MCP で読みます。
チェックのツールは、1 つの操作でまとめて書くものごとに 1 つ置きます。名前は `<書くものの対象>_check` です。
たとえば、`issue_dependency_write` には `issue_dependency_check`、`create_pull_request` には `pr_check` を置きます。
同じ対象を書く手が複数あるときは、1 つのチェックに `method` で分けます（`pr_check` の `create`・`update`・`merge`）。
チェックの入力は、書く手に渡すのと同じ値と、公式の MCP で読んだ結果（`reads`）です。手元の git だけを読み、GitHub には読み書きしません。
手元を変えるツールと、手元だけを読むツールは残します。GitHub を読むだけのツールは、pecot の判定を持つもの（`board_show` など）だけを置き、読んだ結果を `reads` で受けます。

例外は次の 4 つです。どれも、ツールの中で gh を実行せず、GitHub の REST API を直接呼び出します。gh は、トークンの取得（`gh auth token`）だけに使用します。

| ツール | GitHub に読み書きする処理 | 公式の MCP と github-ops に分けない理由 |
|:---|:---|:---|
| `app_create` | GitHub App の作成の一時コードの交換と、鍵の登録 | 秘密鍵を会話に通さないために、交換から登録までをツールの中で完結させる |
| `pr_wait` | PR・timeline・チェックの読み取り | 25 分までの待ちを 1 回の呼び出しにする。エージェントが読み取りを繰り返さない |
| `pr_attachment_render` | `pecot-github-ops.yml` の `markdown-render` の起動と、実行の読み取り | 一時ブランチへの push・起動・結果の取得を、1 回の呼び出しにする |
| `pr_attachment_create` | `pecot-github-ops.yml` の `pr-attach` の起動と、実行の読み取り | 同上 |

### 入力名

同じものを指す入力は、ツールが違っても同じ名前にします。

| 指すもの | 入力名 | 例 |
|:---|:---|:---|
| Issue | `issue_ref` | `session_start`・`session_finish` |
| PR | `pr_ref` | `pr_restack` |
| リポ | `repo` | `project_link`・`workflow_install` |
| 操作するブランチ | `branch` | `session_start` |

- PR の両端を表す `base`・`head` は対象外
- チェックのツールは、書く公式のツールの引数の名前（`owner`・`repo`・`issue_number` など）で受け、この表に従わない。公式のツールに渡すのと同じ値を、そのまま通せるようにするためだ
- 名前を変えても、古い名前の別名は作らない。古い名前は、知らない名前として止まる。利用者向けの変更点は version plan に書く
- 書き込むツールは予行の入力を持たない。書き込む前の確かめは、ホストのツールの承認が担う。公式の MCP で書くものは、書く前に check のツールに通す（`issue_write` の前の `issue_check`）。カードの列と `Status` の変更は対象外で、公式の MCP の `projects_write` が返すエラーで誤りを確認する

### 次の操作の案内

出力で次の操作を案内するときは、ツールの名前と入力の文字列を直接書きません。
案内は、ツールと入力をデータで渡し、`libs/workflow-core/src/commands-shared/command-hint.ts` の関数で文にします。`project_link with repo: "o/r", develop_branch: "develop"` の形で出ます。

### 決まりを確かめる場所

- `libs/interface-spec` の検証が、定義書の全項目の名前を、最上位の `names` と比べる。定義書は `plugins/pecot-workflow/interface/generated.json`。pecot-visual と pecot-tools の定義書も対象
  - 語彙を変えたら、`plugins/pecot-workflow/cli/bin/export-interface.ts` で `generated.json` を書き出し直す。書き出し直さないと `diffGenerated` が失敗する
- `plugins/pecot-workflow/cli/src/commands/tests/registry.test.ts` が、すべてのツールの名前を `names.ts` の関数で確かめる
- `plugins/pecot-workflow/cli/tests/interface/` が、対象ごとの入力名を確かめる
- `plugins/pecot-workflow/cli/tests/direct-hint-lint.test.ts` が、`cli/src/` の出力に案内の直書きが無いことを確かめる
