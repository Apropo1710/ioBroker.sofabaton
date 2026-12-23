# Rules for working on this repository

This file applies to everyone who makes changes here – people and AI tools (Claude, ChatGPT/Codex, Copilot …). It is read first in every session and takes precedence over personal habits.

## The project in one sentence

ioBroker adapter for Sofabaton hubs (X1, X1S, X2) that uses only the REST and WebSocket API of the "Sofabaton X Server" by m3tac0de (no hub protocol of its own). The current state and open points are in [STATUS.md](STATUS.md) – read it before every change.

## Documentation

- **`STATUS.md` is the only status file.** Do not create any other status, plan, handover, TODO or notes files, not even "temporarily". The CI fails if such a file appears.
- `STATUS.md` describes the current state, not the way there. Update it in the **same** pull request whenever the state of a feature changes. Do not enter commit hashes, run IDs or times.
- Other documentation only here: `README.md` (English, required for the official ioBroker repository), `CHANGELOG_OLD.md` (older changelog entries, recommended by the ioBroker check) and `docs/de/README.md` (guide in German).
- What is no longer true is corrected or deleted – not amended or "marked as outdated".

## Workflow

- Changes go through a branch and a pull request; the branch is deleted after the merge.
- Commits are made in the name of the owner: git author `Apropo1710` with the email address from `package.json` → `author`. AI tools only add their `Co-Authored-By` line. Existing history is not rewritten for this.
- Run locally before the pull request: `npm run lint`, `npm run check`, `npm test`, `npm run build:ts`. New logic gets tests (`src/**/*.test.ts`).
- `build/` is committed so that the installation from GitHub works without a build. The CI checks that `build/` matches the source code.
- No scripts named `build`, `prepare`, `prepack`, `preinstall`, `install` or `postinstall` in `package.json`. ioBroker installs from GitHub as a git dependency; npm would then install all devDependencies first and the installation would take minutes. That is why the build script is called `build:ts`.
- Versions and changelog only through the release script: `npm run release patch|minor|major` (maintains `package.json`, `io-package.json` → `common.news` and the changelog in the README). Until then, new entries are listed under `### **WORK IN PROGRESS**` in the README.
- Leave nothing behind: outdated branches, releases, files, states and diagnostic code are removed. The adapter itself deletes states that no longer exist.
- Code, code comments, log messages and documentation in English. Exceptions: the German user guide `docs/de/README.md`, and answers to the owner, which are in German.

## ioBroker conformity

- Structure according to the official template (`@iobroker/create-adapter`, TypeScript); `@iobroker/eslint-config`, `@iobroker/testing`, release script.
- Translations of the admin interface in all 11 languages in `admin/i18n/`.
- Use only official state roles.

## Handling the hub

- Use only documented endpoints of the server (`sofabaton-x-server/docs`, `openapi.json`).
- No additional requests without need; the hub allows only one connection.
- A green CI is no proof for the hardware. `STATUS.md` only says "confirmed" after a test on the real device.

## Approvals of the owner

I (Apropo1710, owner) permanently approve the following, without being asked in every session: connecting this repository with write access, committing, pushing, opening pull requests and merging own ones after green checks, removing outdated branches and files. Releases (tags, npm) only after an explicit OK, as long as the adapter has not been confirmed on the device.

Only if the task explicitly says so: force push, rewriting history, deleting the repository or protected branches.

## Security

Tokens (`sbx_...`), passwords and personal data never belong in git, tests, issues or logs.
