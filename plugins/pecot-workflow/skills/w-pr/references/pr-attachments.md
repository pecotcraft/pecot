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
Summary に画像があるときは、フロントマターの `screenshot` を空にする。画像と理由のどちらも無い本文は、`pr_check` が拒否する。

`screenshot` に理由を記載するのは、次の 2 つのときに限る。対象の変更で Changes の表やコードブロックに出力の例を載せたときも、画像を撮る。

- 変更が上の 3 つのどれにも該当しないとき。理由には、画面・生成する Markdown・CLI の出力の文のどれも変わらないことを記載する
- 画像を作成できなかったときと、PR に画像を添付できなかったとき。下の「Markdown を描く」か「画像を載せる」の手順が止まったときと、`gh pr edit` の `--attach` を使えない GHES のリポも、このときにあたる。理由には、止まった手順と原因を記載する

撮り方は次のとおり。

1. Markdown は下の「Markdown を描く」の手順で、GitHub と同じ HTML の下見のページにする
2. CLI の出力は実行したコマンドと出力を ```` ```console ```` のフェンスで囲み、同じ手順で描画する
3. 下の配信のスクリプトで、`.pecot/work/<Issue番号>` を起点に静的配信を立てる。
   Playwright MCP は初期設定で `file://` を開けないので、http で配信する。
   Bash の background 実行で立てる。撮り終えたら停止する
4. スクリプトが `Serving http://127.0.0.1:<port>/` と出力してから、次の URL を Playwright MCP で開く。
   `http://127.0.0.1:<port>/<file>.html`
   `配信を立てられません:` と出て終了したら、port や起点を修正して立て直す。
   Playwright MCP の screenshot のツールで撮る
5. screenshot のツールの `filename` に相対名を渡すと、workspace root（セッションの作業ディレクトリ）を起点に解かれる。
   `.playwright-mcp/<名前>.png` を渡す。名前だけを渡すと、作業ディレクトリの直下に保存され、`git add` の対象に含まれる

手順 3. の配信はこのスキルの base directory にある `scripts/serve-preview.cjs` を実行して立てる。
作業ディレクトリはリポのルートのままにし、base directory から組んだ絶対パスで実行する。引数は配信の起点と port。

```bash
node <このスキルの base directory>/scripts/serve-preview.cjs .pecot/work/<Issue番号> <port>
```

### Markdown を描く

Markdown は github-ops の `markdown-render` に GitHub の描画（`POST /markdown`）で HTML にさせる。端末でもクラウドのスレッドでも、この手順だけで描画する。
クラウドのスレッドでは、セッションのプロキシが `POST /markdown` を遮断する。描画結果を GitHub での見え方に一致させるため、手元のライブラリでなく `markdown-render` で描画する。
リポに `pecot-github-ops.yml` の版 4 以上が要る。

1. 描画する Markdown を `.pecot/work/<Issue番号>/<名前>.md` に保存する。名前は英数字・`_`・`.`・`-` だけにする
2. 次を実行して Markdown を送り、標準出力の `id=` の ID を控える

   ```bash
   node <このスキルの base directory>/scripts/push-ops-files.cjs markdown-render .pecot/work/<Issue番号>/<名前>.md ...
   ```

3. 「github-ops で書く」に従い、`markdown-render` を起動して結果を読む。`request_id` は控えた ID、`params` は `{"branch":"pecot-render/<ID>"}` にする
4. 結果の `sha` を渡して、描画した HTML を取得する。5xx の後に書き込めていたと確かめたときは、一時ブランチの先頭の commit の SHA を渡す。`.pecot/work/<Issue番号>/<名前>.html` に、github-markdown-css で包んだページが保存される

   ```bash
   node <このスキルの base directory>/scripts/fetch-render.cjs pecot-render/<ID> <sha> .pecot/work/<Issue番号>
   ```

5. 描画できずに止まったら、理由を利用者に報告し、フロントマターの `screenshot` に、Markdown を描画できなかった理由を書く
   - 止まるのは、起動を断られた・実行が見つからない・`ok: false`・10 分で終わらない、のどれかのとき
   - 起動を断られたか実行が見つからないときは、テンプレートが無いか古い。`workflow_install` で `github-ops` をリポに置き直すよう、利用者に伝える

`pecot-render/<ID>` のブランチは取得した後も残り、次の `markdown-render` か `pr-attach` が 24 時間より古いものを削除する。

### 画像を載せる

画像は本文から `![説明](./画像のファイル名)` で参照し、PR を作成した後に gh で載せる。
gh v2.99.0 以上が要る。GHES のリポでは `--attach` が使えない。`screenshot` に理由を書くか、Web の画面で画像を貼る。

```bash
gh pr view <PR番号> --json body -q .body > .playwright-mcp/body.md
gh pr edit <PR番号> --body-file .playwright-mcp/body.md --attach .playwright-mcp/<名前>.png
```

`--attach` は画像ごとに繰り返す。パスには screenshot のツールの結果に出たパスを使う。本文の画像のパスはアップロード後の URL に書き換わる。
gh は本文の `./<名前>.png` を body.md のディレクトリを起点に解くので、body.md は画像と同じ `.playwright-mcp/` に保存する。
別の場所に保存すると参照が書き換わらず、画像は本文の末尾に足される。

`gh pr edit` が PR を引けずに止まったときだけ、Actions に画像を載せさせる。クラウドのスレッドでは、セッションのプロキシが GraphQL を 403 で遮断する。
リポに `pecot-github-ops.yml` と secret `PECOT_ATTACH_TOKEN` が要る。無いことは起動して初めて分かる（実行が見つからない、`error.kind` が `github-auth` になる）。

1. 次を実行して画像を送り、標準出力の `id=` の ID を控える。本文の `./<名前>.png` の参照は PR の本文に残す
   - クラウドで PR に保存した本文では、参照の先頭の `!` が欠落してリンクになる。`pr-attach` が画像の記法に戻すので、本文はそのままにする

   ```bash
   node <このスキルの base directory>/scripts/push-ops-files.cjs pr-attach .playwright-mcp/<名前>.png ...
   ```

2. 「github-ops で書く」に従い、`pr-attach` を起動して結果を読む。`request_id` は控えた ID、`params` は `{"pr":<PR番号>,"branch":"pecot-attach/<ID>"}` にする
3. 載せられずに止まったら（`ok: false`・実行が見つからない・10 分で終わらない）、理由を利用者に報告する。本文から `./<名前>.png` の参照を外し、フロントマターの `screenshot` に画像を載せられなかった理由を書く。そのうえで、「PR の作成と更新」に従って PR の本文を書き換える
