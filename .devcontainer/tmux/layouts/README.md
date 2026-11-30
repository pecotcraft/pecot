# tmux レイアウト定義

`pecot-open.sh` / `pecot-open-mobile.sh` の `--layout <name>` で参照されるレイアウト定義ディレクトリ。

## tmux が動く場所

スクリプトはホストで打つ。tmux のセッションは devcontainer の中にできる。

- 設定は `.devcontainer/tmux/tmux.conf` を `tmux -f` で渡す
- ホストの tmux の外から打つ。ホストの tmux の中から打つと tmux が二重になり、prefix のキーを外側の tmux が取る
- ホストの端末アプリで、OSC 52 によるクリップボードへの書き込みを許可しておく。Claude Code でマウスで選んだ文字が、ホストのクリップボードに入る
- Claude Code のリンクは、端末のリンクを開く修飾キー（Linux は Ctrl、macOS は Cmd）に Shift を足してクリックすると開く。tmux の mouse mode がクリックを取るので、Shift で Ghostty に渡す

## ファイルフォーマット

1 ファイル 1 レイアウトとし、拡張子は `.conf`、中身は bash として `source` される。形は次のとおり。

```bash
TITLE="--list-layouts に出す説明"
REPOS=(pecot)
```

- `REPOS` 配列の長さ = ペイン数（1〜4）。
- 5 ペイン以上は未サポート。
- 各エントリはリポの名前で、`/workspaces/base/<repo>` を開く。
- 同じリポを複数回入れた場合の扱いは次のとおり。`pecot-open.sh` では同じディレクトリを別ペインで、`pecot-open-mobile.sh` ではセッション名に `-2`, `-3`... 連番が付く。

## ペイン幾何（`pecot-open.sh`）

| ペイン数 | 幾何 |
|---|---|
| 1 | 単一ペイン |
| 2 | 左右 2 分割 |
| 3 | 左 1 + 右を上下 2 分割 |
| 4 | 2x2 |

## セッション名（`pecot-open.sh`）

`pecot-base-<layout>` をデフォルトセッション名として使う（`default` なら `pecot-base-default`）。

positional `session-name` を明示指定した場合はそれが最優先される。layout が異なれば別セッションとなるため、
layout 違いを並行起動できる。

## セッション名（`pecot-open-mobile.sh`）

エントリごとに独立セッションを作る。セッション名は `pecot-base-<layout>:base-<repo>[-<N>]`。

- `<N>` は同一 layout 内で同じリポが複数回登場したときの
  `-2`, `-3`... 連番で、**layout スコープ内でのみユニーク**。
- layout が異なれば別プレフィックスになるため、layout 並行起動が可能。
- tmux はセッション名の `:` を `_` に替えて保存する。`Ctrl-b s` の一覧には `pecot-base-default_base-pecot` の形で出る。

## 入力バリデーション

`--layout` と `REPOS` のエントリに使える文字は `^[A-Za-z0-9_-]+$` に限定。`.`, `:`,
空白などを含めると usage を出して exit 1 する。

## 自作レイアウト追加

このディレクトリに `my.conf` を置くだけで `./pecot-open.sh --layout my` から参照可能。
