const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const { DESKTOP_HOME, DESKTOP_PACKAGE_CACHE } = require("./constants");

const WINDOWS_PACKAGE_ROOT = "C:\\Program Files\\WindowsApps";
const PACKAGE_PREFIX = "OpenAI.Codex_";
const PACKAGE_SUFFIX = "_x64__2p2nqsd0c76g0";

function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) {
    return null;
  }

  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function readTextIfExists(filePath) {
  if (!fs.existsSync(filePath)) {
    return "";
  }

  try {
    return fs.readFileSync(filePath).toString("utf8");
  } catch {
    return "";
  }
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

function findDesktopAppServerBinary() {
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
    const probePath = path.join(
      WINDOWS_PACKAGE_ROOT,
      candidate.folder,
      "app",
      "resources",
      "codex.exe",
    );
    if (fs.existsSync(probePath)) {
      return probePath;
    }
  }

  return null;
}

function ensureAppServerProbeBinary() {
  const sourcePath = findDesktopAppServerBinary();
  if (!sourcePath) {
    return null;
  }

  const probeDir = path.join(os.tmpdir(), "codex-desktop-manager");
  fs.mkdirSync(probeDir, { recursive: true });
  const probePath = path.join(
    probeDir,
    `codex-desktop-probe-${process.pid}-${Date.now()}.exe`,
  );
  fs.copyFileSync(sourcePath, probePath);

  return probePath;
}

function collectLevelDbTexts(levelDbDir) {
  if (!fs.existsSync(levelDbDir)) {
    return [];
  }

  return fs
    .readdirSync(levelDbDir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .filter((entry) => /\.(log|ldb)$/i.test(entry.name) || entry.name.startsWith("MANIFEST"))
    .map((entry) => readTextIfExists(path.join(levelDbDir, entry.name)))
    .filter(Boolean);
}

function firstCapture(texts, pattern) {
  for (const text of texts) {
    const match = text.match(pattern);
    if (match && match[1]) {
      return match[1];
    }
  }

  return "";
}

function readDesktopPackageAccountMeta({ packageCachePath = DESKTOP_PACKAGE_CACHE } = {}) {
  const scopePath = path.join(packageCachePath, "sentry", "scope_v3.json");
  const scope = readJsonIfExists(scopePath);
  const scopeUser = scope?.scope?.user || {};
  const scopeText = scope ? JSON.stringify(scope) : "";
  const levelDbTexts = collectLevelDbTexts(
    path.join(packageCachePath, "Local Storage", "leveldb"),
  );
  const candidateTexts = [scopeText, ...levelDbTexts].filter(Boolean);

  const userId =
    scopeUser.id ||
    firstCapture(candidateTexts, /"chatgpt_user_id":"([^"]+)"/) ||
    firstCapture(candidateTexts, /"userID":"(user-[^"]+)"/);
  const accountId =
    firstCapture(candidateTexts, /"chatgpt_account_id":"([^"]+)"/) ||
    firstCapture(candidateTexts, /"account_id":"([0-9a-f-]{36})"/i);
  const email =
    scopeUser.email ||
    firstCapture(candidateTexts, /"email":"([^"]+@[^"]+)"/) ||
    firstCapture(candidateTexts, /\b([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})\b/i);
  const plan =
    firstCapture(candidateTexts, /"chatgpt_plan_type":"([^"]+)"/) ||
    firstCapture(candidateTexts, /"plan_type":"([^"]+)"/);
  const authProvider =
    scopeUser.authMethod ||
    firstCapture(candidateTexts, /"auth_provider":"([^"]+)"/);

  if (!userId && !accountId && !email) {
    return null;
  }

  return {
    email,
    accountId,
    userId,
    plan,
    authProvider,
  };
}

async function readDesktopAppServerAccountMeta() {
  const probePath = ensureAppServerProbeBinary();
  if (!probePath) {
    return null;
  }

  return new Promise((resolve) => {
    const child = spawn(
      probePath,
      ["app-server", "--listen", "stdio://", "--analytics-default-enabled"],
      {
        stdio: ["pipe", "pipe", "pipe"],
        env: {
          ...process.env,
          CODEX_HOME: DESKTOP_HOME,
        },
        windowsHide: true,
      },
    );

    let settled = false;
    let stdoutBuffer = "";

    function finish(value) {
      if (settled) {
        return;
      }

      settled = true;
      try {
        child.kill();
      } catch {
        // ignored
      }
      try {
        fs.rmSync(probePath, { force: true });
      } catch {
        // ignored
      }
      resolve(value);
    }

    child.stdout.on("data", (chunk) => {
      stdoutBuffer += chunk.toString("utf8");
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) {
          continue;
        }

        try {
          const message = JSON.parse(trimmed);
          const account = message?.result?.account;
          if (message.id === "acct-1" && account?.type === "chatgpt") {
            finish({
              email: account.email || "",
              accountId: "",
              userId: "",
              plan: account.planType || "",
              authProvider: "chatgpt",
            });
            return;
          }
        } catch {
          // ignored
        }
      }
    });

    child.on("error", () => finish(null));
    child.on("exit", () => finish(null));

    child.stdin.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: "init-1",
        method: "initialize",
        params: {
          clientInfo: {
            name: "codex-desktop-manager",
            title: "Codex Desktop Manager",
            version: "0.1.0",
          },
          capabilities: null,
        },
      })}\n`,
    );
    child.stdin.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: "acct-1",
        method: "account/read",
        params: {
          refreshToken: true,
        },
      })}\n`,
    );

    setTimeout(() => finish(null), 5000);
  });
}

async function readCurrentDesktopAccountMeta() {
  const packageMeta = readDesktopPackageAccountMeta() || {};
  const appServerMeta = (await readDesktopAppServerAccountMeta()) || {};
  const hasRunningIdentity = Boolean(packageMeta.userId || packageMeta.accountId);

  const meta = {
    email: hasRunningIdentity ? (packageMeta.email || "") : (appServerMeta.email || packageMeta.email || ""),
    accountId: packageMeta.accountId || "",
    userId: packageMeta.userId || "",
    plan: packageMeta.plan || appServerMeta.plan || "",
    authProvider: appServerMeta.authProvider || packageMeta.authProvider || "",
  };

  if (!meta.email && !meta.accountId && !meta.userId && !meta.plan) {
    return null;
  }

  return meta;
}

module.exports = {
  readCurrentDesktopAccountMeta,
  readDesktopAppServerAccountMeta,
  readDesktopPackageAccountMeta,
};
