# PR に添付するログとスクリーンショット

w-pr の Step 3 で、PR の本文に収まらないログと、結果のスクリーンショットを載せる場面で読む。

## 本文に収まらないログ

本文の上限（65,536 文字）を超えるログは、PR を作った後に、PR のコメントへ分けて載せる。

1. ログを `<details>` で包んだファイルを作る。1 件のコメントも 65,536 文字までなので、超えるならファイルを分ける
2. ファイルごとに、pecot-workflow の MCP ツール `issue_comment_check` に `method: add` で通す。通ったら、公式の MCP の `add_issue_comment` で PR に書く。`issue_number` は PR の番号にする。結果のコメントの URL を控える
3. Verified の CUJ の節に、控えたコメントへのリンクを足す。PR の本文の書き換えは、[GitHub に公式の MCP と github-ops で書く](../../w-help/references/github-write.md) の「PR を作る・書き換える」に従う

## スクリーンショット

次のどれかが変わる変更は、結果のスクリーンショットを撮って Summary に載せる。

- 画面
- ツールが生成して利用者が GitHub で見る Markdown（Issue・PR の本文、コメント、Tracker の表）
- 利用者が読む CLI の出力の文

CHANGELOG・README・SKILL.md の文の変更は対象外とする。
撮らないときは、フロントマターの `screenshot` に理由を書く。
Summary に画像があるときは、`screenshot` を空にする。画像と理由のどちらも無い本文は、`pr_check` が止める。

撮り方は次のとおり。

1. Markdown は、下の「Markdown を描く」の手順で、GitHub と同じ HTML の下見のページにする
2. CLI の出力は、打ったコマンドと出力を ```` ```console ```` のフェンスで囲み、同じ手順で描画する
3. 下の配信のスクリプトで、`.pecot/work/<Issue番号>` を起点に静的配信を立てる。
   Playwright MCP は初期設定で `file://` を開けないので、http で配信する。
   background で立てる（Claude Code は Bash の background 実行、GitHub Copilot CLI は非同期の実行）。撮り終えたら止める
4. スクリプトが `Serving http://127.0.0.1:<port>/` と出してから、次の URL を Playwright MCP で開く。
   `http://127.0.0.1:<port>/<file>.html`
   `配信を立てられません:` と出て終了したら、port や起点を直して立て直す。
   Playwright MCP の screenshot のツールで撮る。ツール名は Claude Code と GitHub Copilot CLI で違う
5. screenshot のツールの `filename` に相対名を渡すと、workspace root（セッションの作業ディレクトリ）を起点に解かれる。
   `.playwright-mcp/<名前>.png` を渡す。名前だけを渡すと、作業ディレクトリの直下に保存され、`git add` の対象に含まれる

手順 3. の配信は、このスキルの base directory にある `scripts/serve-preview.cjs` を動かして立てる。
作業ディレクトリはリポのルートのままにし、base directory から組んだ絶対パスで打つ。引数は配信の起点と port。

```bash
node <このスキルの base directory>/scripts/serve-preview.cjs .pecot/work/<Issue番号> <port>
```

### Markdown を描く

Markdown は、github-ops の `markdown-render` に GitHub の描画（`POST /markdown`）で HTML にさせる。端末でもクラウドのスレッドでも、この手順だけで描く。
クラウドのスレッドでは、セッションのプロキシが `POST /markdown` を止める。GitHub での見え方と合わせるため、手元のライブラリでなく `markdown-render` で描く。
リポに `pecot-github-ops.yml` の版 4 以上が要る。

1. 描く Markdown を `.pecot/work/<Issue番号>/<名前>.md` に書く。名前は英数字・`_`・`.`・`-` だけにする
2. 次を打って Markdown を送り、標準出力の `id=` の ID を控える

   ```bash
   node <このスキルの base directory>/scripts/push-ops-files.cjs markdown-render .pecot/work/<Issue番号>/<名前>.md ...
   ```

3. [github-ops で書く](../../w-help/references/github-ops.md) に従い、`markdown-render` を起動して結果を読む。`request_id` は控えた ID、`params` は `{"branch":"pecot-render/<ID>"}` にする
4. 結果の `sha` を渡して、描いた HTML を取る。5xx の後に書けていたと確かめたときは、一時ブランチの先頭の commit の SHA を渡す。`.pecot/work/<Issue番号>/<名前>.html` に、github-markdown-css で包んだページが書かれる

   ```bash
   node <このスキルの base directory>/scripts/fetch-render.cjs pecot-render/<ID> <sha> .pecot/work/<Issue番号>
   ```

5. 描けずに止まったら、フロントマターの `screenshot` に、描けなかった理由を書く
   - 止まるのは、起動を断られた・実行が見つからない・`ok: false`・10 分で終わらない、のどれかのとき
   - 起動を断られたか実行が見つからないときは、テンプレートが無いか古い。`workflow_install` で `github-ops` を置き直すよう、利用者に伝える

`pecot-render/<ID>` のブランチは、取った後も残り、次の `markdown-render` か `pr-attach` が、24 時間より古いものを消す。

### 画像を載せる

画像は、本文から `![説明](./画像のファイル名)` で参照し、PR を作った後に gh で載せる。
gh v2.99.0 以上が要る。GHES のリポでは `--attach` が使えない。`screenshot` に理由を書くか、Web の画面で画像を貼る。

```bash
gh pr view <PR番号> --json body -q .body > .playwright-mcp/body.md
gh pr edit <PR番号> --body-file .playwright-mcp/body.md --attach .playwright-mcp/<名前>.png
```

`--attach` は画像ごとに繰り返す。パスには、screenshot のツールの結果に出たパスを使う。本文の画像のパスは、アップロード後の URL に書き換わる。
gh は本文の `./<名前>.png` を body.md のディレクトリを起点に解くので、body.md は画像と同じ `.playwright-mcp/` に保存する。
別の場所に保存すると参照が書き換わらず、画像は本文の末尾に足される。

`gh pr edit` が PR を引けずに止まったときだけ、Actions に画像を載せさせる。クラウドのスレッドでは、セッションのプロキシが GraphQL を 403 で止める。
リポに `pecot-github-ops.yml` と secret `PECOT_ATTACH_TOKEN` が要る。無いことは、起動して初めて分かる（実行が見つからない、`error.kind` が `github-auth` になる）。

1. 次を打って画像を送り、標準出力の `id=` の ID を控える。本文の `./<名前>.png` の参照は、PR の本文に残す
   - クラウドで保存した本文では、参照の先頭の `!` が落ちてリンクになる。`pr-attach` が画像の記法に戻すので、本文はそのままにする

   ```bash
   node <このスキルの base directory>/scripts/push-ops-files.cjs pr-attach .playwright-mcp/<名前>.png ...
   ```

2. [github-ops で書く](../../w-help/references/github-ops.md) に従い、`pr-attach` を起動して結果を読む。`request_id` は控えた ID、`params` は `{"pr":<PR番号>,"branch":"pecot-attach/<ID>"}` にする
3. 載せられずに止まったら（`ok: false`・実行が見つからない・10 分で終わらない）、理由を利用者に示す。本文から `./<名前>.png` の参照を外し、フロントマターの `screenshot` に載せられなかった理由を書く。そのうえで、「PR を作る・書き換える」に従って PR の本文を書き換える
