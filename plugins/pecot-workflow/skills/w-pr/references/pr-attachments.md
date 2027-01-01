# PR に添付するログとスクリーンショット

Step 3 で、PR の本文に収まらないログと、結果のスクリーンショットを載せるときに読む。

## ログ

本文の上限（65,536 文字）を超えるログは、PR を作成した後に、`<details>` で包んで PR のコメントに載せる。1 件のコメントの上限も同じなので、超えるなら分ける。Verified のシナリオの節に、コメントへのリンクを足す。

## スクリーンショット

撮る対象は、PR のテンプレートのガイドにある。PR を作成する前に、次の手順で撮る。

1. 撮るものを `.pecot/work/<Issue番号>/<名前>.md` に保存する。CLI の出力は、`console` のコードブロックで囲む。名前は英数字・`_`・`.`・`-` だけにする
2. pecot-workflow の MCP ツール `pr_attachment_render` を呼ぶ。`files` は 1 のパス、`destination` は `.pecot/work/<Issue番号>` にする。GitHub が描画したページのパスが、結果の `pages` に返る
3. Playwright MCP でページを `file://` の URL で開いて撮る。`filename` は `.playwright-mcp/<名前>.png` にする
4. 本文から `![説明](./<名前>.png)` で参照する

### 画像を載せる

PR を作成した後に、pecot-workflow の MCP ツール `pr_attachment_create` を呼ぶ。`pr_ref` は PR の URL、`files` は画像のパスにする。本文の画像のパスは、アップロード後の URL に書き換わる。

ツールが失敗したら、失敗の文に応じて次のとおりに対応する。

| 失敗の文 | 対応 |
|---|---|
| `has no reference to <名前>` | 本文に `![説明](./<名前>)` の参照を追加し、「GitHub の操作」の「PR の作成と更新」の手順で PR を更新してから、同じ画像で呼び直す |
| `the images can still be attached later` | 後から添付されたときに画像が表示されるよう、本文の参照を残し、実行の URL を利用者に伝える |
| そのほか | 失敗の文を利用者に伝え、本文に残った画像の参照を削除する |
