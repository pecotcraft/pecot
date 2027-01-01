import assert from "node:assert/strict";
import { createHmac, createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { test } from "node:test";

import {
  createAppJwt,
  createHandler,
  loadSecretsFromSsm,
  normalizeRequest,
  verifySignature,
} from "../../src/board-sync/handler.mjs";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs1", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
const SECRET = "test-webhook-secret";
const DEP_SECRET = "test-dependabot-secret";
const SECRETS = { "security-alerts": SECRET, scheduler: undefined, "dependabot-prs": DEP_SECRET };
const ENV = {
  GITHUB_REPOSITORY_ID: "4242",
  GITHUB_REPOSITORY: "pecotcraft/pecot",
  DISPATCH_REF: "main",
  PECOT_SECURITY_ALERTS_APP_CLIENT_ID: "Iv1.client",
  PECOT_SECURITY_ALERTS_APP_INSTALLATION_ID: "777",
  PECOT_SECURITY_ALERTS_WORKFLOW_FILE: "security-alerts.yml",
  PECOT_SCHEDULER_APP_CLIENT_ID: "Iv1.schedclient",
  PECOT_SCHEDULER_APP_INSTALLATION_ID: "999",
  PECOT_DEPENDABOT_PRS_APP_CLIENT_ID: "Iv1.depclient",
  PECOT_DEPENDABOT_PRS_APP_INSTALLATION_ID: "888",
  PECOT_DEPENDABOT_PRS_WORKFLOW_FILE: "dependabot-prs.yml",
  PECOT_BOARD_SYNC_WORKFLOW_FILE: "pecot-board-sync.yml",
  PECOT_ISSUE_SURFACE_DRIFT_WORKFLOW_FILE: "issue-surface-drift.yml",
};
const SECURITY_WORKFLOW_URL =
  "https://api.github.com/repos/pecotcraft/pecot/actions/workflows/security-alerts.yml/dispatches";
const DEPENDABOT_WORKFLOW_URL =
  "https://api.github.com/repos/pecotcraft/pecot/actions/workflows/dependabot-prs.yml/dispatches";
const BOARD_SYNC_WORKFLOW_URL =
  "https://api.github.com/repos/pecotcraft/pecot/actions/workflows/pecot-board-sync.yml/dispatches";
const ISSUE_SURFACE_WORKFLOW_URL =
  "https://api.github.com/repos/pecotcraft/pecot/actions/workflows/issue-surface-drift.yml/dispatches";
const RUN_IDS = {
  "security-alerts.yml": 9001,
  "dependabot-prs.yml": 9002,
  "pecot-board-sync.yml": 9003,
  "issue-surface-drift.yml": 9004,
};
const SCHEDULER_EVENT = { source: "pecot-scheduler" };
const NOW = Date.parse("2026-11-09T00:00:00Z");

const sign = (body, secret = SECRET) =>
  `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

const jsonResponse = (status, data, headers) => Response.json(data, { status, headers });

/** fetch の呼び出しを記録し、URL に応じた応答を返す。 */
function makeDeps({
  dispatchStatus = 200,
  tokenStatus = 201,
  now = () => NOW,
  failWorkflow = null,
  failSecretsFor = null,
} = {}) {
  const calls = [];
  const logs = [];
  const secretsLoads = [];
  const fetchFn = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith("/access_tokens")) {
      return jsonResponse(tokenStatus, {
        token: "ghs_secret_token",
        expires_at: new Date(now() + 3600_000).toISOString(),
      });
    }
    const status = failWorkflow && url.includes(failWorkflow) ? 500 : dispatchStatus;
    return jsonResponse(status, { workflow_run_id: RUN_IDS[url.split("/").at(-2)] });
  };
  const deps = {
    fetch: fetchFn,
    now,
    env: ENV,
    log: (entry) => logs.push(entry),
    loadSecrets: async (_env, appName) => {
      secretsLoads.push(appName);
      if (appName === failSecretsFor) throw new Error("ssm unset");
      return { privateKeyPem: privateKey, webhookSecret: SECRETS[appName] };
    },
  };
  return { deps, calls, logs, secretsLoads };
}

function makeEvent(
  eventName,
  payload,
  { signature, base64 = false, path = "/security-alerts", method = "POST", secret } = {},
) {
  const raw = JSON.stringify(payload);
  const key = secret ?? (path === "/dependabot-prs" ? DEP_SECRET : SECRET);
  const headers = { "X-GitHub-Event": eventName, "X-Hub-Signature-256": signature ?? sign(raw, key) };
  return {
    rawPath: path,
    requestContext: { http: { method } },
    headers,
    body: base64 ? Buffer.from(raw).toString("base64") : raw,
    isBase64Encoded: base64,
  };
}

const alertPayload = (extra = {}) => ({
  action: "created",
  alert: { number: 12 },
  repository: { id: 4242 },
  ...extra,
});

const dispatchCalls = (calls) => calls.filter((c) => c.url.endsWith("/dispatches"));

test("署名が一致し dependabot_alert なら dispatch して 202 を返す", async () => {
  const { deps, calls } = makeDeps();
  const res = await createHandler(deps)(makeEvent("dependabot_alert", alertPayload()));
  assert.equal(res.statusCode, 202);
  const [dispatch] = dispatchCalls(calls);
  assert.equal(dispatch.url, SECURITY_WORKFLOW_URL);
  assert.deepEqual(JSON.parse(dispatch.init.body), { ref: "main", return_run_details: true });
  assert.equal(dispatch.init.method, "POST");
  assert.equal(dispatch.init.headers.Authorization, "Bearer ghs_secret_token");
  assert.equal(dispatch.init.headers.Accept, "application/vnd.github+json");
  assert.equal(dispatch.init.headers["X-GitHub-Api-Version"], "2022-11-28");
  assert.equal(dispatch.init.headers["User-Agent"], "pecot-board-sync");
});

test("secret_scanning_alert も dispatch する", async () => {
  const { deps, calls } = makeDeps();
  const res = await createHandler(deps)(makeEvent("secret_scanning_alert", alertPayload()));
  assert.equal(res.statusCode, 202);
  assert.equal(dispatchCalls(calls).length, 1);
});

test("main の code_scanning_alert は dispatch し、main 以外の ref は何もしない", async () => {
  const main = makeDeps();
  const ok = await createHandler(main.deps)(
    makeEvent("code_scanning_alert", alertPayload({ ref: "refs/heads/main" })),
  );
  assert.equal(ok.statusCode, 202);
  assert.equal(dispatchCalls(main.calls).length, 1);

  const other = makeDeps();
  const skipped = await createHandler(other.deps)(
    makeEvent("code_scanning_alert", alertPayload({ ref: "refs/pull/5/merge" })),
  );
  assert.equal(skipped.statusCode, 202);
  assert.equal(other.calls.length, 0);
});

test("署名の不一致は 401 で、何も呼ばない", async () => {
  const { deps, calls } = makeDeps();
  const event = makeEvent("dependabot_alert", alertPayload(), { signature: sign("x", "wrong") });
  const res = await createHandler(deps)(event);
  assert.equal(res.statusCode, 401);
  assert.equal(calls.length, 0);
});

test("署名ヘッダの欠落は 401", async () => {
  const { deps, calls } = makeDeps();
  const event = makeEvent("dependabot_alert", alertPayload());
  delete event.headers["X-Hub-Signature-256"];
  const res = await createHandler(deps)(event);
  assert.equal(res.statusCode, 401);
  assert.equal(calls.length, 0);
});

test("署名の長さが違っても 401 で、例外にならない", async () => {
  const { deps } = makeDeps();
  const event = makeEvent("dependabot_alert", alertPayload(), { signature: "sha256=abcd" });
  const res = await createHandler(deps)(event);
  assert.equal(res.statusCode, 401);
});

test("verifySignature は一致だけを true にする", () => {
  const body = Buffer.from("hello");
  assert.equal(verifySignature(SECRET, body, sign("hello")), true);
  assert.equal(verifySignature(SECRET, body, sign("hellp")), false);
  assert.equal(verifySignature(SECRET, body, undefined), false);
  assert.equal(verifySignature(SECRET, body, ""), false);
});

test("ヘッダの名前の大文字小文字を問わない", async () => {
  const { deps, calls } = makeDeps();
  const raw = JSON.stringify(alertPayload());
  const res = await createHandler(deps)({
    rawPath: "/security-alerts",
    requestContext: { http: { method: "POST" } },
    headers: { "x-github-event": "dependabot_alert", "x-hub-signature-256": sign(raw) },
    body: raw,
  });
  assert.equal(res.statusCode, 202);
  assert.equal(dispatchCalls(calls).length, 1);
});

test("base64 で届いた body も、生の body で署名を確かめる", async () => {
  const { deps, calls } = makeDeps();
  const res = await createHandler(deps)(
    makeEvent("dependabot_alert", alertPayload(), { base64: true }),
  );
  assert.equal(res.statusCode, 202);
  assert.equal(dispatchCalls(calls).length, 1);
  const { body } = normalizeRequest(makeEvent("ping", { a: "あ" }, { base64: true }));
  assert.equal(body.toString("utf8"), JSON.stringify({ a: "あ" }));
});

test("ping は 200 を返し、dispatch しない", async () => {
  const { deps, calls } = makeDeps();
  const res = await createHandler(deps)(makeEvent("ping", { zen: "ok" }));
  assert.equal(res.statusCode, 200);
  assert.equal(calls.length, 0);
});

test("対象外のイベントは 202 で何もしない", async () => {
  const { deps, calls } = makeDeps();
  const res = await createHandler(deps)(makeEvent("push", alertPayload()));
  assert.equal(res.statusCode, 202);
  assert.equal(calls.length, 0);
});

test("対象外のリポは 202 で何もしない", async () => {
  const { deps, calls } = makeDeps();
  const res = await createHandler(deps)(
    makeEvent("dependabot_alert", alertPayload({ repository: { id: 1 } })),
  );
  assert.equal(res.statusCode, 202);
  assert.equal(calls.length, 0);
});

test("token の要求は repositories と permissions で絞られ、JWT は公開鍵で検証できる", async () => {
  const { deps, calls } = makeDeps();
  await createHandler(deps)(makeEvent("dependabot_alert", alertPayload()));
  const [tokenCall] = calls;
  assert.equal(tokenCall.url, "https://api.github.com/app/installations/777/access_tokens");
  assert.deepEqual(JSON.parse(tokenCall.init.body), {
    repositories: ["pecot"],
    permissions: { actions: "write" },
  });
  assert.equal(tokenCall.init.headers["User-Agent"], "pecot-board-sync");

  const jwt = tokenCall.init.headers.Authorization.replace("Bearer ", "");
  const [h, c, s] = jwt.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url")), { alg: "RS256", typ: "JWT" });
  const claims = JSON.parse(Buffer.from(c, "base64url"));
  assert.equal(claims.iss, "Iv1.client");
  assert.ok(claims.exp - claims.iat <= 600);
  assert.equal(
    verify("RSA-SHA256", Buffer.from(`${h}.${c}`), createPublicKey(publicKey), Buffer.from(s, "base64url")),
    true,
  );
});

test("createAppJwt は iat を 60 秒戻し、exp を 10 分以内にする", () => {
  const jwt = createAppJwt(privateKey, "cid", NOW);
  const claims = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url"));
  assert.equal(claims.iat, NOW / 1000 - 60);
  assert.equal(claims.exp, NOW / 1000 + 540);
});

test("token は expires_at の 1 分前まで使い回し、その後は取り直す", async () => {
  let t = NOW;
  const { deps, calls } = makeDeps({ now: () => t });
  const handler = createHandler(deps);
  const tokenRequests = () => calls.filter((c) => c.url.endsWith("/access_tokens")).length;

  await handler(makeEvent("dependabot_alert", alertPayload()));
  t = NOW + 3000_000;
  await handler(makeEvent("dependabot_alert", alertPayload()));
  assert.equal(tokenRequests(), 1);

  t = NOW + 3600_000 - 30_000;
  await handler(makeEvent("dependabot_alert", alertPayload()));
  assert.equal(tokenRequests(), 2);
});

test("SSM の読み出しは App ごとにコールドスタートで 1 回だけ", async () => {
  const { deps, secretsLoads } = makeDeps();
  const handler = createHandler(deps);
  await handler(makeEvent("ping", {}));
  await handler(makeEvent("ping", {}));
  assert.deepEqual(secretsLoads, ["security-alerts"]);
  await handler(makeEvent("ping", {}, { path: "/dependabot-prs" }));
  await handler(makeEvent("ping", {}, { path: "/dependabot-prs" }));
  assert.deepEqual(secretsLoads, ["security-alerts", "dependabot-prs"]);
});

test("token の発行が失敗したら 502 で、dispatch しない", async () => {
  const { deps, calls } = makeDeps({ tokenStatus: 401 });
  const res = await createHandler(deps)(makeEvent("dependabot_alert", alertPayload()));
  assert.equal(res.statusCode, 502);
  assert.equal(dispatchCalls(calls).length, 0);
});

test("ログは 1 行の項目だけで、payload と token を含まない", async () => {
  const { deps, logs } = makeDeps();
  const payload = alertPayload({ alert: { number: 12, secret_leak: "SENSITIVE-VALUE" } });
  await createHandler(deps)(makeEvent("dependabot_alert", payload));
  assert.deepEqual(logs, [
    {
      via: "url",
      app: "security-alerts",
      event: "dependabot_alert",
      action: "created",
      alert: 12,
      run: 9001,
      result: "dispatched",
    },
  ]);
  const text = JSON.stringify(logs);
  assert.ok(!text.includes("SENSITIVE-VALUE"));
  assert.ok(!text.includes("ghs_secret_token"));
});

test("失敗時のログにも payload と token が出ない", async () => {
  const { deps, logs } = makeDeps({ dispatchStatus: 500 });
  const payload = alertPayload({ alert: { number: 3, note: "SENSITIVE-VALUE" } });
  await createHandler(deps)(makeEvent("dependabot_alert", payload));
  const text = JSON.stringify(logs);
  assert.ok(!text.includes("SENSITIVE-VALUE"));
  assert.ok(!text.includes("ghs_secret_token"));
});

const depPr = (extra = {}, prExtra = {}) => ({
  action: "opened",
  repository: { id: 4242 },
  pull_request: {
    user: { login: "dependabot[bot]" },
    head: { repo: { full_name: "pecotcraft/pecot" } },
    ...prExtra,
  },
  ...extra,
});
const depRun = (extra = {}, runExtra = {}) => ({
  action: "completed",
  repository: { id: 4242 },
  workflow_run: { head_branch: "dependabot/npm_and_yarn/foo-1.2.3", ...runExtra },
  ...extra,
});
const depEvent = (name, payload, opts = {}) =>
  makeEvent(name, payload, { path: "/dependabot-prs", ...opts });

test("未知の path・末尾の / ・POST 以外は、署名を確かめず 404", async () => {
  for (const opts of [
    { path: "/unknown" },
    { path: "/security-alerts/" },
    { path: "/" },
    { path: "/security-alerts", method: "GET" },
    { path: "/dependabot-prs", method: "PUT" },
  ]) {
    const { deps, calls, secretsLoads } = makeDeps();
    const res = await createHandler(deps)(makeEvent("dependabot_alert", alertPayload(), opts));
    assert.equal(res.statusCode, 404);
    assert.equal(calls.length, 0);
    assert.equal(secretsLoads.length, 0);
  }
});

test("dependabot の PR は dependabot-prs.yml を dependabot-prs の App で起こす", async () => {
  const { deps, calls, logs } = makeDeps();
  const res = await createHandler(deps)(depEvent("pull_request", depPr()));
  assert.equal(res.statusCode, 202);
  const [tokenCall] = calls;
  assert.equal(tokenCall.url, "https://api.github.com/app/installations/888/access_tokens");
  const claims = JSON.parse(
    Buffer.from(tokenCall.init.headers.Authorization.split(".")[1], "base64url"),
  );
  assert.equal(claims.iss, "Iv1.depclient");
  const [dispatch] = dispatchCalls(calls);
  assert.equal(dispatch.url, DEPENDABOT_WORKFLOW_URL);
  assert.deepEqual(JSON.parse(dispatch.init.body), { ref: "main", return_run_details: true });
  assert.equal(logs.at(-1).app, "dependabot-prs");
  assert.equal(logs.at(-1).via, "url");
  assert.equal(logs.at(-1).run, 9002);
});

test("対象の action はすべて dispatch する", async () => {
  for (const action of [
    "opened",
    "reopened",
    "closed",
    "synchronize",
    "enqueued",
    "dequeued",
    "auto_merge_enabled",
    "auto_merge_disabled",
  ]) {
    const { deps, calls } = makeDeps();
    const res = await createHandler(deps)(depEvent("pull_request", depPr({ action })));
    assert.equal(res.statusCode, 202, action);
    assert.equal(dispatchCalls(calls).length, 1, action);
  }
});

test("dependabot 以外の作者・対象外の action・fork の head の PR は 202 で何もしない", async () => {
  const cases = [
    depPr({}, { user: { login: "someone" } }),
    depPr({ action: "labeled" }),
    depPr({ action: "edited" }),
    depPr({}, { head: { repo: { full_name: "other/pecot" } } }),
    depPr({ repository: { id: 1 } }),
  ];
  for (const payload of cases) {
    const { deps, calls } = makeDeps();
    const res = await createHandler(deps)(depEvent("pull_request", payload));
    assert.equal(res.statusCode, 202);
    assert.equal(calls.length, 0);
  }
});

test("dependabot/ の branch の completed な workflow_run は workflow を問わず dispatch する", async () => {
  const { deps, calls } = makeDeps();
  const res = await createHandler(deps)(
    depEvent("workflow_run", depRun({}, { name: "any-workflow" })),
  );
  assert.equal(res.statusCode, 202);
  assert.equal(dispatchCalls(calls).length, 1);
});

test("dependabot/ 以外の branch・completed 以外の workflow_run は 202 で何もしない", async () => {
  const cases = [
    depRun({}, { head_branch: "feat/x" }),
    depRun({}, { head_branch: "mydependabot/x" }),
    depRun({ action: "requested" }),
    depRun({ action: "in_progress" }),
  ];
  for (const payload of cases) {
    const { deps, calls } = makeDeps();
    const res = await createHandler(deps)(depEvent("workflow_run", payload));
    assert.equal(res.statusCode, 202);
    assert.equal(calls.length, 0);
  }
});

test("/dependabot-prs の ping は 200、security のイベントは 202 で何もしない", async () => {
  const { deps, calls } = makeDeps();
  const handler = createHandler(deps);
  assert.equal((await handler(depEvent("ping", { zen: "ok" }))).statusCode, 200);
  assert.equal((await handler(depEvent("dependabot_alert", alertPayload()))).statusCode, 202);
  assert.equal(calls.length, 0);
});

test("/security-alerts は dependabot-prs のイベントを dispatch しない", async () => {
  const { deps, calls } = makeDeps();
  const res = await createHandler(deps)(makeEvent("pull_request", depPr()));
  assert.equal(res.statusCode, 202);
  assert.equal(calls.length, 0);
});

test("token は App ごとに分けて使い回す", async () => {
  const { deps, calls } = makeDeps();
  const handler = createHandler(deps);
  await handler(makeEvent("dependabot_alert", alertPayload()));
  await handler(depEvent("pull_request", depPr()));
  await handler(makeEvent("dependabot_alert", alertPayload()));
  await handler(depEvent("pull_request", depPr()));
  const urls = calls.filter((c) => c.url.endsWith("/access_tokens")).map((c) => c.url);
  assert.deepEqual(urls, [
    "https://api.github.com/app/installations/777/access_tokens",
    "https://api.github.com/app/installations/888/access_tokens",
  ]);
});

test("片方の App の SSM が未設定でも、もう片方は動く", async () => {
  const { deps, calls } = makeDeps({ failSecretsFor: "dependabot-prs" });
  const handler = createHandler(deps);
  assert.equal((await handler(depEvent("pull_request", depPr()))).statusCode, 500);
  assert.equal((await handler(makeEvent("dependabot_alert", alertPayload()))).statusCode, 202);
  assert.equal(dispatchCalls(calls).length, 1);
});

test("Scheduler の固定の値で、署名なしに 4 つの workflow を起こす", async () => {
  const { deps, calls, logs } = makeDeps();
  const res = await createHandler(deps)(SCHEDULER_EVENT);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(
    dispatchCalls(calls).map((c) => c.url),
    [
      SECURITY_WORKFLOW_URL,
      DEPENDABOT_WORKFLOW_URL,
      BOARD_SYNC_WORKFLOW_URL,
      ISSUE_SURFACE_WORKFLOW_URL,
    ],
  );
  const dispatched = (app, workflow) => ({
    via: "scheduler",
    app,
    workflow,
    run: RUN_IDS[workflow],
    result: "dispatched",
  });
  assert.deepEqual(logs, [
    dispatched("scheduler", "security-alerts.yml"),
    dispatched("scheduler", "dependabot-prs.yml"),
    dispatched("scheduler", "pecot-board-sync.yml"),
    dispatched("scheduler", "issue-surface-drift.yml"),
  ]);
});

test("Scheduler の起動は、4 本とも scheduler の App の token で dispatch し、webhook の役割の App を使わない", async () => {
  const { deps, calls, secretsLoads } = makeDeps();
  await createHandler(deps)(SCHEDULER_EVENT);
  assert.deepEqual(secretsLoads, ["scheduler"]);
  assert.deepEqual(
    calls.filter((c) => c.url.endsWith("/access_tokens")).map((c) => c.url),
    ["https://api.github.com/app/installations/999/access_tokens"],
  );
  assert.equal(dispatchCalls(calls).length, 4);
});

test("webhook は受けた役割の App の token で dispatch し、scheduler の App を使わない", async () => {
  const cases = [
    { event: makeEvent("dependabot_alert", alertPayload()), installation: "777", loaded: "security-alerts" },
    { event: depEvent("pull_request", depPr()), installation: "888", loaded: "dependabot-prs" },
  ];
  for (const { event, installation, loaded } of cases) {
    const { deps, calls, secretsLoads } = makeDeps();
    const res = await createHandler(deps)(event);
    assert.equal(res.statusCode, 202);
    assert.deepEqual(secretsLoads, [loaded]);
    assert.deepEqual(
      calls.filter((c) => c.url.endsWith("/access_tokens")).map((c) => c.url),
      [`https://api.github.com/app/installations/${installation}/access_tokens`],
    );
  }
});

test("/scheduler への POST は、scheduler の App が webhook を持たないので 404", async () => {
  const { deps, calls, secretsLoads } = makeDeps();
  const res = await createHandler(deps)(makeEvent("ping", {}, { path: "/scheduler" }));
  assert.equal(res.statusCode, 404);
  assert.equal(calls.length, 0);
  assert.equal(secretsLoads.length, 0);
});

test("requestContext.http があれば、Scheduler の値でも webhook として扱い署名なしは 401", async () => {
  const { deps, calls } = makeDeps();
  const raw = JSON.stringify(SCHEDULER_EVENT);
  for (const path of ["/security-alerts", "/dependabot-prs"]) {
    const res = await createHandler(deps)({
      ...SCHEDULER_EVENT,
      rawPath: path,
      requestContext: { http: { method: "POST" } },
      headers: {},
      body: raw,
    });
    assert.equal(res.statusCode, 401);
  }
  assert.equal(calls.length, 0);
});

test("Scheduler の起動は 1 本が失敗しても、ほかの 3 本を起こしてから throw する", async () => {
  for (const failWorkflow of Object.keys(RUN_IDS)) {
    const { deps, calls, logs } = makeDeps({ failWorkflow });
    await assert.rejects(createHandler(deps)(SCHEDULER_EVENT), /dispatch failed/);
    assert.equal(dispatchCalls(calls).length, 4);
    assert.deepEqual(
      logs.filter((l) => l.result === "dispatch-error").map((l) => l.workflow),
      [failWorkflow],
    );
    assert.equal(logs.filter((l) => l.result === "dispatched").length, 3);
  }
});

test("Scheduler は workflow の環境変数が無い行を起こさず、失敗として残す", async () => {
  const { deps, calls, logs } = makeDeps();
  const { PECOT_BOARD_SYNC_WORKFLOW_FILE: _unset, ...env } = ENV;
  deps.env = env;
  await assert.rejects(createHandler(deps)(SCHEDULER_EVENT), /dispatch failed/);
  assert.equal(dispatchCalls(calls).length, 3);
  assert.deepEqual(
    new Set(logs.filter((l) => l.result === "dispatched").map((l) => l.workflow)),
    new Set(["security-alerts.yml", "dependabot-prs.yml", "issue-surface-drift.yml"]),
  );
  assert.deepEqual(
    logs.filter((l) => l.result === "dispatch-error"),
    [
      {
        via: "scheduler",
        app: "scheduler",
        workflowEnv: "PECOT_BOARD_SYNC_WORKFLOW_FILE",
        result: "dispatch-error",
        stage: "config",
      },
    ],
  );
});

test("Scheduler の起動は scheduler の App の SSM が未設定なら、1 本も起こさず 4 本とも失敗として残す", async () => {
  const { deps, calls, logs } = makeDeps({ failSecretsFor: "scheduler" });
  await assert.rejects(createHandler(deps)(SCHEDULER_EVENT), /dispatch failed/);
  assert.equal(calls.length, 0);
  assert.equal(logs.filter((l) => l.result === "dispatch-error" && l.stage === "secrets").length, 4);
});

test("Scheduler の起動は、webhook の役割の App の SSM が未設定でも起こす", async () => {
  const { deps, calls } = makeDeps({ failSecretsFor: "security-alerts" });
  const res = await createHandler(deps)(SCHEDULER_EVENT);
  assert.equal(res.statusCode, 200);
  assert.equal(dispatchCalls(calls).length, 4);
});

test("Scheduler の 1 回の起動で、scheduler の App の SSM の読み出しと token の発行は 1 回だけ", async () => {
  const { deps, calls, secretsLoads } = makeDeps();
  await createHandler(deps)(SCHEDULER_EVENT);
  assert.deepEqual(secretsLoads, ["scheduler"]);
  const urls = calls.filter((c) => c.url.endsWith("/access_tokens")).map((c) => c.url);
  assert.deepEqual(urls, ["https://api.github.com/app/installations/999/access_tokens"]);
});

test("Scheduler は、失効した token で 401 を受けると token を 1 回だけ取り直し、2 つ目の workflow から新しい token を使う", async () => {
  const { deps, calls } = makeDeps();
  let issued = 0;
  const dispatchTokens = [];
  deps.fetch = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith("/access_tokens")) {
      issued += 1;
      return jsonResponse(201, {
        token: `ghs_token_sch_${issued}`,
        expires_at: new Date(NOW + 3600_000).toISOString(),
      });
    }
    const token = init.headers.Authorization;
    dispatchTokens.push(token);
    return jsonResponse(token === "Bearer ghs_token_sch_1" ? 401 : 200, {});
  };
  const res = await createHandler(deps)(SCHEDULER_EVENT);
  assert.equal(res.statusCode, 200);
  const schedulerTokens = calls.filter((c) => c.url.endsWith("/999/access_tokens")).length;
  assert.equal(schedulerTokens, 2);
  assert.deepEqual(dispatchTokens, [
    "Bearer ghs_token_sch_1",
    ...Array(4).fill("Bearer ghs_token_sch_2"),
  ]);
});

test("Scheduler でも webhook でもない event は、何もせずログだけ残す", async () => {
  for (const event of [{}, { source: "other" }, null, { source: "pecot-scheduler", requestContext: {} }]) {
    const { deps, calls, logs } = makeDeps();
    const res = await createHandler(deps)(event);
    assert.equal(res.statusCode, 400);
    assert.equal(calls.length, 0);
    assert.deepEqual(logs, [{ result: "unsupported-event" }]);
  }
});

test("Scheduler のログにも token が出ない", async () => {
  const { deps, logs } = makeDeps({ dispatchStatus: 500 });
  await assert.rejects(createHandler(deps)(SCHEDULER_EVENT));
  assert.ok(!JSON.stringify(logs).includes("ghs_secret_token"));
});

const timeoutError = () => new DOMException("The operation timed out.", "TimeoutError");

test("Scheduler は、GitHub への要求を 1 件ずつ、前の応答の後に送信する", async () => {
  const { deps } = makeDeps();
  let active = 0;
  let peak = 0;
  const inner = deps.fetch;
  deps.fetch = async (url, init) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 20));
    try {
      return await inner(url, init);
    } finally {
      active -= 1;
    }
  };
  const res = await createHandler(deps)(SCHEDULER_EVENT);
  assert.equal(res.statusCode, 200);
  assert.equal(peak, 1);
});

/** dependabot-prs.yml の起動にだけ、指定した応答を返す。 */
const respondToDependabotPrs = (deps, respondWith) => {
  const inner = deps.fetch;
  deps.fetch = async (url, init) => {
    const response = await inner(url, init);
    return url === DEPENDABOT_WORKFLOW_URL ? respondWith() : response;
  };
};

const RATE_LIMIT_RESPONSES = {
  "403 で、本文に secondary rate limit がある": () =>
    jsonResponse(403, { message: "You have exceeded a secondary rate limit." }),
  "403 で、本文に API rate limit がある": () =>
    jsonResponse(403, { message: "API rate limit exceeded for installation ID 999." }),
  "403 で、x-ratelimit-remaining が 0": () =>
    jsonResponse(403, { message: "Forbidden" }, { "x-ratelimit-remaining": "0" }),
  "429": () => jsonResponse(429, {}),
};

for (const [name, respondWith] of Object.entries(RATE_LIMIT_RESPONSES)) {
  test(`Scheduler は、レート制限のエラー（${name}）を受けると、残りの要求を送信せずに throw する`, async () => {
    const { deps, calls, logs } = makeDeps();
    respondToDependabotPrs(deps, respondWith);
    await assert.rejects(createHandler(deps)(SCHEDULER_EVENT), /dispatch failed/);
    assert.deepEqual(
      calls.map((c) => c.url),
      [
        "https://api.github.com/app/installations/999/access_tokens",
        SECURITY_WORKFLOW_URL,
        DEPENDABOT_WORKFLOW_URL,
      ],
    );
    const base = { via: "scheduler", app: "scheduler" };
    assert.deepEqual(logs.slice(1), [
      {
        ...base,
        workflow: "dependabot-prs.yml",
        result: "dispatch-error",
        stage: "dispatch",
        status: respondWith().status,
        reason: "rate-limit",
      },
      { ...base, workflow: "pecot-board-sync.yml", result: "skipped", reason: "rate-limit" },
      { ...base, workflow: "issue-surface-drift.yml", result: "skipped", reason: "rate-limit" },
    ]);
  });
}

const unreadableBody = (status) =>
  new Response(
    new ReadableStream({
      start(controller) {
        controller.error(new Error("connection reset"));
      },
    }),
    { status },
  );

const OTHER_ERROR_RESPONSES = {
  "403 で、残りの要求の件数が 0 でない": () =>
    jsonResponse(
      403,
      { message: "Resource not accessible by integration" },
      { "x-ratelimit-remaining": "4999" },
    ),
  "500 で、x-ratelimit-remaining が 0": () =>
    jsonResponse(500, { message: "Server Error" }, { "x-ratelimit-remaining": "0" }),
  "403 で、本文を読み取れない": () => unreadableBody(403),
};

for (const [name, respondWith] of Object.entries(OTHER_ERROR_RESPONSES)) {
  test(`Scheduler は、レート制限以外のエラー（${name}）なら、残りの workflow を起動する`, async () => {
    const { deps, calls, logs } = makeDeps();
    respondToDependabotPrs(deps, respondWith);
    await assert.rejects(createHandler(deps)(SCHEDULER_EVENT), /dispatch failed/);
    assert.equal(dispatchCalls(calls).length, 4);
    assert.deepEqual(
      logs.filter((l) => l.result !== "dispatched"),
      [
        {
          via: "scheduler",
          app: "scheduler",
          workflow: "dependabot-prs.yml",
          result: "dispatch-error",
          stage: "dispatch",
          status: respondWith().status,
        },
      ],
    );
  });
}

test("Scheduler は、token の発行でレート制限のエラーを受けると、ほかの要求を送信しない", async () => {
  const { deps, calls, logs } = makeDeps({ tokenStatus: 429 });
  await assert.rejects(createHandler(deps)(SCHEDULER_EVENT), /dispatch failed/);
  assert.equal(calls.length, 1);
  assert.deepEqual(
    logs.map((l) => [l.workflow, l.result, l.stage, l.reason]),
    [
      ["security-alerts.yml", "dispatch-error", "token", "rate-limit"],
      ["dependabot-prs.yml", "skipped", undefined, "rate-limit"],
      ["pecot-board-sync.yml", "skipped", undefined, "rate-limit"],
      ["issue-surface-drift.yml", "skipped", undefined, "rate-limit"],
    ],
  );
});

test("Scheduler は、レート制限のエラーの本文をログに出力しない", async () => {
  const { deps, logs } = makeDeps();
  respondToDependabotPrs(deps, () => jsonResponse(403, { message: "rate limit SENSITIVE-VALUE" }));
  await assert.rejects(createHandler(deps)(SCHEDULER_EVENT));
  assert.ok(!JSON.stringify(logs).includes("SENSITIVE-VALUE"));
});

/** SSM の SDK だけをテストダブルにして、秘密鍵の取得の時間も数える。 */
const loadSecretsFromFakeSsm = (ssm) => () =>
  loadSecretsFromSsm(SCHEDULER_SSM_ENV, "scheduler", fakeSsm(ssm).sdk);

const SCHEDULER_KEY = { parameters: [{ Name: "/pecot/sch/key", Value: privateKey }] };

const WORST_CASES = {
  "SSM からの秘密鍵の取得が 4 回ともタイムアウトする": {
    ssm: { fail: timeoutError() },
    seconds: 12,
  },
  "4 つの起動の要求がどれもタイムアウトする": {
    respondToDispatch: () => {
      throw timeoutError();
    },
    seconds: 23,
  },
  "4 つの起動のすべてで、token の失効のエラーが続く": {
    respondToDispatch: () => jsonResponse(401, {}),
    seconds: 67,
  },
};

for (const [name, { respondToDispatch, ssm = SCHEDULER_KEY, seconds }] of Object.entries(WORST_CASES)) {
  test(`Lambda のタイムアウトは、${name}ときの、SSM と GitHub への要求の最長の時間より長い`, async (t) => {
    const { deps } = makeDeps();
    const inner = deps.fetch;
    deps.fetch = async (url, init) =>
      url.endsWith("/dispatches") ? respondToDispatch() : inner(url, init);
    deps.loadSecrets = loadSecretsFromFakeSsm(ssm);
    const limits = [];
    t.mock.method(AbortSignal, "timeout", (ms) => {
      limits.push(ms);
      return new AbortController().signal;
    });
    await assert.rejects(createHandler(deps)(SCHEDULER_EVENT), /dispatch failed/);

    const longest = limits.reduce((total, ms) => total + ms, 0) / 1000;
    assert.equal(longest, seconds);
    const template = readFileSync(
      new URL("../../templates/board-sync/template.yaml", import.meta.url),
      "utf8",
    );
    const timeout = Number(/^ {6}Timeout: (\d+)$/m.exec(template)?.[1]);
    assert.ok(longest < timeout, `${longest} 秒 < ${timeout} 秒`);
  });
}

test("失敗のログに stage と数値の status が出て、token と message は出ない", async () => {
  const dispatch = makeDeps({ dispatchStatus: 500 });
  await createHandler(dispatch.deps)(makeEvent("dependabot_alert", alertPayload()));
  assert.deepEqual(dispatch.logs.at(-1), {
    via: "url",
    app: "security-alerts",
    event: "dependabot_alert",
    action: "created",
    alert: 12,
    result: "dispatch-error",
    stage: "dispatch",
    status: 500,
  });

  const token = makeDeps({ tokenStatus: 403 });
  await createHandler(token.deps)(makeEvent("dependabot_alert", alertPayload()));
  assert.equal(token.logs.at(-1).stage, "token");
  assert.equal(token.logs.at(-1).status, 403);

  const secrets = makeDeps({ failSecretsFor: "security-alerts" });
  await createHandler(secrets.deps)(makeEvent("dependabot_alert", alertPayload()));
  assert.deepEqual(secrets.logs.at(-1), {
    via: "url",
    app: "security-alerts",
    event: "dependabot_alert",
    result: "secrets-error",
    stage: "secrets",
  });

  for (const { logs } of [dispatch, token, secrets]) {
    const text = JSON.stringify(logs);
    assert.ok(!text.includes("ghs_secret_token"));
    assert.ok(!text.includes("ssm unset"));
    assert.ok(!text.includes("dispatch failed:"));
  }
});

test("Scheduler の失敗のログにも stage と status が出る", async () => {
  const { deps, logs } = makeDeps({ failWorkflow: "dependabot-prs.yml" });
  await assert.rejects(createHandler(deps)(SCHEDULER_EVENT));
  const failures = logs.filter((l) => l.result === "dispatch-error");
  assert.deepEqual(failures, [
    {
      via: "scheduler",
      app: "scheduler",
      workflow: "dependabot-prs.yml",
      result: "dispatch-error",
      stage: "dispatch",
      status: 500,
    },
  ]);
});

test("Scheduler の起動で scheduler の鍵を読めないときは、4 本の失敗が stage secrets で残る", async () => {
  const { deps, logs } = makeDeps({ failSecretsFor: "scheduler" });
  await assert.rejects(createHandler(deps)(SCHEDULER_EVENT));
  assert.deepEqual(
    logs.map((l) => [l.app, l.stage]),
    Array(4).fill(["scheduler", "secrets"]),
  );
});

test("fetch の時間切れは 502 で、stage だけをログに残す", async () => {
  const { deps, logs } = makeDeps();
  deps.fetch = async () => {
    throw timeoutError();
  };
  const res = await createHandler(deps)(makeEvent("dependabot_alert", alertPayload()));
  assert.equal(res.statusCode, 502);
  assert.equal(logs.at(-1).result, "dispatch-error");
  assert.equal(logs.at(-1).stage, "token");
  assert.ok(!("status" in logs.at(-1)));
});

test("不正な JSON は署名が合っていても 400 で、dispatch しない", async () => {
  const { deps, calls, logs } = makeDeps();
  const raw = "{not json";
  const res = await createHandler(deps)({
    rawPath: "/security-alerts",
    requestContext: { http: { method: "POST" } },
    headers: { "x-github-event": "dependabot_alert", "x-hub-signature-256": sign(raw) },
    body: raw,
  });
  assert.equal(res.statusCode, 400);
  assert.equal(calls.length, 0);
  assert.equal(logs.at(-1).result, "bad-json");
});

test("createPrivateKey が失敗したら 500 で、次の呼び出しで読み直す", async () => {
  const { deps, secretsLoads } = makeDeps();
  let first = true;
  const inner = deps.loadSecrets;
  deps.loadSecrets = async (env, appName) => {
    if (first) {
      first = false;
      secretsLoads.push(appName);
      return { privateKeyPem: "not a pem", webhookSecret: SECRET };
    }
    return inner(env, appName);
  };
  const handler = createHandler(deps);
  assert.equal((await handler(makeEvent("dependabot_alert", alertPayload()))).statusCode, 500);
  assert.equal((await handler(makeEvent("dependabot_alert", alertPayload()))).statusCode, 202);
  assert.deepEqual(secretsLoads, ["security-alerts", "security-alerts"]);
});

test("code_scanning_alert の closed_by_user と reopened_by_user は ref なしで dispatch する", async () => {
  for (const action of ["closed_by_user", "reopened_by_user"]) {
    const { deps, calls } = makeDeps();
    const res = await createHandler(deps)(
      makeEvent("code_scanning_alert", alertPayload({ action, ref: "" })),
    );
    assert.equal(res.statusCode, 202, action);
    assert.equal(dispatchCalls(calls).length, 1, action);
  }
  const { deps, calls } = makeDeps();
  const res = await createHandler(deps)(
    makeEvent("code_scanning_alert", alertPayload({ action: "created", ref: "" })),
  );
  assert.equal(res.statusCode, 202);
  assert.equal(calls.length, 0);
});

test("dispatch が 401 なら token を取り直して 1 回だけやり直す", async () => {
  const { deps, calls } = makeDeps();
  const inner = deps.fetch;
  let dispatches = 0;
  deps.fetch = async (url, init) => {
    if (url.endsWith("/dispatches")) {
      dispatches += 1;
      if (dispatches === 1) return jsonResponse(401, {});
    }
    return inner(url, init);
  };
  const res = await createHandler(deps)(makeEvent("dependabot_alert", alertPayload()));
  assert.equal(res.statusCode, 202);
  assert.equal(dispatches, 2);
  assert.equal(calls.filter((c) => c.url.endsWith("/access_tokens")).length, 2);
});

test("dispatch が 401 を返し続けても、やり直すのは 1 回だけで 502", async () => {
  const { deps, calls, logs } = makeDeps({ dispatchStatus: 401 });
  const res = await createHandler(deps)(makeEvent("dependabot_alert", alertPayload()));
  assert.equal(res.statusCode, 502);
  assert.equal(dispatchCalls(calls).length, 2);
  assert.equal(logs.at(-1).status, 401);
});

function fakeSsm({ parameters, fail } = {}) {
  const seen = { configs: [], inputs: [], signals: [] };
  class SSMClient {
    constructor(config) {
      seen.configs.push(config);
    }
    async send(command, options) {
      seen.inputs.push(command.input);
      seen.signals.push(options?.abortSignal);
      if (fail) throw fail;
      return { Parameters: parameters };
    }
  }
  class GetParametersCommand {
    constructor(input) {
      this.input = input;
    }
  }
  return { sdk: { SSMClient, GetParametersCommand }, seen };
}

const SCHEDULER_SSM_ENV = { PECOT_SCHEDULER_SSM_PRIVATE_KEY_NAME: "/pecot/sch/key" };
const SSM_ENV = {
  PECOT_SECURITY_ALERTS_SSM_PRIVATE_KEY_NAME: "/pecot/sec/key",
  PECOT_SECURITY_ALERTS_SSM_WEBHOOK_SECRET_NAME: "/pecot/sec/secret",
};

test("loadSecretsFromSsm は 2 つの値を読み、時間と再試行に上限を付ける", async (t) => {
  const signal = new AbortController().signal;
  const timeout = t.mock.method(AbortSignal, "timeout", () => signal);
  const { sdk, seen } = fakeSsm({
    parameters: [
      { Name: "/pecot/sec/secret", Value: "whsec" },
      { Name: "/pecot/sec/key", Value: "PEM" },
    ],
  });
  const result = await loadSecretsFromSsm(SSM_ENV, "security-alerts", sdk);
  assert.deepEqual(result, { privateKeyPem: "PEM", webhookSecret: "whsec" });
  assert.deepEqual(seen.inputs, [
    { Names: ["/pecot/sec/key", "/pecot/sec/secret"], WithDecryption: true },
  ]);
  assert.deepEqual(seen.configs, [
    { requestHandler: { connectionTimeout: 1000 }, maxAttempts: 2 },
  ]);
  assert.deepEqual(
    timeout.mock.calls.map((call) => call.arguments),
    [[3000]],
  );
  assert.equal(seen.signals[0], signal);
});

test("loadSecretsFromSsm は値が欠けたら reject し、SDK の失敗はそのまま伝える", async () => {
  const missing = fakeSsm({ parameters: [{ Name: "/pecot/sec/key", Value: "PEM" }] });
  await assert.rejects(loadSecretsFromSsm(SSM_ENV, "security-alerts", missing.sdk), /ssm parameters missing/);
  const failing = fakeSsm({ fail: new Error("throttled") });
  await assert.rejects(loadSecretsFromSsm(SSM_ENV, "security-alerts", failing.sdk), /throttled/);
});

test("loadSecretsFromSsm は scheduler の App では秘密鍵だけを読み、webhook の secret を求めない", async () => {
  const { sdk, seen } = fakeSsm({ parameters: [{ Name: "/pecot/sch/key", Value: "PEM" }] });
  const result = await loadSecretsFromSsm(SCHEDULER_SSM_ENV, "scheduler", sdk);
  assert.deepEqual(result, { privateKeyPem: "PEM", webhookSecret: undefined });
  assert.deepEqual(seen.inputs, [{ Names: ["/pecot/sch/key"], WithDecryption: true }]);
});

/** SSM の代わりのサーバを起動し、SDK の接続先にする。受信した要求の件数を返す。 */
const startSsm = async (t, respondWith) => {
  const seen = { requests: 0 };
  const server = createServer((_request, response) => {
    seen.requests += 1;
    respondWith(response, seen.requests);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const settings = {
    AWS_ENDPOINT_URL_SSM: `http://127.0.0.1:${server.address().port}`,
    AWS_REGION: "ap-southeast-2",
    AWS_ACCESS_KEY_ID: "test",
    AWS_SECRET_ACCESS_KEY: "test",
  };
  const saved = Object.keys(settings).map((name) => [name, process.env[name]]);
  Object.assign(process.env, settings);
  t.after(() => {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    server.close();
    server.closeAllConnections();
  });
  return seen;
};

const SSM_BODY = JSON.stringify({ Parameters: [{ Name: "/pecot/sch/key", Value: "PEM" }] });
const SSM_HEADERS = { "content-type": "application/x-amz-json-1.1" };

test("loadSecretsFromSsm は、応答の本文の途中で送信が止まると、取得を中止する", { timeout: 10_000 }, async (t) => {
  const seen = await startSsm(t, (response) => {
    response.writeHead(200, { ...SSM_HEADERS, "content-length": String(SSM_BODY.length) });
    response.write(SSM_BODY.slice(0, 5));
  });
  await assert.rejects(loadSecretsFromSsm(SCHEDULER_SSM_ENV, "scheduler"));
  assert.equal(seen.requests, 1);
});

test("loadSecretsFromSsm は、1 回目の要求に 500 が返ると、再試行して鍵を読む", { timeout: 10_000 }, async (t) => {
  const seen = await startSsm(t, (response, count) => {
    response.writeHead(count === 1 ? 500 : 200, SSM_HEADERS);
    response.end(count === 1 ? "{}" : SSM_BODY);
  });
  const result = await loadSecretsFromSsm(SCHEDULER_SSM_ENV, "scheduler");
  assert.deepEqual(result, { privateKeyPem: "PEM", webhookSecret: undefined });
  assert.equal(seen.requests, 2);
});
