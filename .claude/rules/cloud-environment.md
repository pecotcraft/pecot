---
paths:
  - ".devcontainer/cloud-setup.sh"
---

# プロジェクトのクラウドの環境

claude.ai のプロジェクトのクラウドのスレッドは、リポの `.claude/settings.json` のフック・`env` と `.mcp.json` を読みません。
スレッドの VM に手を入れられるのは、プロジェクトの環境の設定だけです。

VM の既定の Node は 22 で、このリポの Node の下限に届きません。
そのため、環境の Setup script に `.devcontainer/cloud-setup.sh` の中身を貼り、既定の Node を 24 にしています。

- スクリプトは、PATH に入っている `/opt/node22/bin` に、`/opt/node24/bin` の `node`・`npm`・`npx`・`corepack` をリンクで置く。`/opt/node22/bin` のほかのコマンド（`claude`・`pnpm` など）は残す
- npm は global の置き場所と設定ファイルを、`node` の実体の位置から決める。スクリプトは `/opt/node22/etc/npmrc` の設定を `/opt/node24/etc/npmrc` に引き継ぎ、`prefix=/opt/node22` を書く。`npm install -g` の置き場所は PATH の上に戻る
- 貼った本文はリポの外にあり、リポのファイルとずれてもテストでは見つけられない。スクリプトを変えたら、同じ変更で貼り直す

続けて、japanese-writing スキルの textlint の規則（`libs/repo/ja-writing`）が使う KNP を組み立て、日本語 WordNet を導入します。

- main の `libs/repo/ja-writing/bin/` を git の sparse checkout で取得し、`setup-resources.sh` を実行する。取得する ref は、環境変数 `PECOT_SETUP_RESOURCES_REF` で変えられる
- 組み立ては約 1 分 30 秒（測った値は 90 秒）で、snapshot に約 7.8 GB が入る。導入先は `~/.cache/pecot/ja-writing/knp`
- snapshot は Setup script が約 5 分で終わったときだけ残るため、270 秒で打ち切る。打ち切ったときと失敗したときは、理由を出して 0 で終わる。そのときは、スレッドで japanese-writing スキルを使うときに組み立てる
- `setup-resources.sh` は、KNP と並行して、規則 `heading-terms` が項目名と比べる一覧も作る。作成は約 16 秒で、導入先は `~/.cache/pecot/ja-writing/heading-terms`（約 63 MB）。参照する文書は、GitHub と IPA のサイト（`www.ipa.go.jp`）から取得する
- KNP の辞書は Docker Hub（`registry-1.docker.io`・`auth.docker.io`・`production.cloudfront.docker.com`）から取る。これらのホストは package manager の既定の一覧にあるので、**Network access** の **Allow package managers** を有効のままにする
- 日本語 WordNet は、GitHub の release から omw-ja（約 4.3 MB）を取得し、`uv` で約 2 MB の索引を作成する。約 3 秒で完了し、導入先は `~/.cache/pecot/ja-writing/wordnet`

## Git の hook

スレッドの clone では dev container の `post-create.sh` を実行しないので、スクリプトが端末と同じ Git の hook を導入します。

- スクリプトは、clone（`/home/user/pecot`）の `install-git-hooks.sh` を実行する。pre-commit・commit-msg・pre-push の hook を導入する
- スレッドの VM では、clone が Setup script より先に作成され、Setup script の結果と共に snapshot に残る
- 導入は 60 秒で打ち切る。PyPI からの取得が止まっても、snapshot の残る約 5 分を使い切らないため
- clone か `install-git-hooks.sh` が無いときと、導入に失敗したときと、打ち切ったときは、理由を出して 0 で終わる
- 新しいスレッドで hook が無いときは、`bash .devcontainer/install-git-hooks.sh` で導入する

clone と Setup script の順は、公式の文書に記載がありません。
2026-12-21 に #1420 で確かめました。Setup script が作成する `/opt/node22/bin/node` のリンクより、`.git` の作成時刻が 4 秒先でした。

## yomiyasu

japanese-writing スキルは、文書を作成するたびに `pnpm exec skills add nanaism/yomiyasu` で yomiyasu を取得します。
スレッドでは、auto mode の判定がこのコマンドの実行を拒否することがあります。
拒否されたスレッドも文書を推敲できるよう、スクリプトが yomiyasu を clone の `.claude/skills/yomiyasu/` に取得します。

- スクリプトは、clone で `pnpm dlx skills@<版> add nanaism/yomiyasu` を実行する。引数は、japanese-writing スキルの取得のコマンドと同じにする
  - 版は、clone の `package.json` の `skills` の値にする
  - Setup script の時点の clone には `node_modules` が無いので、`pnpm exec` は使用できない
  - リポの `package.json` の `devEngines` は pnpm だけを許可しているので、`npx` は使用できない
- 取得は約 2 秒で完了し、60 秒で打ち切る
- `package.json` に `skills` の版が無いときと、取得に失敗したときと、取得を打ち切ったときは、理由を出力して 0 で終了する。途中まで取得したファイルは削除する
- スレッドは、取得のコマンドの実行を拒否されると、スクリプトが取得した yomiyasu で推敲する。手順は `.claude/skills/japanese-writing/references/yomiyasu-fallback.md` にある
- スクリプトが取得した yomiyasu は、snapshot を作成した時点の版になる

Git が追跡しないファイルが snapshot から新しいスレッドの clone に引き継がれることは、公式の文書に記載がありません。
[公式の文書](https://code.claude.com/docs/en/cloud-environments.md)は、セッションが新しい clone で開始すると記載しています。
`.git/hooks/` のファイルが引き継がれることは、2026-12-21 に #1420 で確認しました。

## プラグインをリポから読ませる

pecot-c 以外のプラグイン（pecot-w・pecot-v・pecot-t）は、claude.ai の account に入れず、スレッドが clone したこのリポから読ませます。
スレッドが、作業中のブランチのプラグインで動くようにするためです。

クラウドでは marketplace を読まないので、リポの `.claude/settings.json` の `enabledPlugins` は読まれません。
代わりに、環境の **Environment variables** に次の 1 行を置きます。`CLAUDE_CODE_PLUGIN_DIRS` は `--plugin-dir` と同じに働きます。

```text
CLAUDE_CODE_PLUGIN_DIRS=/home/user/pecot/plugins/pecot-workflow:/home/user/pecot/plugins/pecot-visual:/home/user/pecot/plugins/pecot-tools
```

- `/home/user/pecot` は、スレッドがこのリポを clone する場所。公式の文書には書かれておらず、2026-11-30 にスレッドの VM で見て分かった
- pecot-c は coordinator が読むので、claude.ai の **Customize > Plugins** で account に入れる
- 環境変数は、スレッドを起こしたときに読まれる。動いているスレッドには、VM が戻るか作り直されるまで届かない
- 新しいスレッドでは、`claude plugin list` で 3 つが `@inline` の行に出る。pecot-c だけが account から読まれる

## 環境を作る

1. <https://claude.ai/code> の新しいセッションの画面で、入力欄の下の列の最初の項目（環境のセレクタ）を開く
2. メニューの下の **New environment** を選ぶ
3. 名前を付ける。**Network access** は、既定の **Limited** と **Allow package managers** のままにする。**Allowed domains** に、次のドメインを足す
   - `viewer.diagrams.net`・`embed.diagrams.net`。v-drawio が、図の PNG と PDF の書き出しで接続する
   - `www.ipa.go.jp`。項目名の一覧が、IPA のガイドを取得する
4. **Setup script** の行を開き、`cloud-setup.sh` の中身を貼る。**Choose file** でファイルを読ませてもよい
5. **Add environment** で保存する

すでにある環境を直すときは、セレクタの **Cloud** の下の行にある設定のアイコンから開き、**Save changes** で保存します。

## プロジェクトに選ぶ

1. プロジェクトのヘッダーの歯車から **Project settings** を開く
2. **Environment** で、作った環境を選ぶ。設定は変えたときに保存される

## Context7 のキー

pecot-workflow の `context7` は、`CONTEXT7_API_KEY` のキーを `Authorization: Bearer` で送ります。キーが無いと匿名になり、接続元の IP ごとの小さい上限で止まります。
クラウドのスレッドはリポの `env` を読まないので、キーは環境の設定に置きます。

1. 環境の設定を開き、**Network secrets** の行を選ぶ
2. **Add secret** で、**Secret type** を既定の **Bearer** のままにする
3. **Allowed websites** に `mcp.context7.com` を書き、**Custom headers** の `Authorization`・`Bearer` の行の **Value** にキーを貼る
4. **Add** で保存する。**Save changes** は要らない

- Network secrets の **Allowed websites** のホストは、**Network access** の **Allowed domains** に無くても届く
- エージェントの proxy が、`.mcp.json` の送る空の `Bearer` を、置いた鍵に置き換える。文書に無い振る舞いで、2026-11-30 に #968 で確かめた

## 変更が届く時

- 環境の変更が届くのは、新しく起動したスレッドだけ。動いているスレッドは古い設定のまま
- Setup script の結果は VM のファイルの snapshot として残り、次からのスレッドは Setup script を実行せずに始まる
- snapshot は、Setup script かネットワークの設定を変えたとき、または約 2 日で作り直される

## 確かめ方

新しいスレッドで次を打ちます。

- `node --version` が 24 系で、Node の下限以上
- `npm prefix -g` が `/opt/node22`
- `pnpm install --frozen-lockfile` が通る
- `/home/user/pecot/.git/hooks/` に `pre-commit`・`commit-msg`・`pre-push` がある
- `/home/user/pecot/.claude/skills/yomiyasu/SKILL.md` がある

## Node 24 が無いと出たとき

スクリプトは、`/opt/node24/bin/node` か `/opt/node22/bin` が無いと、何も変えずに理由を出して 0 で終わります。0 以外で終わると、セッションが始まらないためです。

`/opt/node24` は、公式の文書の入っているツールの一覧に無く、VM を見て分かったものです。
イメージから消えたときは、版を固定した Node 24 を `nodejs.org` から入れる形にスクリプトを直します。
`nodejs.org` は、Limited で **Allow package managers** に印があるときに許されるドメインの一覧に入っています。
