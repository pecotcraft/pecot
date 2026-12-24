# draw.io の書き出しの決まり

Step 3 で、v-diagram-creator に渡すテーマを決めるときと、v-diagram-creator の報告の書体・XML・PDF を確かめるときに読む。

## `drawio_create` の引数

- `input_path`: 入力 `.drawio` ファイルの絶対パス
- `out_path`: 表示用 HTML（`.html`）の絶対パス（例: `<file.drawio>.html`）。ダブルクリックすると既定ブラウザで開き、draw.io へリダイレクトする。
  省略すると応答の `url` に URL 本体が載ってコンテキストに入るので、必ず指定する
- `theme`: 任意。テーマの指定で、Slidev のプロジェクトのパス・`git+https://...#<tag>`・`file:<path>` のどれか。
  図の書体と文字サイズ（5 段）の確認に使う宣言を、次の優先順で決める。
  1. `theme`
  2. 図の祖先の Slidev のプロジェクト（図がその `public/` の下にあるとき）
  3. 既定値（書体 `sans-serif`）

  書体は常に確かめ、5 段のサイズはテーマが決まったときだけ確かめる。総称 `monospace` を含む書体の並びは書体の確認の対象外にする。
  Slidev のプロジェクトの中の図は、`pecot-visual` サーバの `slide_theme` の結果の値で描く。使う値は `declaration.fonts`（`body`・`eastAsian`）と `fontSizes`。
  図を Slidev のプロジェクトの `public/` の下に置くときは、図の位置からテーマが決まるので、`theme` を渡さない。
  既定の出力先（`.pecotv/work/drawio/`）は Slidev のプロジェクトの外にある。外に置くスライド用の図だけ、`theme` に Slidev のプロジェクトを渡す
- `png`: 既定は `true`。`out_path` の拡張子を `.png` に置換した兄弟ファイルへ、実描画 PNG を同時に出力する。PNG が不要なときだけ `false` にする

`out_path` の親ディレクトリは自動で作成される。
応答の `theme` に、宣言の `source`・`name`・`fonts` が載る。サイズを確かめたときは `fontSizes` も載る。

## 図のセルの書体

図のセルの `fontFamily` は次の順に書く。

1. 宣言の `fonts.body`
2. `eastAsian`（`body` に無ければ）
3. 末尾に `sans-serif`

書式は `fontFamily=<body の書体>, <eastAsian>, sans-serif`。例えば `body` が `Test Sans`、`eastAsian` が `Test Sans JP` なら、`fontFamily=Test Sans, Test Sans JP, sans-serif` と書く。
宣言が無いときは `fontFamily=sans-serif` だけを書く。

## XML の決まり

- エッジ（edge）には `<mxGeometry relative="1" as="geometry"/>` を含める。省略すると VSCode でキャンバスが崩れる
- value 属性に HTML 実体参照（`&lt;font&gt;` など）を含めてよい
- `icon://` 参照は `drawio_create` が data URI に変換して埋め込む
  - アイコンカタログのルートは `${CLAUDE_PLUGIN_ROOT}/assets/drawio-icons/`。`ls` でアイコンを選ぶときは、この絶対パスを使う
  - 中身は Lucide（ISC）の線画アイコンで、`icon://<分類>/<名前>#<色>` の形で指す。例は `icon://development/server#1f2937`、`icon://weather/cloud`
  - 分類は Lucide の分類の先頭の 1 つ
  - `#<色>` は線の色（`#` なしの 16 進）で、省略すると黒になる

## PDF の書き出し

v-diagram-creator は、PNG で崩れが無いことを確かめた後に、`pecot-visual` サーバの `drawio_export` で SVG と PDF を書き出す。
`drawio_export` はラベルの文章規則を確かめないので、`drawio_create` を通した `.drawio` だけを渡す。

- `input_path`: `drawio_create` に渡した `.drawio` の絶対パス
- `out_path`: `.drawio` のフルネームに `.svg` を足した絶対パス（例: `diagram.drawio.svg`）。PDF は拡張子を `.pdf` に置換した兄弟ファイル（`diagram.drawio.pdf`）に書き出される

PDF は、テーマの宣言の書体を読み込まずに、手元の書体で描かれる。そのため、PDF の字幅と折り返しは PNG と異なる場合がある。
