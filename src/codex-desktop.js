const fs = require("fs");
const path = require("path");
const { execFile, spawn } = require("child_process");
const { promisify } = require("util");

const execFileAsync = promisify(execFile);

const {
  DESKTOP_HOME,
  ACTIVE_AUTH_PATH,
  ACTIVE_CONFIG_PATH,
  ACTIVE_GLOBAL_STATE_PATH,
  DESKTOP_PACKAGE_CACHE,
} = require("./constants");
const { readJson, getAccountAuthPath } = require("./account-store");
const { readDesktopPackageAccountMeta } = require("./desktop-state");
const { extractAccountMetaFromAuth } = require("./jwt");

const WINDOWS_PACKAGE_ROOT = "C:\\Program Files\\WindowsApps";
const PACKAGE_PREFIX = "OpenAI.Codex_";
const PACKAGE_SUFFIX = "_x64__2p2nqsd0c76g0";
const APP_ID = "shell:AppsFolder\\OpenAI.Codex_2p2nqsd0c76g0!App";

function ensureDesktopHome() {
  fs.mkdirSync(DESKTOP_HOME, { recursive: true });
}

function getDesktopSessionFiles() {
  return [
    path.join(DESKTOP_HOME, "session_index.jsonl"),
    path.join(DESKTOP_HOME, "sessions"),
    path.join(DESKTOP_HOME, "state_5.sqlite"),
    path.join(DESKTOP_HOME, "state_5.sqlite-wal"),
    path.join(DESKTOP_HOME, "state_5.sqlite-shm"),
    ACTIVE_CONFIG_PATH,
    ACTIVE_GLOBAL_STATE_PATH,
  ];
}

function toAccountRecord(meta) {
  if (!meta) {
    return null;
  }

  return {
    email: meta.email || "",
    account_id: meta.accountId || "",
    chatgpt_user_id: meta.userId || "",
    plan: meta.plan || "",
    auth_provider: meta.authProvider || "",
    accountKey: `${meta.accountId || ""}:${meta.userId || ""}`,
  };
}

function getActiveAccountFromAuth() {
  if (!fs.existsSync(ACTIVE_AUTH_PATH)) {
    return null;
  }

  try {
    const auth = readJson(ACTIVE_AUTH_PATH);
    return toAccountRecord(extractAccountMetaFromAuth(auth));
  } catch {
    return null;
  }
}

function getActiveAccount() {
  return getActiveAccountFromAuth() || toAccountRecord(readDesktopPackageAccountMeta());
}

function getRunningDesktopUserId() {
  const packageMeta = readDesktopPackageAccountMeta();
  if (packageMeta?.userId) {
    return packageMeta.userId;
  }

  const sentrySessionPath = path.join(DESKTOP_PACKAGE_CACHE, "sentry", "session.json");
  if (fs.existsSync(sentrySessionPath)) {
    try {
      const session = readJson(sentrySessionPath);
      if (session.did) {
        return session.did;
      }
    } catch {
      // ignored
    }
  }

  return null;
}

function compareVersions(left, right) {
  const leftParts = left.split(".").map((value) => Number.parseInt(value, 10) || 0);
  const rightParts = right.split(".").map((value) => Number.parseInt(value, 10) || 0);
  const maxLength = Math.max(leftParts.length, rightParts.length);

  for (let index = 0; index < maxLength; index += 1) {
    const leftValue = leftParts[index] || 0;
    const rightValue = rightParts[index] || 0;
    if (leftValue !== rightValue) {
      return rightValue - leftValue;
    }
  }

  return 0;
}

function findDesktopExecutable() {
  if (!fs.existsSync(WINDOWS_PACKAGE_ROOT)) {
    return null;
  }

  const candidates = fs
    .readdirSync(WINDOWS_PACKAGE_ROOT, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        entry.name.startsWith(PACKAGE_PREFIX) &&
        entry.name.endsWith(PACKAGE_SUFFIX),
    )
    .map((entry) => ({
      folder: entry.name,
      version: entry.name.slice(PACKAGE_PREFIX.length, -PACKAGE_SUFFIX.length),
    }))
    .sort((left, right) => compareVersions(left.version, right.version));

  for (const candidate of candidates) {
    const exePath = path.join(WINDOWS_PACKAGE_ROOT, candidate.folder, "app", "Codex.exe");
    if (fs.existsSync(exePath)) {
      return exePath;
    }
  }

  return null;
}

async function runPowerShell(command) {
  return execFileAsync(
    "powershell.exe",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", command],
    { windowsHide: true },
  );
}

async function listDesktopPids() {
  const command = [
    "$procs = Get-Process Codex -ErrorAction SilentlyContinue | Where-Object {",
    "  $_.Path -like 'C:\\Program Files\\WindowsApps\\OpenAI.Codex_*\\app\\Codex.exe'",
    "};",
    "$procs | ForEach-Object { $_.Id }",
  ].join(" ");

  const { stdout } = await runPowerShell(command);
  return stdout
    .split(/\r?\n/)
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) => Number.parseInt(value, 10))
    .filter(Number.isFinite);
}

async function listDesktopRootPids() {
  return listDesktopPids();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForProcessExit(pid, timeoutMs) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      process.kill(pid, 0);
      await sleep(250);
    } catch {
      return true;
    }
  }
  return false;
}

async function shutdownDesktopApp() {
  let pids = await listDesktopPids();
  if (pids.length === 0) {
    return;
  }

  for (const pid of pids) {
    try {
      await execFileAsync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], {
        windowsHide: true,
      });
    } catch {
      // ignored
    }
  }

  const startedAt = Date.now();
  while (Date.now() - startedAt < 12000) {
    pids = await listDesktopPids();
    if (pids.length === 0) {
      return;
    }
    await sleep(300);
  }

  throw new Error("Timed out waiting for Codex desktop to fully exit.");
}

async function relaunchDesktopApp() {
  const child = spawn("explorer.exe", [APP_ID], {
    detached: true,
    stdio: "ignore",
    windowsHide: false,
  });
  child.unref();
}

function replaceActiveAuthFromVault(slug) {
  const sourceAuthPath = getAccountAuthPath(slug);
  if (!fs.existsSync(sourceAuthPath)) {
    return;
  }

  const source = fs.readFileSync(sourceAuthPath);
  fs.writeFileSync(ACTIVE_AUTH_PATH, source);
}

function getDesktopAppState(accounts) {
  ensureDesktopHome();
  const activeAccountFromAuth = getActiveAccountFromAuth();
  const activeAccountFromPackageState = toAccountRecord(readDesktopPackageAccountMeta());
  const runningUserId = getRunningDesktopUserId();
  const executable = findDesktopExecutable();
  const knownRunningAccount =
    runningUserId &&
    accounts.find(
      (account) => account.chatgpt_user_id === runningUserId,
    );
  const knownAccountFromAuth =
    activeAccountFromAuth &&
    accounts.find(
      (account) =>
        account.account_id === activeAccountFromAuth.account_id &&
        account.chatgpt_user_id === activeAccountFromAuth.chatgpt_user_id,
    );
  const knownAccountFromPackageState =
    activeAccountFromPackageState &&
    accounts.find(
      (account) =>
        account.chatgpt_user_id === activeAccountFromPackageState.chatgpt_user_id &&
        (
          !activeAccountFromPackageState.account_id ||
          account.account_id === activeAccountFromPackageState.account_id
        ),
    );
  const hasIdentityConflict =
    Boolean(runningUserId) &&
    Boolean(activeAccountFromAuth) &&
    runningUserId !== activeAccountFromAuth.chatgpt_user_id;
  const activeAccount = knownRunningAccount
    ? toAccountRecord({
        email: knownRunningAccount.email,
        accountId: knownRunningAccount.account_id,
        userId: knownRunningAccount.chatgpt_user_id,
        plan: knownRunningAccount.plan,
        authProvider: knownRunningAccount.auth_provider,
      })
    : hasIdentityConflict
      ? activeAccountFromPackageState
      : activeAccountFromAuth || activeAccountFromPackageState;
  const knownAccount = knownRunningAccount || knownAccountFromAuth || knownAccountFromPackageState;

  return {
    desktopHome: DESKTOP_HOME,
    executable,
    accountCount: accounts.length,
    activeAccount,
    runningUserId,
    activeAccountFromAuth,
    activeAccountFromPackageState,
    hasIdentityConflict,
    activeAccountKnown: Boolean(knownAccount),
    activeAccountLabel: knownAccount ? knownAccount.label : null,
    sessionFiles: getDesktopSessionFiles(),
  };
}

module.exports = {
  ensureDesktopHome,
  getActiveAccount,
  getRunningDesktopUserId,
  getDesktopAppState,
  listDesktopPids,
  listDesktopRootPids,
  shutdownDesktopApp,
  relaunchDesktopApp,
  replaceActiveAuthFromVault,
  findDesktopExecutable,
};
