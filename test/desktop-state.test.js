const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { readDesktopPackageAccountMeta } = require("../src/desktop-state");

test("readDesktopPackageAccountMeta extracts user and account ids from package state", () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "codex-package-state-"));
  const sentryDir = path.join(tempRoot, "sentry");
  const levelDbDir = path.join(tempRoot, "Local Storage", "leveldb");

  fs.mkdirSync(sentryDir, { recursive: true });
  fs.mkdirSync(levelDbDir, { recursive: true });

  fs.writeFileSync(
    path.join(sentryDir, "scope_v3.json"),
    JSON.stringify({
      scope: {
        user: {
          id: "user-alpha-1234567890",
          authMethod: "chatgpt",
        },
      },
    }),
    "utf8",
  );

  fs.writeFileSync(
    path.join(levelDbDir, "000003.log"),
    '{"evaluated_keys":{"userID":"user-alpha-1234567890","customIDs":{"account_id":"11111111-2222-3333-4444-555555555555"}}}',
    "utf8",
  );

  const meta = readDesktopPackageAccountMeta({ packageCachePath: tempRoot });

  assert.deepEqual(meta, {
    email: "",
    accountId: "11111111-2222-3333-4444-555555555555",
    userId: "user-alpha-1234567890",
    plan: "",
    authProvider: "chatgpt",
  });
});
