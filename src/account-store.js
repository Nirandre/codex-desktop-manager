const fs = require("fs");
const path = require("path");

const {
  ACCOUNTS_ROOT,
  ACCOUNTS_INDEX_PATH,
  ACTIVE_AUTH_PATH,
  PACKAGE_AUTH_RELATIVE_PATHS,
} = require("./constants");
const { getBestDesktopRuntimeRoot } = require("./desktop-app-locator");
const { readCurrentDesktopAccountMeta } = require("./desktop-state");
const { extractAccountMetaFromAuth, buildAccountSlug } = require("./jwt");

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function ensureAccountsIndex() {
  ensureDir(ACCOUNTS_ROOT);
  if (!fs.existsSync(ACCOUNTS_INDEX_PATH)) {
    fs.writeFileSync(
      ACCOUNTS_INDEX_PATH,
      JSON.stringify({ version: 1, accounts: [] }, null, 2),
      "utf8",
    );
  }
}

function readJson(filePath, fallback = null) {
  if (!fs.existsSync(filePath)) {
    return fallback;
  }

  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), "utf8");
}

function readAccountsIndex() {
  ensureAccountsIndex();
  return readJson(ACCOUNTS_INDEX_PATH, { version: 1, accounts: [] });
}

function writeAccountsIndex(index) {
  ensureAccountsIndex();
  writeJson(ACCOUNTS_INDEX_PATH, index);
}

function getAccountDir(slug) {
  return path.join(ACCOUNTS_ROOT, slug);
}

function getAccountAuthPath(slug) {
  return path.join(getAccountDir(slug), "auth.json");
}

function getAccountMetaPath(slug) {
  return path.join(getAccountDir(slug), "meta.json");
}

function getAccountPackageStateDir(slug) {
  return path.join(getAccountDir(slug), "desktop-package-state");
}

function copyFileOrDirectory(sourcePath, targetPath) {
  const stat = fs.statSync(sourcePath);
  if (stat.isDirectory()) {
    fs.cpSync(sourcePath, targetPath, { recursive: true, force: true });
    return;
  }

  ensureDir(path.dirname(targetPath));
  fs.copyFileSync(sourcePath, targetPath);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function copyWithRetry(sourcePath, targetPath, attempts = 12, delayMs = 300) {
  let lastError = null;
  for (let index = 0; index < attempts; index += 1) {
    try {
      copyFileOrDirectory(sourcePath, targetPath);
      return;
    } catch (error) {
      lastError = error;
      if (error.code !== "EBUSY" && error.code !== "EPERM") {
        throw error;
      }
      await sleep(delayMs);
    }
  }

  throw lastError;
}

function removeFileOrDirectory(targetPath) {
  if (!fs.existsSync(targetPath)) {
    return;
  }

  const stat = fs.statSync(targetPath);
  if (stat.isDirectory()) {
    fs.rmSync(targetPath, { recursive: true, force: true });
    return;
  }

  fs.rmSync(targetPath, { force: true });
}

async function snapshotDesktopPackageState(slug) {
  const targetRoot = getAccountPackageStateDir(slug);
  const runtimeRoot = getBestDesktopRuntimeRoot();
  ensureDir(targetRoot);

  for (const relativePath of PACKAGE_AUTH_RELATIVE_PATHS) {
    const sourcePath = path.join(runtimeRoot, relativePath);
    const targetPath = path.join(targetRoot, relativePath);
    removeFileOrDirectory(targetPath);
    if (fs.existsSync(sourcePath)) {
      await copyWithRetry(sourcePath, targetPath);
    }
  }
}

async function restoreDesktopPackageState(slug) {
  const sourceRoot = getAccountPackageStateDir(slug);
  const runtimeRoot = getBestDesktopRuntimeRoot();
  if (!fs.existsSync(sourceRoot)) {
    throw new Error("Saved desktop package state does not exist.");
  }

  for (const relativePath of PACKAGE_AUTH_RELATIVE_PATHS) {
    const sourcePath = path.join(sourceRoot, relativePath);
    const targetPath = path.join(runtimeRoot, relativePath);
    removeFileOrDirectory(targetPath);
    if (fs.existsSync(sourcePath)) {
      await copyWithRetry(sourcePath, targetPath);
    }
  }
}

function listAccounts() {
  const index = readAccountsIndex();
  return index.accounts
    .map((account) => ({
      ...account,
      authExists: fs.existsSync(getAccountAuthPath(account.slug)),
      metaExists: fs.existsSync(getAccountMetaPath(account.slug)),
      packageStateExists: fs.existsSync(getAccountPackageStateDir(account.slug)),
    }))
    .sort((left, right) => {
      const leftTime = left.last_activated_at || left.last_imported_at || "";
      const rightTime = right.last_activated_at || right.last_imported_at || "";
      return rightTime.localeCompare(leftTime);
    });
}

function findAccountByIdentity(accounts, meta) {
  return accounts.find(
    (account) =>
      account.account_id === meta.accountId &&
      account.chatgpt_user_id === meta.userId,
  );
}

async function readCurrentDesktopMeta({ activeAuthPath = ACTIVE_AUTH_PATH } = {}) {
  const runtimeMeta = await readCurrentDesktopAccountMeta();

  if (fs.existsSync(activeAuthPath)) {
    const auth = readJson(activeAuthPath);
    const authMeta = extractAccountMetaFromAuth(auth);

    if (
      runtimeMeta &&
      runtimeMeta.userId &&
      runtimeMeta.accountId &&
      (
        runtimeMeta.userId !== authMeta.userId ||
        runtimeMeta.accountId !== authMeta.accountId
      )
    ) {
      throw new Error(
        "Running desktop account does not match the active auth.json snapshot. Reopen Codex desktop and retry.",
      );
    }

    return {
      auth,
      meta: authMeta,
    };
  }

  if (!runtimeMeta || !runtimeMeta.userId || !runtimeMeta.accountId) {
    throw new Error(
      "Unable to identify the current desktop account from auth.json or desktop package state.",
    );
  }

  return {
    auth: null,
    meta: runtimeMeta,
  };
}

async function importCurrentAccount({ activeAuthPath = ACTIVE_AUTH_PATH } = {}) {
  const { auth, meta } = await readCurrentDesktopMeta({ activeAuthPath });
  const slug = buildAccountSlug({
    email: meta.email || meta.userId,
    accountId: meta.accountId,
  });
  const now = new Date().toISOString();

  const index = readAccountsIndex();
  const existing = findAccountByIdentity(index.accounts, meta);
  const label = existing ? existing.label : meta.email || meta.userId;
  const targetSlug = existing ? existing.slug : slug;

  ensureDir(getAccountDir(targetSlug));
  if (auth) {
    writeJson(getAccountAuthPath(targetSlug), auth);
  }
  await snapshotDesktopPackageState(targetSlug);

  const metaRecord = {
    slug: targetSlug,
    label,
    email: meta.email || "",
    account_id: meta.accountId,
    chatgpt_user_id: meta.userId,
    plan: meta.plan || "",
    auth_provider: meta.authProvider || "",
    last_imported_at: now,
    last_activated_at: existing ? existing.last_activated_at || null : null,
  };
  writeJson(getAccountMetaPath(targetSlug), metaRecord);

  if (existing) {
    Object.assign(existing, metaRecord);
  } else {
    index.accounts.push(metaRecord);
  }

  writeAccountsIndex(index);
  return metaRecord;
}

async function refreshActiveAccountSnapshot({ activeAuthPath = ACTIVE_AUTH_PATH } = {}) {
  try {
    const { auth, meta } = await readCurrentDesktopMeta({ activeAuthPath });
    const index = readAccountsIndex();
    const existing = findAccountByIdentity(index.accounts, meta);
    if (!existing) {
      return null;
    }

    ensureDir(getAccountDir(existing.slug));
    if (auth) {
      writeJson(getAccountAuthPath(existing.slug), auth);
    }
    await snapshotDesktopPackageState(existing.slug);

    const updated = {
      ...existing,
      email: meta.email || existing.email || "",
      account_id: meta.accountId,
      chatgpt_user_id: meta.userId,
      plan: meta.plan || existing.plan || "",
      auth_provider: meta.authProvider || existing.auth_provider || "",
      last_imported_at: new Date().toISOString(),
    };
    writeJson(getAccountMetaPath(existing.slug), updated);
    Object.assign(existing, updated);
    writeAccountsIndex(index);
    return updated;
  } catch {
    return null;
  }
}

function renameAccount(slug, label) {
  const index = readAccountsIndex();
  const account = index.accounts.find((item) => item.slug === slug);
  if (!account) {
    throw new Error("Account not found.");
  }

  account.label = label.trim();
  writeJson(getAccountMetaPath(slug), account);
  writeAccountsIndex(index);
  return account;
}

function deleteAccount(slug, activeAccountKey) {
  const index = readAccountsIndex();
  const account = index.accounts.find((item) => item.slug === slug);
  if (!account) {
    throw new Error("Account not found.");
  }

  const accountKey = `${account.account_id}:${account.chatgpt_user_id}`;
  if (accountKey === activeAccountKey) {
    throw new Error("Cannot delete the currently active account.");
  }

  fs.rmSync(getAccountDir(slug), { recursive: true, force: true });
  index.accounts = index.accounts.filter((item) => item.slug !== slug);
  writeAccountsIndex(index);
}

module.exports = {
  readJson,
  writeJson,
  listAccounts,
  importCurrentAccount,
  refreshActiveAccountSnapshot,
  renameAccount,
  deleteAccount,
  getAccountAuthPath,
  getAccountPackageStateDir,
  restoreDesktopPackageState,
};
