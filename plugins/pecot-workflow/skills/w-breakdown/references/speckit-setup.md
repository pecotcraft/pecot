# Spec Kit の設定

Step 5 で、工程を実行する前に読む。

## specify コマンドの実行

`specify` コマンドが無いときは、`.specify/init-options.json` の `speckit_version` の版を `uvx` で実行する。

```bash
uvx --from git+https://github.com/github/spec-kit.git@v<speckit_version> specify <引数>
```

`uvx` コマンドも無いときは、設定のファイルを直接読まずに、`specify` コマンドの導入が必要なことと、[導入の手順](https://github.com/github/spec-kit/blob/main/docs/install/uv.md) を返信に記載して止まる。

## 版の確認

`.specify/init-options.json` の `speckit_version` が 1.4.8 より古いときは、spec を作成せずに、次の 2 つを返信に記載して止まる。preset `pecot-workflow` は、1.4.8 より古い Spec Kit では動作しない。

- 必要な版が 1.4.8 以上であること
- 更新の手順。`specify integration upgrade <integration の名前>` の後に、`specify extension update` を実行する

## git 拡張の無効化

`specify extension list --json` を読む。`id` が `git` の拡張の `enabled` が `true` なら、`specify extension disable git` を実行する。

## preset の追加

`specify preset list --json` を読み、次の表のとおりに実行する。`preset.yml` は、SKILL.md の Step 5 にある preset のディレクトリの直下にある。

| `id` が `pecot-workflow` の preset | 実行するコマンド |
|---|---|
| 無い | `specify preset add --dev <preset のディレクトリ>` |
| `version` が `preset.yml` の `version` と異なる | `specify preset update pecot-workflow --dev <preset のディレクトリ>` |
| `version` が `preset.yml` の `version` と同じ | なし |

コマンドが失敗したら、エラーを返信に記載して止まる。

## 設定の変更の commit

拡張を無効にしたか、preset を追加・更新したときは、`.specify/` の変更を分解のタスクのブランチに commit する。メッセージは利用者のリポの commit の規約に従い、規約が無ければ `chore: #<タスクの番号> Spec Kit の設定を変更` にする。
無効にした拡張と、追加・更新した preset を返信に記載する。
