# draw.io の書き出しの決まり

Step 2 で書体・文字サイズ・アイコンの参照を決めるときと、Step 3 と Step 4 で書き出すときに読む。

## 書体と文字サイズ

書体と文字サイズは、Slidev のテーマの宣言で決まる。宣言は `pecot-visual` サーバの `slide_theme` の結果の `declaration.fonts` と `fontSizes` にある。

| 用途 | 書体（`fontFamily`） | 文字サイズ（`fontSize`） |
|---|---|---|
| スライド | `<fonts.body の書体>, <fonts.eastAsian の書体>, sans-serif`。`eastAsian` の書体が `body` にあるときは、`eastAsian` を省く | `fontSizes` の 5 段の値から選ぶ。DESIGN.md や `drawio_search` の `style` の値が 5 段に無ければ、最も近い段の値に置き換える |
| スライド以外 | `sans-serif` | DESIGN.md の値 |

`fontFamily` は、文字のあるすべてのセルに設定する。例えば `body` が `Test Sans`、`eastAsian` が `Test Sans JP` なら、`fontFamily=Test Sans, Test Sans JP, sans-serif` と書く。
`drawio_search` の `style` には `fontFamily` が無いので、末尾に追加する。

## アイコンの参照

`drawio_search` が返す `icon`（例: `icon://development/server`）を、画像のセルの `style` の `image` に設定する。`drawio_create` と `drawio_export` が参照を画像に置き換える。

```text
shape=image;aspect=fixed;image=icon://development/server#1f2937;
```

末尾の `#<色>` は線の色で、`#` の無い 16 進で書く。省略すると黒になる。

## `drawio_create` の引数

- `input_path`: `.drawio` の絶対パス
- `out_path`: `.drawio` のファイル名に `.html` を足した絶対パス（例: `diagram.drawio.html`）。表示用 HTML をこのパスに、PNG を拡張子だけが異なるパス（`diagram.drawio.png`）に書き出す。省略すると、長い URL が応答に入り、文脈を消費する
- `theme`: Slidev のプロジェクトの外に置く、スライドの図だけに指定する。値は Slidev のプロジェクトのパスにする。Slidev のプロジェクトの `public/` に置く図では、図の位置からテーマが決まる

PNG はテーマの宣言の書体で描いた図の画像で、スライドに置いたときと同じ字幅で折り返す。テーマの書体を読み込めないときは、`drawio_create` が代わりの書体で PNG を描画し、書体の名前を警告で返す。

## `drawio_create` のエラーと警告

| 結果 | 修正方法 |
|---|---|
| ラベルに文章規則の違反がある | `violations[].item` の `mxCell id="..."` が指すセルの `value` を、すべて言い換えてから呼び直す。`<object>` や `<UserObject>` で包んだセルは、包んだ側の `label` を言い換える。`html=1` のセルは、タグを除いた文で判定される。規則・除外は変えない |
| 文章規則の判定器が動かなかった | エラーの文に従って修正し、呼び直す。XML が圧縮されていれば、圧縮しない XML で保存し直す |
| `pngFailed` が `true` | `warnings` の `PNG export failed:` で始まる文を読む。ブラウザを準備できなかった失敗なら、PNG の確認を省き、文にある対処の方法を利用者に報告する。ほかの失敗なら、1 回だけ呼び直す |
| `warnings` に `cannot load the theme font` で始まる文がある | セルの書体はテーマの宣言のまま残し、PNG の確認に進む。文にある書体の名前を、Step 5 の報告に記載する |
| `pngFailed` が `false` で、`warnings` にほかの文がある | 文が示すセルを、文の指示のとおりに修正し、呼び直す |

エラーのときは表示用 HTML と PNG のどちらも書き出されない。

## PDF の書き出し

`drawio_export` は文章規則を確認しないので、`drawio_create` が成功した `.drawio` を渡す。

- `input_path`: `drawio_create` に渡した `.drawio` の絶対パス
- `out_path`: `.drawio` のファイル名に `.svg` を足した絶対パス（例: `diagram.drawio.svg`）。PDF は、拡張子だけが異なるパス（`diagram.drawio.pdf`）に書き出される

PDF はテーマの宣言の書体を読み込まずに、PC にある書体で描かれる。そのため、字幅と折り返しが PNG と異なる場合がある。

失敗しても、表示用 HTML と PNG は書き出されているので、次のとおりにして Step 5 に進む。

- `chromium-install-failed` と `chromium-host-deps-missing` のエラーでは `detail` にある対処の方法を利用者に報告する
- ほかのエラーと、結果の `pdfFailed` が `true` のときは、1 回だけ呼び直す。それでも失敗したら、エラーか警告の文を利用者に報告する
