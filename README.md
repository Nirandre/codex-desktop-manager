# Codex Desktop Multi-Account Manager

Switch between Codex Desktop accounts on Windows without throwing away your existing desktop conversation history.

This project is built for a very specific workflow: you want one shared Codex Desktop history store, but you also want to move between multiple saved accounts when you need to change quota, identity, or workspace context.

## Why this exists

Codex Desktop does not provide a clean built-in multi-account switcher for power users who:

- keep multiple Codex / ChatGPT accounts
- want to preserve one shared desktop history
- do not want to log out and rebuild local state every time
- prefer a local desktop utility over a hosted service

This manager keeps a single shared desktop home for history, snapshots the account-specific runtime state, and performs a full desktop restart on every switch so the result is predictable.

## What it does

- Detects the currently active Codex Desktop account
- Imports the current desktop account into a local account vault
- Stores per-account `auth.json` plus desktop runtime state
- Switches between saved accounts and fully restarts Codex Desktop
- Includes a built-in switch smoke test after two accounts have been imported

## How it works

The project separates **shared history** from **account-specific state**:

- Shared history lives in one Codex desktop home
- Each saved account gets its own snapshot in the account vault
- Switching restores that snapshot and restarts Codex Desktop

This means you get one consistent desktop history while still being able to change which account is active.

## Default paths

By default the manager uses:

- Shared Codex home: `%USERPROFILE%\.codex-desktop-app`
- Account vault: `%USERPROFILE%\.codex-desktop-accounts`
- Desktop runtime state: `%USERPROFILE%\AppData\Roaming\Codex`

You can override the first two with environment variables:

- `CODEX_DESKTOP_HOME`
- `CODEX_DESKTOP_ACCOUNTS_ROOT`

## Quick start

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
6. Click `Run Switch Test (after importing two accounts)` once at least two accounts are imported.

## Account vault layout

Each saved account folder contains:

- `auth.json`
- `meta.json`
- `desktop-package-state/`

`desktop-package-state/` stores the runtime state needed to keep the desktop UI and account context aligned after switching.

## Limitations

- Windows only
- Codex Desktop only
- Manual account switching only
- No OAuth takeover
- No automatic balancing or background account rotation

## Development

Run tests with:

```powershell
npm test
```

## License

MIT
