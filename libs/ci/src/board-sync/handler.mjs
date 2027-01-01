// 2 つの GitHub App の webhook と EventBridge Scheduler のメッセージを、SQS の FIFO キューから 1 件ずつ受け、workflow を起動する。
// 依存は標準の crypto と fetch、package-board-sync.sh がデプロイパッケージに含める SSM と SQS の SDK だけ。
import { createHmac, createPrivateKey, sign, timingSafeEqual } from "node:crypto";

const ALERT_EVENTS = new Set(["dependabot_alert", "code_scanning_alert", "secret_scanning_alert"]);
const DEPENDABOT_PR_ACTIONS = new Set([
  "opened",
  "reopened",
  "closed",
  "synchronize",
  "enqueued",
  "dequeued",
  "auto_merge_enabled",
  "auto_merge_disabled",
]);
const DEPENDABOT_LOGIN = "dependabot[bot]";
// path を持つ役割だけが webhook を受ける。scheduler は path も webhook の secret も持たない。
const APPS = {
  "security-alerts": { path: "/security-alerts", prefix: "PECOT_SECURITY_ALERTS_" },
  "dependabot-prs": { path: "/dependabot-prs", prefix: "PECOT_DEPENDABOT_PRS_" },
  scheduler: { path: null, prefix: "PECOT_SCHEDULER_" },
};
const APP_BY_PATH = new Map(
  Object.entries(APPS)
    .filter(([, app]) => app.path)
    .map(([name, app]) => [app.path, name]),
);
// Scheduler が起こす workflow。dispatch にはすべて scheduler の App を使う。
const SCHEDULED = [
  { app: "scheduler", workflowEnv: "PECOT_SECURITY_ALERTS_WORKFLOW_FILE" },
  { app: "scheduler", workflowEnv: "PECOT_DEPENDABOT_PRS_WORKFLOW_FILE" },
  { app: "scheduler", workflowEnv: "PECOT_BOARD_SYNC_WORKFLOW_FILE" },
  { app: "scheduler", workflowEnv: "PECOT_ISSUE_SURFACE_DRIFT_WORKFLOW_FILE" },
];
const SCHEDULER_SOURCE = "pecot-scheduler";
const WEBHOOK_SOURCE = "github-webhook";
// template.yaml の Schedule と同じ値。1 つのグループのメッセージは、前の処理が完了するまで配信されない。
const MESSAGE_GROUP_ID = "pecot-board-sync";
const DEPENDABOT_EVENTS = new Set(["pull_request", "workflow_run"]);
const API_BASE = "https://api.github.com";
const FETCH_TIMEOUT_MS = 4000;
const SSM_TIMEOUT_MS = 3000;
const SSM_CONNECT_TIMEOUT_MS = 1000;
const SSM_MAX_ATTEMPTS = 2;
const SQS_TIMEOUT_MS = 2000;
const SQS_ATTEMPT_TIMEOUT_MS = 1000;
const SQS_MAX_ATTEMPTS = 2;
const TOKEN_MARGIN_MS = 60_000;
// GitHub の文書（Pause between mutative requests）が推奨する、書き込みの要求の間隔
const DISPATCH_INTERVAL_MS = 1000;
// GitHub の文書（Exceeding the rate limit）が推奨する、時間の指定が無いときの待機の時間
const DEFAULT_RATE_LIMIT_WAIT_SECONDS = 60;
// 可視性タイムアウトの上限は、受信から 12 時間。Lambda の実行の時間の分だけ短くする。
const MAX_VISIBILITY_SECONDS = 43_000;
const RATE_LIMIT_REASON = "rate-limit";
const REDELIVERED_REASON = "redelivered";
// GitHub の文書上、この 2 つの action では code_scanning_alert の ref が空になる。
const REF_LESS_ACTIONS = new Set(["closed_by_user", "reopened_by_user"]);

const respond = (statusCode, body) => ({ statusCode, body });

const base64url = (input) => Buffer.from(input).toString("base64url");

/** ヘッダの名前を小文字にそろえ、body は生の Buffer にして返す。 */
export function normalizeRequest(event) {
  const headers = {};
  for (const [name, value] of Object.entries(event?.headers ?? {})) {
    headers[name.toLowerCase()] = value;
  }
  const raw = event?.body ?? "";
  const body = event?.isBase64Encoded ? Buffer.from(raw, "base64") : Buffer.from(raw, "utf8");
  return { headers, body };
}

/** x-hub-signature-256 を、生の body の HMAC-SHA256 と比べる。長さが違えば比べずに false を返す。 */
export function verifySignature(secret, body, header) {
  if (typeof header !== "string" || header === "") return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(body).digest("hex")}`);
  const given = Buffer.from(header);
  if (given.length !== expected.length) return false;
  return timingSafeEqual(given, expected);
}

/** 配送が dispatch の対象かを決める。対象外なら理由を返す。 */
export function selectEvent(appName, eventName, payload, config) {
  if (eventName === "ping") return { dispatch: false, reason: "ping", status: 200 };
  const ignored = (reason) => ({ dispatch: false, reason, status: 202 });
  const events = appName === "security-alerts" ? ALERT_EVENTS : DEPENDABOT_EVENTS;
  if (!events.has(eventName)) return ignored("ignored-event");
  if (String(payload?.repository?.id) !== String(config.repositoryId)) {
    return ignored("ignored-repository");
  }
  if (appName === "security-alerts") {
    if (
      eventName === "code_scanning_alert" &&
      !REF_LESS_ACTIONS.has(payload?.action) &&
      payload?.ref !== `refs/heads/${config.dispatchRef}`
    ) {
      return ignored("ignored-ref");
    }
    return { dispatch: true };
  }
  if (eventName === "pull_request") {
    const pr = payload?.pull_request;
    if (pr?.user?.login !== DEPENDABOT_LOGIN) return ignored("ignored-author");
    if (pr?.head?.repo?.full_name !== config.repository) return ignored("ignored-head");
    if (!DEPENDABOT_PR_ACTIONS.has(payload?.action)) return ignored("ignored-action");
    return { dispatch: true };
  }
  if (payload?.action !== "completed") return ignored("ignored-action");
  if (!String(payload?.workflow_run?.head_branch ?? "").startsWith("dependabot/")) {
    return ignored("ignored-branch");
  }
  return { dispatch: true };
}

/** App の JWT（RS256）を作る。iss は Client ID。 */
export function createAppJwt(privateKey, clientId, nowMs) {
  const iat = Math.floor(nowMs / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(JSON.stringify({ iat: iat - 60, exp: iat + 540, iss: clientId }));
  const signature = sign("RSA-SHA256", Buffer.from(`${header}.${claims}`), privateKey);
  return `${header}.${claims}.${signature.toString("base64url")}`;
}

const githubHeaders = (authorization) => ({
  Accept: "application/vnd.github+json",
  Authorization: authorization,
  "Content-Type": "application/json",
  "User-Agent": "pecot-board-sync",
  "X-GitHub-Api-Version": "2022-11-28",
});

/** GitHub の文書（Exceeding the rate limit）が示す、レート制限のエラーかを判定する。 */
const isRateLimited = ({ status, headers }, body) =>
  status === 429 ||
  (status === 403 && (/rate limit/i.test(body) || headers.get("x-ratelimit-remaining") === "0"));

/** レート制限のエラーの後に待機する秒数を、GitHub の文書（Exceeding the rate limit）の順に決める。 */
export function rateLimitWaitSeconds(headers, nowMs) {
  const limit = (seconds) => Math.min(Math.max(Math.ceil(seconds), 0), MAX_VISIBILITY_SECONDS);
  const retryAfter = Number.parseInt(headers.get("retry-after") ?? "", 10);
  if (Number.isInteger(retryAfter)) return limit(retryAfter);
  const reset = Number.parseInt(headers.get("x-ratelimit-reset") ?? "", 10);
  if (headers.get("x-ratelimit-remaining") === "0" && Number.isInteger(reset)) {
    return limit(reset - nowMs / 1000);
  }
  return DEFAULT_RATE_LIMIT_WAIT_SECONDS;
}

/** 応答の本文は判定だけに使い、例外には入れない。 */
const requestError = async (message, response) => {
  const body = await response.text().catch(() => "");
  return Object.assign(new Error(`${message}: ${response.status}`), {
    status: response.status,
    rateLimited: isRateLimited(response, body),
    headers: response.headers,
  });
};

/** installation token を発行する。要求は対象リポと actions: write に絞る。 */
export async function requestInstallationToken({ fetchFn, jwt, installationId, repoName }) {
  const response = await fetchFn(`${API_BASE}/app/installations/${installationId}/access_tokens`, {
    method: "POST",
    headers: githubHeaders(`Bearer ${jwt}`),
    body: JSON.stringify({ repositories: [repoName], permissions: { actions: "write" } }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw await requestError("token request failed", response);
  const data = await response.json();
  return { token: data.token, expiresAtMs: Date.parse(data.expires_at) };
}

/** workflow_dispatch を要求する。成功なら run の id（無ければ null）を返す。 */
export async function dispatchWorkflow({ fetchFn, token, repository, workflowFile, ref }) {
  const response = await fetchFn(
    `${API_BASE}/repos/${repository}/actions/workflows/${workflowFile}/dispatches`,
    {
      method: "POST",
      headers: githubHeaders(`Bearer ${token}`),
      body: JSON.stringify({ ref, return_run_details: true }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    },
  );
  if (!response.ok) throw await requestError("dispatch failed", response);
  try {
    const data = await response.json();
    return data?.workflow_run_id ?? null;
  } catch {
    return null;
  }
}

/** SSM から App の鍵と、webhook を受ける役割なら webhook の secret を読む。SDK は、テストで差し替えるために引数でも受け取る。 */
export async function loadSecretsFromSsm(env, appName, sdk) {
  const { SSMClient, GetParametersCommand } = sdk ?? (await import("@aws-sdk/client-ssm"));
  const { prefix, path } = APPS[appName];
  const names = [env[`${prefix}SSM_PRIVATE_KEY_NAME`]];
  if (path) names.push(env[`${prefix}SSM_WEBHOOK_SECRET_NAME`]);
  const client = new SSMClient({
    requestHandler: { connectionTimeout: SSM_CONNECT_TIMEOUT_MS },
    maxAttempts: SSM_MAX_ATTEMPTS,
  });
  // SDK の requestTimeout は、既定では警告だけを出力し、応答の本文の受信も対象にしない。
  const result = await client.send(
    new GetParametersCommand({ Names: names, WithDecryption: true }),
    { abortSignal: AbortSignal.timeout(SSM_TIMEOUT_MS) },
  );
  const values = new Map((result.Parameters ?? []).map((p) => [p.Name, p.Value]));
  const privateKeyPem = values.get(names[0]);
  const webhookSecret = path ? values.get(names[1]) : undefined;
  if (!privateKeyPem || (path && !webhookSecret)) throw new Error("ssm parameters missing");
  return { privateKeyPem, webhookSecret };
}

/** SQS のキューへの操作を作る。SDK は最初の操作のときに import する。 */
function createQueue(env, sdk) {
  let client;
  const send = async (command, input) => {
    const sqs = sdk ?? (await import("@aws-sdk/client-sqs"));
    client ??= new sqs.SQSClient({
      requestHandler: {
        requestTimeout: SQS_ATTEMPT_TIMEOUT_MS,
        connectionTimeout: SQS_ATTEMPT_TIMEOUT_MS,
        throwOnRequestTimeout: true,
      },
      maxAttempts: SQS_MAX_ATTEMPTS,
    });
    await client.send(new sqs[command]({ QueueUrl: env.PECOT_BOARD_SYNC_QUEUE_URL, ...input }), {
      abortSignal: AbortSignal.timeout(SQS_TIMEOUT_MS),
    });
  };
  return {
    store: (message, deduplicationId) =>
      send("SendMessageCommand", {
        MessageBody: JSON.stringify(message),
        MessageGroupId: MESSAGE_GROUP_ID,
        MessageDeduplicationId: deduplicationId,
      }),
    hide: (receiptHandle, seconds) =>
      send("ChangeMessageVisibilityCommand", {
        ReceiptHandle: receiptHandle,
        VisibilityTimeout: seconds,
      }),
  };
}

/** ログに出す失敗の情報は stage と数値の status だけにする。message は出さない。 */
const failureFields = (stage, error) => {
  const status = error?.status ?? error?.$metadata?.httpStatusCode;
  return Number.isInteger(status) ? { stage, status } : { stage };
};

const dispatchErrorFields = (error) => ({
  result: "dispatch-error",
  ...failureFields(error?.stage ?? "dispatch", error),
  ...(error?.rateLimited ? { reason: RATE_LIMIT_REASON } : {}),
});

const withStage = async (stage, work) => {
  try {
    return await work();
  } catch (error) {
    if (error && typeof error === "object" && !error.stage) error.stage = stage;
    throw error;
  }
};

const readConfig = (env, appName) => {
  const { prefix } = APPS[appName];
  return {
    clientId: env[`${prefix}APP_CLIENT_ID`],
    installationId: env[`${prefix}APP_INSTALLATION_ID`],
    workflowFile: env[`${prefix}WORKFLOW_FILE`],
    repositoryId: env.GITHUB_REPOSITORY_ID,
    repository: env.GITHUB_REPOSITORY,
    dispatchRef: env.DISPATCH_REF,
  };
};

const scheduledWorkflows = (env) =>
  SCHEDULED.map(({ app, workflowEnv }) => ({ app, workflowEnv, workflow: env[workflowEnv] }));

const parseMessage = (body) => {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
};

/** 依存（fetch・時刻・待機・SSM の読み出し・SQS の SDK・環境変数・ログ）を差し替えられる handler を作る。 */
export function createHandler(deps = {}) {
  const fetchFn = deps.fetch ?? globalThis.fetch;
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const env = deps.env ?? process.env;
  const loadSecrets = deps.loadSecrets ?? loadSecretsFromSsm;
  const log = deps.log ?? ((entry) => console.log(JSON.stringify(entry)));

  const queue = createQueue(env, deps.sqs);

  // App ごとに、コールドスタートで 1 回だけ鍵を読む。失敗は持ち越さない。
  const secretsPromises = new Map();
  const cachedTokens = new Map();

  const getSecrets = (appName) => {
    if (!secretsPromises.has(appName)) {
      const promise = loadSecrets(env, appName)
        .then(({ privateKeyPem, webhookSecret }) => ({
          privateKey: createPrivateKey(privateKeyPem),
          webhookSecret,
        }))
        .catch((error) => {
          secretsPromises.delete(appName);
          throw error;
        });
      secretsPromises.set(appName, promise);
    }
    return secretsPromises.get(appName);
  };

  const getInstallationToken = async (appName, config, privateKey) => {
    const nowMs = now();
    const cached = cachedTokens.get(appName);
    if (cached && nowMs < cached.expiresAtMs - TOKEN_MARGIN_MS) return cached.token;
    const fresh = await requestInstallationToken({
      fetchFn,
      jwt: createAppJwt(privateKey, config.clientId, nowMs),
      installationId: config.installationId,
      repoName: config.repository.split("/")[1],
    });
    cachedTokens.set(appName, fresh);
    return fresh.token;
  };

  const dispatchFor = async (appName, secrets, workflowFile) => {
    const config = readConfig(env, appName);
    const send = async () => {
      const token = await withStage("token", () =>
        getInstallationToken(appName, config, secrets.privateKey),
      );
      try {
        return await withStage("dispatch", () =>
          dispatchWorkflow({
            fetchFn,
            token,
            repository: config.repository,
            workflowFile: workflowFile ?? config.workflowFile,
            ref: config.dispatchRef,
          }),
        );
      } catch (error) {
        if (error?.status === 401) cachedTokens.delete(appName);
        throw error;
      }
    };
    try {
      return await send();
    } catch (error) {
      // 失効した token の 401 は、1 回だけやり直す。
      if (error?.stage !== "dispatch" || error.status !== 401) throw error;
      return send();
    }
  };

  // 起動に失敗したら、最後の失敗を返す。レート制限のエラーの後は、残りの要求を送信しない。
  const runScheduled = async () => {
    let failure;
    for (const { app, workflowEnv, workflow } of scheduledWorkflows(env)) {
      const base = { via: "scheduler", app, ...(workflow ? { workflow } : { workflowEnv }) };
      if (failure?.rateLimited) {
        log({ ...base, result: "skipped", reason: RATE_LIMIT_REASON });
        continue;
      }
      try {
        // 空のまま進めると、dispatchFor が App の既定の workflow を起こす。
        if (!workflow) {
          throw Object.assign(new Error(`${workflowEnv} is not set`), { stage: "config" });
        }
        const secrets = await withStage("secrets", () => getSecrets(app));
        const runId = await dispatchFor(app, secrets, workflow);
        log({ ...base, run: runId, result: "dispatched" });
      } catch (error) {
        failure = error;
        log({ ...base, ...dispatchErrorFields(error) });
      }
      if (!failure?.rateLimited) await sleep(DISPATCH_INTERVAL_MS);
    }
    return failure;
  };

  const runWebhook = async ({ app, event, action, alert, delivery }) => {
    const { workflowFile: workflow } = readConfig(env, app);
    const base = { via: "webhook", app, event, action, alert, delivery, workflow };
    let failure;
    try {
      const secrets = await withStage("secrets", () => getSecrets(app));
      const runId = await dispatchFor(app, secrets);
      log({ ...base, run: runId, result: "dispatched" });
    } catch (error) {
      failure = error;
      log({ ...base, ...dispatchErrorFields(error) });
    }
    if (!failure?.rateLimited) await sleep(DISPATCH_INTERVAL_MS);
    return failure;
  };

  // 起動に失敗したメッセージは、待機の時間だけ後に再び配信される。その間、後のメッセージは配信されない。
  const handleMessage = async ({ body, receiptHandle, attributes }) => {
    const message = parseMessage(body);
    const isScheduled = message?.source === SCHEDULER_SOURCE;
    if (!isScheduled && (message?.source !== WEBHOOK_SOURCE || !Object.hasOwn(APPS, message.app))) {
      log({ via: "queue", result: "unsupported-message" });
      return;
    }
    if (Number(attributes?.ApproximateReceiveCount) > 1) {
      // 前の配信で起動したワークフローも含む。起動の結果は、前の配信のログにある。
      const unsentWorkflows = isScheduled
        ? scheduledWorkflows(env).map(({ workflow, workflowEnv }) => workflow ?? workflowEnv)
        : [readConfig(env, message.app).workflowFile];
      log({ via: "queue", unsentWorkflows, result: "not-retried", reason: REDELIVERED_REASON });
      return;
    }
    const failure = await (isScheduled ? runScheduled() : runWebhook(message));
    if (!failure) return;
    const seconds = failure.rateLimited ? rateLimitWaitSeconds(failure.headers, now()) : 0;
    try {
      await queue.hide(receiptHandle, seconds);
    } catch (error) {
      log({ via: "queue", result: "visibility-error", ...failureFields("visibility", error) });
    }
    throw new Error("dispatch failed");
  };

  const handleWebhook = async (event) => {
    const http = event.requestContext.http;
    const appName = http.method === "POST" ? APP_BY_PATH.get(event.rawPath) : undefined;
    if (!appName) {
      log({ via: "url", result: "not-found" });
      return respond(404, "not found");
    }
    const { headers, body } = normalizeRequest(event);
    const eventName = headers["x-github-event"];
    const base = { via: "url", app: appName, event: eventName };

    let secrets;
    try {
      secrets = await getSecrets(appName);
    } catch (error) {
      log({ ...base, result: "secrets-error", ...failureFields("secrets", error) });
      return respond(500, "internal error");
    }

    if (!verifySignature(secrets.webhookSecret, body, headers["x-hub-signature-256"])) {
      log({ ...base, result: "bad-signature" });
      return respond(401, "invalid signature");
    }

    let payload;
    try {
      payload = JSON.parse(body.toString("utf8"));
    } catch {
      log({ ...base, result: "bad-json" });
      return respond(400, "invalid json");
    }

    const action = payload?.action;
    const alert = payload?.alert?.number;
    const selected = selectEvent(appName, eventName, payload, readConfig(env, appName));
    if (!selected.dispatch) {
      log({ ...base, action, alert, result: selected.reason });
      return respond(selected.status, selected.reason);
    }

    const delivery = headers["x-github-delivery"];
    const fields = { app: appName, event: eventName, action, alert, delivery };
    try {
      await queue.store({ source: WEBHOOK_SOURCE, ...fields }, delivery);
    } catch (error) {
      log({ via: "url", ...fields, result: "enqueue-error", ...failureFields("enqueue", error) });
      return respond(502, "enqueue failed");
    }
    log({ via: "url", ...fields, result: "queued" });
    return respond(202, "queued");
  };

  return async (event) => {
    if (event?.requestContext?.http) return handleWebhook(event);
    if (event?.Records?.[0]?.eventSource === "aws:sqs") {
      // template.yaml の BatchSize が 1 なので、メッセージは 1 件だけ届く。
      await handleMessage(event.Records[0]);
      return respond(200, "processed");
    }
    log({ result: "unsupported-event" });
    return respond(400, "unsupported event");
  };
}

export const handler = createHandler();
