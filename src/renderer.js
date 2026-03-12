let lastTestResult = null;

function formatTime(value) {
  if (!value) {
    return "Not recorded";
  }

  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

function getAccountIdentity(account) {
  if (!account) {
    return "Not signed in";
  }

  return account.email || "Email unavailable";
}

function renderTestReport() {
  const panel = document.querySelector("#test-report-panel");
  const from = document.querySelector("#test-from");
  const target = document.querySelector("#test-target");
  const final = document.querySelector("#test-final");
  const status = document.querySelector("#test-status");
  const steps = document.querySelector("#test-steps");

  if (!lastTestResult) {
    panel.classList.add("warning-panel--hidden");
    from.textContent = "-";
    target.textContent = "-";
    final.textContent = "-";
    status.textContent = "-";
    steps.innerHTML = "";
    return;
  }

  panel.classList.remove("warning-panel--hidden");
  from.textContent = lastTestResult.from || "-";
  target.textContent = lastTestResult.target || "-";
  final.textContent = lastTestResult.final || "-";
  status.textContent = "Passed";

  steps.innerHTML = "";
  for (const entry of lastTestResult.steps || []) {
    const item = document.createElement("li");
    item.textContent = `${entry.step}: ${entry.account}`;
    steps.appendChild(item);
  }
}

function createAccountCard(account, activeAccount, actions) {
  const article = document.createElement("article");
  article.className = "account-card";

  const isActive =
    activeAccount &&
    activeAccount.account_id === account.account_id &&
    activeAccount.chatgpt_user_id === account.chatgpt_user_id;
  if (isActive) {
    article.classList.add("account-card--active");
  }

  const title = document.createElement("div");
  title.className = "account-card__title";
  title.textContent = account.label || account.email || account.chatgpt_user_id || "Saved account";
  article.appendChild(title);

  const meta = document.createElement("div");
  meta.className = "account-card__meta";
  meta.innerHTML = `
    <div>${getAccountIdentity(account)}</div>
    <div>${account.chatgpt_user_id ? `user id: ${account.chatgpt_user_id}` : ""}</div>
    <div>plan: ${account.plan || "unknown"}</div>
    <div>imported: ${formatTime(account.last_imported_at)}</div>
    <div>last activated: ${formatTime(account.last_activated_at)}</div>
    <div>desktop snapshot: ${account.packageStateExists ? "saved" : "missing"}</div>
  `;
  article.appendChild(meta);

  const actionsRow = document.createElement("div");
  actionsRow.className = "account-card__actions";

  const activate = document.createElement("button");
  activate.textContent = isActive ? "Current Account" : "Switch and Restart";
  activate.disabled = isActive;
  activate.addEventListener("click", () => actions.activate(account.slug));
  actionsRow.appendChild(activate);

  const rename = document.createElement("button");
  rename.className = "button-secondary";
  rename.textContent = "Rename";
  rename.addEventListener("click", () => actions.rename(account.slug, account.label));
  actionsRow.appendChild(rename);

  const remove = document.createElement("button");
  remove.className = "button-danger";
  remove.textContent = "Delete";
  remove.disabled = isActive;
  remove.addEventListener("click", () => actions.remove(account.slug));
  actionsRow.appendChild(remove);

  article.appendChild(actionsRow);
  return article;
}

function setStatus(text, tone = "info") {
  const status = document.querySelector("#status");
  status.textContent = text;
  status.dataset.tone = tone;
}

async function render() {
  const state = await window.managerApi.getState();
  const activeAccount = state.desktop.activeAccount;
  const warningPanel = document.querySelector("#warning-panel");
  const warningText = document.querySelector("#warning-text");
  const desktopHome = document.querySelector("#desktop-home");
  const accountsRoot = document.querySelector("#accounts-root");
  const desktopExe = document.querySelector("#desktop-exe");

  desktopHome.textContent = state.desktop.desktopHome;
  desktopHome.title = state.desktop.desktopHome;

  accountsRoot.textContent = state.accountsRoot;
  accountsRoot.title = state.accountsRoot;

  desktopExe.textContent = state.desktop.executable || "Desktop executable not found";
  desktopExe.title = state.desktop.executable || "Desktop executable not found";

  document.querySelector("#account-count").textContent = String(state.desktop.accountCount);

  if (state.desktop.hasIdentityConflict) {
    document.querySelector("#active-email").textContent = "Running account conflicts with local credentials";
    document.querySelector("#active-plan").textContent = "-";
    document.querySelector("#active-label").textContent = "Conflict detected";
    document.querySelector("#active-known").textContent = "Runtime and auth state differ";
    warningPanel.classList.remove("warning-panel--hidden");
    warningText.textContent = `The currently running desktop account does not match the active auth.json snapshot. auth.json currently resolves to ${
      state.desktop.activeAccountFromAuth?.email || "an unknown account"
    }. Fully quit Codex Desktop, reopen it, confirm the account, and try again.`;
  } else {
    document.querySelector("#active-email").textContent = getAccountIdentity(activeAccount);
    document.querySelector("#active-plan").textContent = activeAccount
      ? activeAccount.plan || "unknown"
      : "-";
    document.querySelector("#active-label").textContent =
      state.desktop.activeAccountLabel || "Not imported";
    document.querySelector("#active-known").textContent = state.desktop.activeAccountKnown
      ? "Imported"
      : (activeAccount ? "Not imported" : "Not signed in");
    warningPanel.classList.add("warning-panel--hidden");
    warningText.textContent = "";
  }

  const list = document.querySelector("#accounts");
  list.innerHTML = "";

  const actions = {
    activate: async (slug) => {
      setStatus("Switching account and restarting Codex Desktop...", "warning");
      await window.managerApi.activateAccount(slug);
      await render();
      setStatus("Switch completed. Verify the account in Codex Desktop.", "success");
    },
    rename: async (slug, currentLabel) => {
      const nextLabel = window.prompt("Enter a new label", currentLabel || "");
      if (!nextLabel || !nextLabel.trim()) {
        return;
      }
      await window.managerApi.renameAccount(slug, nextLabel.trim());
      await render();
      setStatus("Account label updated.", "success");
    },
    remove: async (slug) => {
      const confirmed = window.confirm("Delete this saved account?");
      if (!confirmed) {
        return;
      }
      try {
        await window.managerApi.deleteAccount(slug);
        await render();
        setStatus("Account deleted.", "success");
      } catch (error) {
        await window.managerApi.showError(error.message);
      }
    },
  };

  for (const account of state.accounts) {
    list.appendChild(createAccountCard(account, activeAccount, actions));
  }

  renderTestReport();
  return state;
}

async function main() {
  document.querySelector("#import-current").addEventListener("click", async () => {
    try {
      setStatus("Importing the current desktop account...", "warning");
      await window.managerApi.importCurrent();
      await render();
      setStatus("Current desktop account imported into the vault.", "success");
    } catch (error) {
      setStatus(error.message, "danger");
      await window.managerApi.showError(error.message);
    }
  });

  document.querySelector("#run-switch-test").addEventListener("click", async () => {
    try {
      setStatus("Running the automated switch test...", "warning");
      lastTestResult = await window.managerApi.runSwitchTest();
      await render();
      setStatus(
        `Switch test passed: ${lastTestResult.from} -> ${lastTestResult.target} -> ${lastTestResult.final}`,
        "success",
      );
    } catch (error) {
      setStatus(error.message, "danger");
      await window.managerApi.showError(error.message);
    }
  });

  document.querySelector("#open-home").addEventListener("click", () => {
    window.managerApi.getState().then((state) => {
      window.managerApi.openPath(state.desktop.desktopHome);
    });
  });

  document.querySelector("#open-vault").addEventListener("click", () => {
    window.managerApi.getState().then((state) => {
      window.managerApi.openPath(state.accountsRoot);
    });
  });

  await render();
  setStatus("Ready.", "success");
}

main().catch(async (error) => {
  setStatus(error.message, "danger");
  await window.managerApi.showError(error.message);
});
