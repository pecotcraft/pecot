---
paths:
  - ".devcontainer/scripts/cloud-setup.sh"
---

# プロジェクトのクラウドの環境

claude.ai のプロジェクトのクラウドのスレッドは、リポの `.claude/settings.json` のフック・`env` と `.mcp.json` を読みません。
スレッドの VM に手を入れられるのは、プロジェクトの環境の設定だけです。

VM の既定の Node は 22 で、このリポの Node の下限に届きません。
そのため、環境の Setup script に `.devcontainer/scripts/cloud-setup.sh` の中身を貼り、既定の Node を 24 にしています。

- スクリプトは、PATH に入っている `/opt/node22/bin` に、`/opt/node24/bin` の `node`・`npm`・`npx`・`corepack` をリンクで置く。`/opt/node22/bin` のほかのコマンド（`claude`・`pnpm` など）は残す
- npm は global の置き場所と設定ファイルを、`node` の実体の位置から決める。スクリプトは `/opt/node22/etc/npmrc` の設定を `/opt/node24/etc/npmrc` に引き継ぎ、`prefix=/opt/node22` を書く。`npm install -g` の置き場所は PATH の上に戻る
- 貼った本文はリポの外にあり、リポのファイルとずれてもテストでは見つけられない。スクリプトを変えたら、同じ変更で貼り直す

## 環境を作る

1. <https://claude.ai/code> の新しいセッションの画面で、入力欄の下の列の最初の項目（環境のセレクタ）を開く
2. メニューの下の **New environment** を選ぶ
3. 名前を付ける。**Network access** は、既定の **Limited** と **Allow package managers** のままにする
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

- Network secrets の host は、**Network access** の **Allowed domains** に無くても届く
- Network secrets を置けないときは、**Environment variables** に `CONTEXT7_API_KEY=<キー>` を書く
  - **Allowed domains** に `mcp.context7.com` を足す
  - 環境変数は、環境を使う人とコマンドのすべてが読める
- エージェントの proxy が、`.mcp.json` の送る空の `Bearer` を鍵で置き換えるかは、文書に無い。新しいスレッドで context7 の `resolve-library-id` を呼び、Context7 のダッシュボードの使用量が増えることで確かめる

## 変更が届く時

- 環境の変更が届くのは、新しく起動したスレッドだけ。動いているスレッドは古い設定のまま
- Setup script の結果は VM のファイルの snapshot として残り、次からのスレッドは Setup script を流さずに始まる
- snapshot は、Setup script かネットワークの設定を変えたとき、または約 7 日で作り直される

## 確かめ方

新しいスレッドで次を打ちます。

- `node --version` が 24 系で、Node の下限以上
- `npm prefix -g` が `/opt/node22`
- `pnpm install --frozen-lockfile` が通る

## Node 24 が無いと出たとき

スクリプトは、`/opt/node24/bin/node` か `/opt/node22/bin` が無いと、何も変えずに理由を出して 0 で終わります。0 以外で終わると、セッションが始まらないためです。

`/opt/node24` は、公式の文書の入っているツールの一覧に無く、VM を見て分かったものです。
イメージから消えたときは、版を固定した Node 24 を `nodejs.org` から入れる形にスクリプトを直します。
`nodejs.org` は、Limited で **Allow package managers** に印があるときに許されるドメインの一覧に入っています。
