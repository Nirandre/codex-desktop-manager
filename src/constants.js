const path = require("path");
const os = require("os");

const DESKTOP_HOME =
  process.env.CODEX_DESKTOP_HOME ||
  path.join(os.homedir(), ".codex-desktop-app");
const ACCOUNTS_ROOT =
  process.env.CODEX_DESKTOP_ACCOUNTS_ROOT ||
  path.join(os.homedir(), ".codex-desktop-accounts");
const DESKTOP_PACKAGE_CACHE = path.join(
  os.homedir(),
  "AppData",
  "Roaming",
  "Codex",
);
const ACTIVE_AUTH_PATH = path.join(DESKTOP_HOME, "auth.json");
const ACTIVE_CONFIG_PATH = path.join(DESKTOP_HOME, "config.toml");
const ACTIVE_GLOBAL_STATE_PATH = path.join(DESKTOP_HOME, ".codex-global-state.json");
const ACCOUNTS_INDEX_PATH = path.join(ACCOUNTS_ROOT, "accounts.json");
const PACKAGE_AUTH_RELATIVE_PATHS = [
  "Network\\Cookies",
  "Network\\Cookies-journal",
  "Local Storage\\leveldb",
  "Session Storage",
  "SharedStorage",
  "SharedStorage-wal",
  "Preferences",
  "Local State",
];

module.exports = {
  DESKTOP_HOME,
  ACCOUNTS_ROOT,
  DESKTOP_PACKAGE_CACHE,
  ACTIVE_AUTH_PATH,
  ACTIVE_CONFIG_PATH,
  ACTIVE_GLOBAL_STATE_PATH,
  ACCOUNTS_INDEX_PATH,
  PACKAGE_AUTH_RELATIVE_PATHS,
};
