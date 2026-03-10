# Codex Desktop Multi-Account Manager

Windows desktop utility for switching Codex Desktop accounts while keeping one shared conversation history.

## Overview

This project is designed for users who want:

- one shared Codex Desktop history store
- multiple saved accounts
- manual account switching without losing conversation history
- a full desktop restart on each switch for predictable behavior

## Features

- Detect the current active Codex Desktop account
- Import the current desktop account into a local vault
- Save both `auth.json` and desktop runtime state per account
- Switch between saved accounts and fully restart Codex Desktop
- Run a built-in switch smoke test after importing two accounts

## Default paths

The app uses these defaults:

- Shared Codex home: `%USERPROFILE%\\.codex-desktop-app`
- Account vault: `%USERPROFILE%\\.codex-desktop-accounts`
- Desktop runtime state: `%USERPROFILE%\\AppData\\Roaming\\Codex`

You can override the first two defaults with:

- `CODEX_DESKTOP_HOME`
- `CODEX_DESKTOP_ACCOUNTS_ROOT`

## Run locally

```powershell
git clone <your-repo-url>
cd codex-desktop-manager
npm install
npm start
```

## Usage

1. Sign in to the target account in Codex Desktop.
2. Open this manager.
3. Click `Import Current Desktop Account`.
4. Repeat for any additional accounts.
5. Click `Switch and Restart` on any saved account card.
6. Click `Run Switch Test (after importing two accounts)` after at least two accounts are imported.

## Account vault layout

Each saved account folder contains:

- `auth.json`
- `meta.json`
- `desktop-package-state/`

The `desktop-package-state/` snapshot stores runtime state required to keep the desktop UI and account context aligned after switching.

## Development

Run tests with:

```powershell
npm test
```

## Scope

- Windows only
- Desktop local workflow only
- No OAuth takeover
- No automatic balancing or background account rotation
