# Spec Kit の設定

Step 2 でバージョンを確かめるときと、Step 5 で工程を実行する前に読む。

## バージョンの確認

次の表のブランチに `.specify/` があるかを、`git ls-tree -d --name-only <ref> .specify` で確認する。出力が空なら、`.specify/` は無い。
あれば、`git show <ref>:.specify/init-options.json` で `speckit_version` を読む。

| 手順 | ブランチ | `<ref>` |
|---|---|---|
| Step 2 | 開発ブランチ | `git fetch origin <開発ブランチ>` の後の `FETCH_HEAD` |
| Step 5 で、既存の分解のタスクを使うとき | 分解のタスクのブランチ | `HEAD` |

preset `pecot-workflow` は、1.4.8 より古い Spec Kit では動作しない。次の表のとおりに、手順を返信に記載して止まる。

| バージョン | 返信の内容 |
|---|---|
| 1.4.8 以上 | なし。次の手順へ進む |
| 開発ブランチに `.specify/` が無い | Spec Kit 1.4.8 以上の導入が必要なことと、[導入の手順](https://github.com/github/spec-kit/blob/main/docs/how-to/existing-projects.md)。リポのルートで `specify init --here --force --integration claude` を実行し、変更を確認する |
| 開発ブランチの `speckit_version` が 1.4.8 より古いか、読めない | 必要なバージョンが 1.4.8 以上であることと、[更新の手順](https://github.com/github/spec-kit/blob/main/docs/upgrade.md)。`specify integration upgrade <integration の名前>` の後に、`specify extension update` を実行する |
| 分解のタスクのブランチの `speckit_version` だけが 1.4.8 より古い | 開発ブランチを、分解のタスクのブランチに取り込むこと |

導入と更新の手順には、変更を開発ブランチにマージしてから分解を依頼し直すことも記載する。

## specify コマンドの実行

`specify` コマンドが無いときは、`.specify/init-options.json` の `speckit_version` の版を `uvx` で実行する。

```bash
uvx --from git+https://github.com/github/spec-kit.git@v<speckit_version> specify <引数>
```

`uvx` コマンドも無いときは、設定のファイルを直接読まずに、`specify` コマンドの導入が必要なことと、[導入の手順](https://github.com/github/spec-kit/blob/main/docs/install/uv.md) を返信に記載して止まる。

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

## 設定の変更の影響

設定の変更は、利用者が自分で実行する Spec Kit のコマンドにも適用される。動作が変わった理由を利用者が判断できるよう、Step 6 へ進む前に、変更した設定と、次の表の影響を返信に記載する。
どちらの影響も、分解の PR のマージの後は、開発ブランチでも発生することも記載する。

| 変更した設定 | 影響 |
|---|---|
| git 拡張を無効にした | 利用者が Spec Kit のコマンドを実行するときも、ブランチの作成と自動のコミットが実行されない |
| preset を追加・更新した | 利用者が `/speckit.tasks` で作成する tasks.md も、フェーズの前提が 4 列の表になり、どのフェーズにも結果を確認する方法が記載される |
