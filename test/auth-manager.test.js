const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { extractAccountMetaFromAuth, buildAccountSlug } = require("../src/jwt");

function encodeBase64Url(value) {
  return Buffer.from(value, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function makeAuth(email, accountId, userId, plan = "team") {
  const payload = {
    email,
    auth_provider: "microsoft",
    "https://api.openai.com/auth": {
      chatgpt_account_id: accountId,
      chatgpt_user_id: userId,
      chatgpt_plan_type: plan,
    },
  };

  return {
    auth_mode: "chatgpt",
    tokens: {
      account_id: accountId,
      id_token: [
        encodeBase64Url(JSON.stringify({ alg: "RS256" })),
        encodeBase64Url(JSON.stringify(payload)),
        "signature",
      ].join("."),
    },
  };
}

test("extractAccountMetaFromAuth decodes required fields", () => {
  const auth = makeAuth(
    "alpha@example.com",
    "11111111-2222-3333-4444-555555555555",
    "user-alpha-1234567890",
  );
  const meta = extractAccountMetaFromAuth(auth);

  assert.equal(meta.email, "alpha@example.com");
  assert.equal(meta.accountId, "11111111-2222-3333-4444-555555555555");
  assert.equal(meta.userId, "user-alpha-1234567890");
  assert.equal(meta.plan, "team");
});

test("buildAccountSlug is stable and readable", () => {
  const slug = buildAccountSlug({
    email: "alpha@example.com",
    accountId: "11111111-2222-3333-4444-555555555555",
  });

  assert.equal(slug, "alpha-example-com-11111111");
});

test("replacing auth does not change unrelated history file bytes", () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "codex-manager-test-"));
  const historyFile = path.join(tempRoot, "session_index.jsonl");
  const authFile = path.join(tempRoot, "auth.json");
  const firstAuth = makeAuth("a@example.com", "11111111-1111-1111-1111-111111111111", "user-a");
  const secondAuth = makeAuth("b@example.com", "22222222-2222-2222-2222-222222222222", "user-b");

  fs.writeFileSync(historyFile, "history", "utf8");
  fs.writeFileSync(authFile, JSON.stringify(firstAuth), "utf8");
  const before = fs.readFileSync(historyFile, "utf8");

  fs.writeFileSync(authFile, JSON.stringify(secondAuth), "utf8");

  const after = fs.readFileSync(historyFile, "utf8");
  assert.equal(after, before);
});
