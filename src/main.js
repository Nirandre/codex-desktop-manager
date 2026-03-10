const path = require("path");
const { app, BrowserWindow, ipcMain, shell, dialog, Menu } = require("electron");

const { ACCOUNTS_ROOT } = require("./constants");
const {
  listAccounts,
  importCurrentAccount,
  refreshActiveAccountSnapshot,
  renameAccount,
  deleteAccount,
  restoreDesktopPackageState,
} = require("./account-store");
const { readCurrentDesktopAccountMeta } = require("./desktop-state");
const {
  ensureDesktopHome,
  getDesktopAppState,
  getRunningDesktopUserId,
  listDesktopRootPids,
  shutdownDesktopApp,
  relaunchDesktopApp,
  replaceActiveAuthFromVault,
  getActiveAccount,
} = require("./codex-desktop");

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 840,
    minWidth: 960,
    minHeight: 720,
    title: "Codex Desktop Multi-Account Manager",
    backgroundColor: "#f0ece3",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, "index.html"));
}

function findKnownAccount(accounts, account) {
  if (!account?.chatgpt_user_id) {
    return null;
  }

  return (
    accounts.find(
      (item) =>
        item.chatgpt_user_id === account.chatgpt_user_id &&
        (!account.account_id || item.account_id === account.account_id),
    ) || null
  );
}

async function collectState() {
  const accounts = listAccounts();
  const desktop = getDesktopAppState(accounts);
  const runtimeMeta = await readCurrentDesktopAccountMeta();

  if (runtimeMeta) {
    const runtimeKnownAccount = findKnownAccount(accounts, {
      account_id: runtimeMeta.accountId,
      chatgpt_user_id: runtimeMeta.userId,
    });

    const mergedAccount = {
      email: runtimeKnownAccount?.email || desktop.activeAccount?.email || runtimeMeta.email || "",
      account_id:
        runtimeKnownAccount?.account_id ||
        runtimeMeta.accountId ||
        desktop.activeAccount?.account_id ||
        "",
      chatgpt_user_id:
        runtimeKnownAccount?.chatgpt_user_id ||
        runtimeMeta.userId ||
        desktop.activeAccount?.chatgpt_user_id ||
        "",
      plan: runtimeKnownAccount?.plan || runtimeMeta.plan || desktop.activeAccount?.plan || "",
      auth_provider:
        runtimeKnownAccount?.auth_provider ||
        runtimeMeta.authProvider ||
        desktop.activeAccount?.auth_provider ||
        "",
    };
    mergedAccount.accountKey = `${mergedAccount.account_id}:${mergedAccount.chatgpt_user_id}`;

    desktop.activeAccount = mergedAccount;
    desktop.runningUserId = mergedAccount.chatgpt_user_id || desktop.runningUserId;

    const knownAccount = runtimeKnownAccount || findKnownAccount(accounts, mergedAccount);
    desktop.activeAccountKnown = Boolean(knownAccount);
    desktop.activeAccountLabel = knownAccount ? knownAccount.label : null;
  }

  return {
    desktop,
    accounts,
    accountsRoot: ACCOUNTS_ROOT,
  };
}

async function switchAccount(slug) {
  await refreshActiveAccountSnapshot();
  await shutdownDesktopApp();
  replaceActiveAuthFromVault(slug);
  await restoreDesktopPackageState(slug);
  await relaunchDesktopApp();
  return collectState();
}

async function waitForActiveAccount(accountKey, timeoutMs = 15000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const state = await collectState();
    if (state.desktop.activeAccount?.accountKey === accountKey) {
      return state;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(`Timed out waiting for account ${accountKey} to become active.`);
}

async function runSwitchSmokeTest() {
  const initialState = await collectState();
  if (initialState.accounts.length < 2) {
    throw new Error("Switch test requires at least two imported accounts.");
  }

  const currentAccount = findKnownAccount(initialState.accounts, initialState.desktop.activeAccount);
  if (!currentAccount) {
    throw new Error("The current active account is not imported, so the switch test cannot run.");
  }

  const targetAccount = initialState.accounts.find((account) => account.slug !== currentAccount.slug);
  if (!targetAccount) {
    throw new Error("No secondary account is available for the switch test.");
  }

  const steps = [];

  await switchAccount(targetAccount.slug);
  const targetState = await waitForActiveAccount(
    `${targetAccount.account_id}:${targetAccount.chatgpt_user_id}`,
  );
  steps.push({
    step: "switch_to_target",
    account: targetState.desktop.activeAccount?.email || targetAccount.label,
  });

  await switchAccount(currentAccount.slug);
  const finalState = await waitForActiveAccount(
    `${currentAccount.account_id}:${currentAccount.chatgpt_user_id}`,
  );
  steps.push({
    step: "switch_back",
    account: finalState.desktop.activeAccount?.email || currentAccount.label,
  });

  return {
    from: currentAccount.email,
    target: targetAccount.email,
    final: finalState.desktop.activeAccount?.email || "",
    steps,
  };
}

ipcMain.handle("manager:get-state", async () => collectState());

ipcMain.handle("manager:import-current", async () => {
  const activeAccount = getActiveAccount();
  const runningUserId = getRunningDesktopUserId();

  if (
    runningUserId &&
    activeAccount &&
    runningUserId !== activeAccount.chatgpt_user_id
  ) {
    throw new Error(
      "The running desktop account does not match the active auth.json snapshot. Fully quit Codex Desktop, reopen it, confirm the account, and try importing again.",
    );
  }

  const pids = await listDesktopRootPids();
  if (pids.length > 0) {
    await shutdownDesktopApp();
  }

  await importCurrentAccount();

  if (pids.length > 0) {
    await relaunchDesktopApp();
  }

  return collectState();
});

ipcMain.handle("manager:rename-account", async (_event, payload) => {
  renameAccount(payload.slug, payload.label);
  return collectState();
});

ipcMain.handle("manager:delete-account", async (_event, slug) => {
  const activeAccount = getActiveAccount();
  const activeKey = activeAccount ? activeAccount.accountKey : "";
  deleteAccount(slug, activeKey);
  return collectState();
});

ipcMain.handle("manager:activate-account", async (_event, slug) => switchAccount(slug));
ipcMain.handle("manager:run-switch-test", async () => runSwitchSmokeTest());

ipcMain.handle("manager:open-path", async (_event, target) => {
  await shell.openPath(target);
});

ipcMain.handle("manager:show-error", async (_event, message) => {
  dialog.showErrorBox("Codex Desktop Manager", message);
});

app.whenReady().then(async () => {
  ensureDesktopHome();
  Menu.setApplicationMenu(null);
  createWindow();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
