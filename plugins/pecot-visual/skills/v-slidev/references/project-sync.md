# Slidev のプロジェクトの同期

既存の Slidev のプロジェクトのテーマの版上げ、テーマを参照する形への移行、`node_modules` の張り直しをするときに読むページ。SKILL.md の Step 1〜5 は進めない。

`<Slidev のプロジェクト>/node_modules` は、`slide_create` のときに項目ごとの symlink を持つ実ディレクトリとして作られる。

## 同期の手順

`pecot-visual` サーバの `slide_sync` で Slidev のプロジェクトを同期する。Slidev のプロジェクトの形で動きが分かれる。
`node_modules` の張り直しだけをしたいときは、`node_modules_only: true` を渡す。

### テーマを参照する Slidev のプロジェクト

`slides.md` の `theme:` が `package.json` の dependencies のテーマを指す Slidev のプロジェクト。

`package.json` の依存の版でテーマを取得し、`node_modules` を張り直す。あわせて、本体の生成ファイル（`vite.config.ts`・`start.mjs`）を本体の今の内容にそろえる。ほかのファイルは変えない。
生成ファイルへの手での編集は残らないので、Vite の追加設定は `setup/vite-plugins.ts` に置く。
`node_modules_only` の有無に関わらず、同じ動きになる。

テーマの版を上げる手順は次のとおり。

1. `package.json` の依存の `#<tag>` を、上げたい版のタグに書き換える
2. `slide_sync` を使う（`node_modules_only` なし）
3. 起動中の `slide_dev` のサーバは古い版のままなので、`stop: true` で止めて起動し直す

### 旧バージョン生成の Slidev のプロジェクト

テーマを参照しない（`theme: none`）Slidev のプロジェクトを、テーマを参照する形へ移す。
`theme` に参照するテーマの指定（`git+https://<host>/<owner>/<repo>.git#<tag>` か `file:<絶対パス>`）を渡して、`slide_sync` を使う。
利用者がテーマを指定していなければ、`slide_sync` を使う前に、使うテーマを SKILL.md の「利用者に聞く」の節のとおり決定のカードで聞く。
選択肢は「言葉で答える」「移すのをやめる」の順にする。推奨の理由は、本体がテーマを同梱しないことにする。

`slide_sync` は次のように動く。

- `slides.md` の `theme:` と `package.json` の依存を、テーマの参照に書き換える
- 旧版のテンプレート由来のファイルとディレクトリを消す
- 利用者作品（`slides.md` の本文・`pages/`・`public/slides/`）は残す
- 取得に失敗したときは、何も消さずに止まる

移行後の手順は次のとおり。

1. 消したファイルとディレクトリの名前を、利用者に伝える
2. 起動済みの `slide_dev` は `stop: true` で止めて起動し直す
