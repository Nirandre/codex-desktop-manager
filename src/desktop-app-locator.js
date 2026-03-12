const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const APP_PACKAGE_NAME = "OpenAI.Codex";
const APP_ID = "shell:AppsFolder\\OpenAI.Codex_2p2nqsd0c76g0!App";

function runPowerShellSync(command) {
  try {
    return execFileSync(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", command],
      { encoding: "utf8", windowsHide: true },
    ).trim();
  } catch {
    return "";
  }
}

function getDesktopInstallLocation() {
  const installLocation = runPowerShellSync(
    "(Get-AppxPackage OpenAI.Codex -ErrorAction SilentlyContinue | Sort-Object Version -Descending | Select-Object -First 1 -ExpandProperty InstallLocation)",
  );
  if (!installLocation || !fs.existsSync(installLocation)) {
    return null;
  }

  return installLocation;
}

function findDesktopExecutable() {
  const installLocation = getDesktopInstallLocation();
  if (!installLocation) {
    return null;
  }

  const exePath = path.join(installLocation, "app", "Codex.exe");
  return fs.existsSync(exePath) ? exePath : null;
}

function findDesktopAppServerBinary() {
  const installLocation = getDesktopInstallLocation();
  if (!installLocation) {
    return null;
  }

  const appServerPath = path.join(installLocation, "app", "resources", "codex.exe");
  return fs.existsSync(appServerPath) ? appServerPath : null;
}

function getDesktopRuntimeRoots() {
  return [
    path.join(os.homedir(), "AppData", "Roaming", "Codex"),
    path.join(
      os.homedir(),
      "AppData",
      "Local",
      "Packages",
      `${APP_PACKAGE_NAME}_2p2nqsd0c76g0`,
      "LocalCache",
      "Roaming",
      "Codex",
    ),
  ];
}

function getRuntimeRootScore(rootPath) {
  if (!fs.existsSync(rootPath)) {
    return { score: -1, mtime: 0 };
  }

  let score = 0;
  let mtime = 0;
  const interestingPaths = [
    path.join(rootPath, "sentry", "scope_v3.json"),
    path.join(rootPath, "Network", "Cookies"),
    path.join(rootPath, "Local Storage", "leveldb"),
  ];

  for (const filePath of interestingPaths) {
    if (fs.existsSync(filePath)) {
      score += 1;
      try {
        mtime = Math.max(mtime, fs.statSync(filePath).mtimeMs);
      } catch {
        // ignored
      }
    }
  }

  return { score, mtime };
}

function getBestDesktopRuntimeRoot() {
  const roots = getDesktopRuntimeRoots()
    .map((rootPath) => ({
      rootPath,
      ...getRuntimeRootScore(rootPath),
    }))
    .filter((entry) => entry.score >= 0)
    .sort((left, right) => {
      if (left.score !== right.score) {
        return right.score - left.score;
      }
      return right.mtime - left.mtime;
    });

  if (roots.length > 0) {
    return roots[0].rootPath;
  }

  return getDesktopRuntimeRoots()[0];
}

module.exports = {
  APP_ID,
  findDesktopAppServerBinary,
  findDesktopExecutable,
  getBestDesktopRuntimeRoot,
  getDesktopInstallLocation,
  getDesktopRuntimeRoots,
};
