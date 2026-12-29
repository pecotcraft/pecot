# Slidev のプロジェクトの同期

既存の Slidev のプロジェクトのテーマの指定、テーマのバージョンの変更、`node_modules` の張り直しをするときに読むページ。SKILL.md の Step は、ファイルを変更したときの Step 4 の検査だけを実行する。

`<Slidev のプロジェクト>/node_modules` は、`slide_create` のときに項目ごとの symlink を持つ実ディレクトリとして作られる。

## 同期の手順

`pecot-visual` サーバの `slide_sync` に `dir` を渡して、Slidev のプロジェクトを同期する。
`slide_sync` は、`package.json` の依存のバージョンでテーマを取得し、`node_modules` を張り直す。あわせて、本体の生成ファイル（`vite.config.ts`・`start.mjs`）を本体の今の内容にそろえる。ほかのファイルは変えない。
生成ファイルへの手での編集は残らないので、Vite の追加設定は `setup/vite-plugins.ts` に置く。

`node_modules` の張り直しだけをするときは、`slide_sync` を使って終わる。テーマかそのバージョンを変えるときは、先に次の節のとおりに `package.json` と `slides.md` を書き換える。

### テーマのバージョンの変更

1. `package.json` の依存の `#<tag>` を、利用者が指定したバージョンのタグに書き換える
2. `slide_sync` を使う
3. SKILL.md の Step 4 のとおりに検査する
4. 起動中の `slide_dev` のサーバは古いバージョンのままなので、`stop: true` で止めて起動し直す

### テーマの指定

`slides.md` の `theme:` が無いか `none` の Slidev のプロジェクトに、テーマを指定する。参照するテーマを別のテーマに変えるときも、同じ手順にする。

利用者がテーマを指定していなければ、ファイルを書き換える前に、使うテーマを SKILL.md の「利用者に聞く」の節のとおり決定のカードで聞く。
選択肢は「言葉で答える」「テーマの指定をやめる」の順にする。推奨の理由は、本体がテーマを同梱しないことにする。

1. `package.json` の `dependencies` に、テーマの名前をキーにして、テーマの指定を書く。`package.json` が無ければ作る
   - テーマの名前は、テーマの `package.json` の `name` にする。git のテーマで名前が分からなければ、リポジトリの名前を書く。名前が違えば、`slide_sync` のエラーが正しい名前を示す
   - テーマの指定は、`git+https://<host>/<owner>/<repo>.git#<tag>` か `file:<絶対パス>` にする
   - 前のテーマの依存があれば、書いたテーマの依存に置き換える
2. `slides.md` の frontmatter の `theme:` に、1 で書いたテーマの名前を書く
3. `slide_sync` を使う
4. SKILL.md の Step 4 のとおりに検査する
5. 起動中の `slide_dev` のサーバは、`stop: true` で止めて起動し直す

`slides.md` の本文・`pages/`・`public/`・`layouts/`・`components/` は、利用者のファイルとして残す。
`layouts/` にテーマと同じ名前のレイアウトがあれば、Slidev のプロジェクトのレイアウトが優先される。そのレイアウトの名前を利用者に伝える。
