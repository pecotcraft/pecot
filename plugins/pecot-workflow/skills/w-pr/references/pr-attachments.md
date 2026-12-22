# PR に添付するログとスクリーンショット

w-pr の Step 3 で、PR の本文に収まらないログと、結果のスクリーンショットを載せる場面で読む。

## ログ

本文の上限（65,536 文字）を超えるログは、PR を作成した後に、PR のコメントへ分割して載せる。

1. ログを `<details>` で包んだファイルを作成する。1 件のコメントも 65,536 文字までなので、超えるならファイルを分割する
2. ファイルごとに、pecot-workflow の MCP ツール `issue_comment_check` に `method: add` で通す。通ったら、公式の MCP の `add_issue_comment` で PR に投稿する。`issue_number` は PR の番号にする。結果のコメントの URL を控える
3. Verified のシナリオの節に、控えたコメントへのリンクを足す。PR の本文の書き換えは「GitHub に公式の MCP と github-ops で書く」の「PR の作成と更新」に従う

## スクリーンショット

PR を読む人が変化を画像で確かめてからマージを判断できるよう、次のどれかが変わる変更は、PR を作成する前に結果のスクリーンショットを撮り、Summary に載せる。

- 画面
- ツールが生成して利用者が GitHub で閲覧する Markdown（Issue・PR の本文、コメント、Tracker の表）
- 利用者が読む CLI の出力の文

CHANGELOG・README・SKILL.md の文の変更は対象外とする。
対象の変更で Changes の表やコードブロックに出力の例を載せたときも、画像を撮る。

撮り方は次のとおり。

1. Markdown は下の「Markdown を描く」の手順で、GitHub と同じ HTML の下見のページにする
2. CLI の出力は実行したコマンドと出力を ```` ```console ```` のフェンスで囲み、同じ手順で描画する
3. Playwright MCP で、保存されたページを `file://<ページの絶対パス>` の URL で開き、screenshot のツールで撮る
4. screenshot のツールの `filename` に相対名を渡すと、workspace root（セッションの作業ディレクトリ）を起点に解かれる。
   `.playwright-mcp/<名前>.png` を渡す。名前だけを渡すと、作業ディレクトリの直下に保存され、`git add` の対象に含まれる

### Markdown を描く

Markdown は github-ops の `markdown-render` に GitHub の描画（`POST /markdown`）で HTML にさせる。端末でもクラウドのスレッドでも、この手順だけで描画する。
クラウドのスレッドでは、セッションのプロキシが `POST /markdown` を遮断する。描画結果を GitHub での見え方に一致させるため、手元のライブラリでなく `markdown-render` で描画する。
リポに `pecot-github-ops.yml` の版 4 以上が要る。

1. 描画する Markdown を `.pecot/work/<Issue番号>/<名前>.md` に保存する。名前は英数字・`_`・`.`・`-` だけにする
2. pecot-workflow の MCP ツール `pr_attachment_render` を呼び出す。`files` に Markdown のパス、`destination` に `.pecot/work/<Issue番号>` を渡す
   - ツールは、Markdown を一時ブランチへ push して `markdown-render` を起動し、完了を待つ
   - 結果の `pages` に、github-markdown-css で包んだページ（`<名前>.html`）の絶対パスが返る
3. ツールが失敗したら、失敗の文を利用者に報告する
   - 文に `workflow_install` の案内があるときは、テンプレートが無いか古い。案内のとおり `github-ops` をリポに置き直すよう、利用者に伝える

一時ブランチ `pecot-render/<ID>` は描画の後も残り、次の `markdown-render` か `pr-attach` が 24 時間より古いものを削除する。

### 画像を載せる

画像は本文から `![説明](./画像のファイル名)` で参照し、PR を作成した後に gh で載せる。
gh v2.99.0 以上が要る。GHES のリポでは `--attach` が使えないので、Web の画面で画像を貼る。

```bash
gh pr view <PR番号> --json body -q .body > .playwright-mcp/body.md
gh pr edit <PR番号> --body-file .playwright-mcp/body.md --attach .playwright-mcp/<名前>.png
```

`--attach` は画像ごとに繰り返す。パスには screenshot のツールの結果に出たパスを使う。本文の画像のパスはアップロード後の URL に書き換わる。
gh は本文の `./<名前>.png` を body.md のディレクトリを起点に解くので、body.md は画像と同じ `.playwright-mcp/` に保存する。
別の場所に保存すると参照が書き換わらず、画像は本文の末尾に足される。

`gh pr edit` が PR を引けずに止まったときだけ、pecot-workflow の MCP ツール `pr_attachment_create` で、Actions に画像を載せさせる。クラウドのスレッドでは、セッションのプロキシが GraphQL を 403 で遮断する。
リポに `pecot-github-ops.yml` と secret `PECOT_ATTACH_TOKEN` が要る。無いことは、ツールを呼び出して初めて分かる。

1. 本文の `./<名前>.png` の参照を PR の本文に残したまま、`pr_attachment_create` を呼び出す。`pr_ref` に PR の URL、`files` に画像のパスを渡す
   - ツールは、画像を一時ブランチへ push して `pr-attach` を起動し、完了を待つ
   - クラウドで PR に保存した本文では、参照の先頭の `!` が欠落してリンクになる。`pr-attach` が画像の記法に戻すので、本文はそのままにする
2. ツールが失敗したら、失敗の文を利用者に報告する。本文から `./<名前>.png` の参照を外す。そのうえで、「PR の作成と更新」に従って PR の本文を書き換える
