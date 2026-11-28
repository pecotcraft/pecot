# board-sync

ボードをそろえる 3 つと、Issue の機能の写しを確かめる 1 つの、計 4 つの workflow を起こす AWS Lambda である（#175・#434）。
Tracker をそろえる `security-alerts.yml`・`dependabot-prs.yml` と、列と札を直す `pecot-board-sync.yml` を起こす。
写しと GitHub の今のスキーマは、`issue-surface-drift.yml` が比べる。
起こし方は、どれも `workflow_dispatch` を使う。
Actions のトリガーには security alert のイベントが無く、dependabot が起こした run には secret が渡らない。
そのため、Actions の外で受けている。
受け口は、このリポの運用のためのもので、配布物ではない。

## 構成

```text
GitHub App の webhook ---> Lambda function URL (認証なし。署名の確認で弾く)
  POST /security-alerts   security-alerts の App (dependabot_alert / code_scanning_alert / secret_scanning_alert)
  POST /dependabot-prs    dependabot-prs の App (pull_request / workflow_run)
EventBridge Scheduler (rate(1 hour)) ---> Lambda を直接起動 (署名なし。source で判定し、Invoke の権限で守る)

Lambda (handler.mjs)
  -> webhook は受けた役割の App、Scheduler は scheduler の App の installation token を発行
  -> workflow_dispatch で security-alerts.yml / dependabot-prs.yml / pecot-board-sync.yml / issue-surface-drift.yml を起動
```

| 呼び出し元 | 起こす workflow |
|---|---|
| `POST /security-alerts` | `security-alerts.yml` |
| `POST /dependabot-prs` | `dependabot-prs.yml` |
| Scheduler | 4 本とも |

- 使う App は 3 つで、役割ごとに分ける（`.claude/rules/github-apps.md`）
  - `pecot-security-alerts`: `/security-alerts` で受けた配送の dispatch
  - `pecot-dependabot-prs`: `/dependabot-prs` で受けた配送の dispatch
  - `pecot-scheduler`: Scheduler の毎時の起動での 4 本の dispatch。webhook は受けない（path も webhook の secret も無い）
- `pecot-board-sync.yml` と `issue-surface-drift.yml` は Scheduler だけが起こす
  - PR と Issue のイベントは、workflow 自身の契機が拾う
- 次の鍵と webhook の secret は、SSM Parameter Store の SecureString に置く。App どうしで共有しない
  - `/pecot/board-sync/security-alerts/app-private-key`
  - `/pecot/board-sync/security-alerts/webhook-secret`
  - `/pecot/board-sync/dependabot-prs/app-private-key`
  - `/pecot/board-sync/dependabot-prs/webhook-secret`
  - `/pecot/board-sync/scheduler/app-private-key`
- security-alerts と dependabot-prs の Client ID は、Actions の変数に置く
  - `PECOT_SECURITY_ALERTS_APP_CLIENT_ID`
  - `PECOT_DEPENDABOT_PRS_APP_CLIENT_ID`
- scheduler の Client ID は、Lambda の環境変数 `PECOT_SCHEDULER_APP_CLIENT_ID` に置く。`deploy.sh` の `--scheduler-client-id` で渡す
- 構成は `template.yaml`（CloudFormation）である。スタック名と関数名は `pecot-board-sync`、リージョンは `ap-southeast-2` である
  - アカウントは、新しい AWS エクスペリエンスのプロジェクトのアカウントである。リージョンは連絡先の国で決まり、日本はシドニーになる
  - ほかのリージョンは、組織の SCP で拒否される
- 関数のコードは `deploy.sh` が `update-function-code` で載せる。CloudFormation の `ZipFile` は仮のコードである
- 非同期呼び出しの再試行は 0 回にしている。sync は冪等で、`concurrency` が重なりを畳むため、再試行は要らない
- 課金の歯止めとして、署名で弾くこと、`deploy.sh` による同時実行の予約（5）、AWS Budgets のアラートの 3 つを置く

### Scheduler の役割

Scheduler は毎時 1 回、関数に固定の Input（`{"source":"pecot-scheduler"}`）を渡し、4 つの workflow を起こす。dispatch には scheduler の App の token を使う。
次の 4 つを拾う。

- 時間で決まる理由。30 分たって auto-merge が無い、24 時間たって検証が終わらない、といったもの。webhook は届かない
- 配送の取りこぼし。GitHub は失敗した配送を自動で再送しない
- `pecot-board-sync.yml` の契機に無い変化。blocked by の付け外し、手でのカードの移動、PR の本文を後から直した Issue との結び付け
- GitHub のスキーマの変化。Issue の機能の写しと今のスキーマの差は、GitHub 側が通知しない。`issue-surface-drift.yml` が毎時比べ、差を Tracker 1 件に書き直す

遅れの上限は次のとおり。

- 時間で決まる理由は、GRACE か 24 時間 ＋ 最大 1 時間
- 配送の取りこぼしは、最大 1 時間
- 契機に無いボードの変化は、最大 1 時間
- スキーマの差は、最大 1 時間

Tracker の 2 つの workflow の `schedule`（cron）は、AWS 側の障害で Scheduler と webhook の両方が止まったときの最後の補助になる。
数時間遅れることがある。そのため、この 2 つは毎時最大 2 回ずつ動く。
`pecot-board-sync.yml` と `issue-surface-drift.yml` は `schedule` を持たない。

### 公開の許可

関数は、公開の許可を 2 つ持つ。

- `lambda:InvokeFunctionUrl`（`FunctionUrlAuthType: NONE`）
- `lambda:InvokeFunction`（`InvokedViaFunctionUrl: true`）

2 つ目の条件が無いと、誰でも Invoke API で任意の event を渡せ、Scheduler の固定の Input も偽れる。
デプロイの後、次で条件を確かめる。

```bash
aws lambda get-policy --function-name pecot-board-sync \
  --query Policy --output text | jq '.Statement[] | {Action: .Action, Condition: .Condition}'
```

`lambda:InvokeFunction` の Statement に `lambda:InvokedViaFunctionUrl` の条件が付いていれば正しい。
付いていなければ、スタックを作り直す前に公開をやめ、原因を直す。

## 初回の手順

次の順で行う。1 から 6 は AWS の準備、7 以降が App と `deploy.sh`。

1. AWS アカウントを、GitHub のログインで作る（新しい AWS エクスペリエンス）
   - root ユーザーは作られない。サインインの強さは GitHub の 2 要素認証で決まる
   - 最初のプロジェクトのアカウントが自動で作られる。関数はこのアカウントに置く
2. プランを Paid plan にする
   - Free plan は 6 か月で終わり、アカウントが自動で閉じて、受け口が消える
   - この用途なら、費用は無料の利用枠に収まる。Scheduler は毎時 1 回で月に約 720 回、無料枠は月 1,400 万回である
3. devcontainer で、プロジェクトのアカウントにログインする。ブラウザでプロジェクトのアカウントを選び、表示されたコードを貼る

   ```bash
   aws login --remote --profile pecot --region ap-southeast-2
   ```

4. エージェント用の IAM ロール `claude-agent` を作り、既定のプロファイルにする。詳しくは「エージェントの権限」を参照
5. AWS Budgets で、月 $1 を超えたらメールで知らせるアラートを作る。実際の費用と予測の両方で知らせる
6. ログインの期限が切れたら、3 のコマンドを打ち直す。認証情報は 15 分ごとに自動で更新され、最長 12 時間で切れる
   - `deploy.sh` は、認証情報を得られないと AWS へ書き込む前に止まり、渡したプロファイルとリージョンを入れたこのコマンドを示す
7. App を 3 つ用意する。`pecot-security-alerts`・`pecot-dependabot-prs` は、それぞれ秘密鍵をもう 1 本作り、ダウンロードする。Actions の鍵とは別に失効できる
   - security-alerts の App（変数 `PECOT_SECURITY_ALERTS_APP_CLIENT_ID`）
   - dependabot-prs の App（変数 `PECOT_DEPENDABOT_PRS_APP_CLIENT_ID`）
   - scheduler の App は、次の「scheduler の App の作り方」で新しく作り、秘密鍵を 1 本作る
8. `deploy.sh` を打つ。`--put-secrets` は App ごとに付け、1 回の実行にいくつでも付けられる
   - `--profile` を省くと、既定のプロファイル（`claude-agent`）で打つ。人のログインで打つときは `--profile pecot` を付ける

   ```bash
   openssl rand -hex 32   # security-alerts の webhook の secret。控えておく
   openssl rand -hex 32   # dependabot-prs の webhook の secret。上と別の値にする
   .github/board-sync/deploy.sh \
     --security-alerts-installation-id <id> --dependabot-prs-installation-id <id> \
     --scheduler-installation-id <id> --scheduler-client-id <Client ID> \
     --put-secrets security-alerts <security-alerts の鍵のファイル> \
     --put-secrets dependabot-prs <dependabot-prs の鍵のファイル> \
     --put-secrets scheduler <scheduler の鍵のファイル>
   ```

   - installation id は、org の Settings → GitHub Apps → Configure の URL の末尾の数字である。スタックに前回の値が無い間は、3 つとも要る
   - scheduler の Client ID は Actions の変数に置かないので、初回は `--scheduler-client-id` で渡す。2 回目以降は省くと前回の値を使う
   - webhook の secret は、security-alerts と dependabot-prs の分を、標準入力から順に求められる。画面には出ない。scheduler は webhook を受けないので、求められない
   - 終わりに表示される 2 つの Webhook URL（`<function URL>security-alerts`・`<function URL>dependabot-prs`）を控える
   - ダウンロードした 3 つの鍵のファイルを消す
9. security-alerts の App の設定で次を行う
   - Repository permissions の Actions を Read and write にする
   - Webhook を Active にし、URL に `<function URL>security-alerts`、secret に手順 8 の security-alerts の値を入れる
   - Subscribe to events で Dependabot alert・Code scanning alert・Secret scanning alert を選ぶ
10. dependabot-prs の App の設定で次を行う
    - Repository permissions の Actions を Read and write にする
    - Webhook を Active にし、URL に `<function URL>dependabot-prs`、secret に手順 8 の dependabot-prs の値を入れる
    - Subscribe to events で Pull request・Workflow run を選ぶ
11. org の 3 つの App の installation で、権限の追加を承認する
12. `pecot-board-sync.yml` が使う token を用意する。関数の App とは別の App `pecot-board-sync` を使う
    - 権限は、組織の Projects の Read and write と、リポの Issues・Pull requests・Contents の Read-only。Webhook は Active にしない
    - App をこのリポに入れる
    - 変数 `PECOT_BOARD_SYNC_APP_CLIENT_ID` に Client ID を置く
    - secret `PECOT_BOARD_SYNC_APP_PRIVATE_KEY` に秘密鍵を置く
    - 変数が空の間は、workflow の実行が `skipped` で終わる

2 回目以降は、installation id と `--scheduler-client-id` を省くと CloudFormation の前回の値を使う。
`--security-alerts-client-id`・`--dependabot-prs-client-id`・`--repository-id` は、省くと `gh` で読む。

### scheduler の App の作り方

org の Settings → Developer settings → GitHub Apps → New GitHub App で、次のとおり作る。

1. GitHub App name を `pecot-scheduler` にする。Homepage URL は、このリポの URL でよい
2. Webhook の Active を外す。URL と secret は入れない。scheduler は webhook を受けない
3. Repository permissions は、Actions を Read and write にする。ほかは、すべて No access のままにする
4. 「Where can this GitHub App be installed」は「Only on this account」にする
5. Create GitHub App を押す。出来上がった画面の Client ID を控える（手順 8 の `--scheduler-client-id`）
6. 同じ画面の Private keys で Generate a private key を押し、鍵のファイルをダウンロードする（手順 8 の `--put-secrets scheduler`）
7. 左の Install App で org を選び、Only select repositories で `pecotcraft/pecot` だけを選んで Install する
8. インストール後の URL（`.../settings/installations/<数字>`）の末尾の数字が、installation id である。手順 8 の `--scheduler-installation-id` に渡す

## エージェントの権限

このリポで Claude Code を起動すると、AWS 公式のプラグイン `aws-core` が有効になる（`.claude/settings.json`）。
プラグインが入っていない環境では、このリポで次を 1 回打ち、Claude Code を起動し直す。

```bash
claude plugin install aws-core@claude-plugins-official --scope project
git checkout .claude/settings.json   # install が整形し直すため、元の形に戻す
```

プラグインの MCP サーバは、既定のプロファイルの認証情報で AWS を呼ぶ。
既定のプロファイルを、権限を絞った IAM ロール `claude-agent` にする。人のログイン（`pecot`）の全権限を、エージェントに渡さない。

- 読み取りは `ReadOnlyAccess` で、アカウント全体を読める
- 書き込みは `pecot-board-sync` のスタック・関数・ロール・Scheduler・ロググループと、`/pecot/board-sync/*` の SSM に限る
- エージェントが作る・変えるロールには、権限の境界 `pecot-board-sync-boundary` を必ず付けさせる
  - 境界の中身は、関数のロールと Scheduler のロールが使う権限だけである（`agent-role-boundary.json`）
  - 境界を外す操作と、境界のポリシーを書き換える操作は拒否する
  - そのため、エージェントがロールを作って引き受けても、境界の外の権限は得られない
- エージェント本人は、SSM と Secrets Manager の secret を API で読めない
  - ただし、関数のコードを差し替えるか、関数のロールを引き受ければ、関数を通して鍵に届く。エージェントにデプロイを任せる以上、この余地は残る
- `kms:Decrypt` は拒否するが、Lambda を通す復号だけは拒否しない
  - Lambda は、今の環境変数を呼び出し元の権限で復号できないと、設定の更新を成功で返したまま、環境変数を書き換えない
  - そのため、エージェントは関数の環境変数を読める。環境変数に secret は置かない。置くのは Client ID・installation id・SSM の名前・workflow のファイル名だけである
- `deploy.sh` は、スタックの更新の後に関数の環境変数を読み、テンプレートの名前がそろっていることを確かめる
  - 読めないか、足りない名前があれば、失敗で止まる。`claude-agent` のポリシーが古いときは、下の `put-role-policy` で入れ直す

境界とロールは、人のログイン（`pecot`）で次のとおり作る。`<ACCOUNT_ID>` には、プロジェクトのアカウントの ID を入れる。
境界は、スタックの外で人が作る。エージェントには、境界を書き換えさせない。

```bash
A=<ACCOUNT_ID>; R=ap-southeast-2; D=.github/board-sync
sed "s/<ACCOUNT_ID>/$A/g" $D/agent-role-trust.json > trust.json
sed "s/<ACCOUNT_ID>/$A/g; s/<REGION>/$R/g" $D/agent-role-boundary.json > boundary.json
sed "s/<ACCOUNT_ID>/$A/g; s/<REGION>/$R/g" $D/agent-role-policy.json > policy.json
aws iam create-policy --profile pecot --policy-name pecot-board-sync-boundary \
  --policy-document file://boundary.json
aws iam create-role --profile pecot --role-name claude-agent \
  --assume-role-policy-document file://trust.json
aws iam attach-role-policy --profile pecot --role-name claude-agent \
  --policy-arn arn:aws:iam::aws:policy/ReadOnlyAccess
aws iam put-role-policy --profile pecot --role-name claude-agent \
  --policy-name board-sync-deploy --policy-document file://policy.json
rm trust.json boundary.json policy.json
```

既定のプロファイルは、次で `claude-agent` にする。

```bash
aws configure set role_arn arn:aws:iam::<ACCOUNT_ID>:role/claude-agent --profile default
aws configure set source_profile pecot --profile default
aws configure set role_session_name claude-code --profile default
aws configure set region ap-southeast-2 --profile default
aws sts get-caller-identity   # Arn が assumed-role/claude-agent/ で始まれば正しい
```

`~/.aws` は devcontainer のボリュームに置いている。devcontainer を作り直しても、プロファイルとログインは残る。

## 鍵の入れ替え

App ごとに行う。

1. App の設定で新しい秘密鍵を作る
2. `deploy.sh --put-secrets <security-alerts|dependabot-prs|scheduler> <新しい鍵のファイル>` で SSM に入れる。webhook を受ける App は、webhook の secret も同じ値を入れ直す（scheduler は求められない）
3. `deploy.sh --rotate` を打つ。温まった実行環境が入れ替わり、新しい鍵を読む
4. 古い鍵を App の設定で失効させる
5. 新しい鍵のファイルを消す

## 鍵が漏れたとき

Lambda の鍵を持つ者は、その App の全権限の token を発行できる。影響は App ごとに違う。

- security-alerts の App の鍵: 同じ権限で、security alert の読み取りと Tracker の更新ができる
- dependabot-prs の App の鍵: 同じ権限で、PR の読み取りと Tracker の更新ができる
- scheduler の App の鍵: Actions の write だけなので、4 つの workflow の dispatch ができる

漏れたと分かったら、すぐに App の設定でその鍵を失効させる。
そのあと、上の「鍵の入れ替え」で新しい鍵を入れる。
webhook の secret が漏れたときは、その App の設定で secret を作り直し、`--put-secrets` で SSM にも入れ直す。
ほかの App は、secret を共有していないので影響を受けない。scheduler の App は webhook の secret を持たない。

## 配送の失敗の見方

GitHub は、失敗した配送を自動で再送しない。

1. 該当する App の設定の Advanced → Recent Deliveries で、失敗した配送を探す
2. 3 日以内なら Redeliver する
3. 関数のログ（CloudWatch Logs の `/aws/lambda/pecot-board-sync`）を見る
   - 呼び出し元（`url` / `scheduler`）、App、イベント、action、番号、run の id だけが残る。Scheduler の行には workflow のファイル名も残る
   - 失敗した行には、失敗した段（`secrets` / `token` / `dispatch`）と HTTP の番号が残る
4. 予約を超えた配送には、function URL が 429 を返す。alert が一度にまとめて作られると起こる

Redeliver が間に合わなくても、Scheduler が最大 1 時間で拾う。
Scheduler の起動は、ログの呼び出し元が `scheduler` の行で確かめる。
Scheduler の起動で dispatch に失敗すると、関数は例外で終わり、Lambda の `Errors` に数えられる。
workflow のファイル名の環境変数が無い行は起こさず、段が `config` の失敗として残す。足りない環境変数の名前は、行の `workflowEnv` に出る。

## 同時実行の上限

新しいアカウントは同時実行の上限が小さく、予約を置けないことがある。
その間、`deploy.sh` は警告を出す。
上限が上がったら、`deploy.sh` を打ち直すと予約が置かれる。
