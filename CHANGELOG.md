# Changelog

## [Unreleased]

### Fixed

- CLAUDE.md now imports AGENTS.md, so Claude Code loads the repository rules.

## [0.3.1] - 2026-12-22

### Added

- Add Context7 and DeepWiki documentation badges to the README.

### Changed

- CI installs an exact Codex CLI version (0.177.4) instead of `latest`, which can resolve during a publish before the platform binary package exists and break the scratch BB.

## [0.3.0]

### Added

- Auto-settle waits can be 30 minutes, 1 hour, 6 hours, 1 day, 7 days, or a custom 5 to 129600 minutes. A wait saved in days converts to minutes once, and a value that matches no preset shows as Custom.

### Changed

- New installs settle inactive threads after 1 day instead of 7 days. Existing installs keep their saved wait, or 7 days if they never changed it.
- Settle waits are now saved in minutes. Rolling back to an older version after upgrading resets the wait to that version's 7-day default; other settings are kept.
- The marketplace listing guide now describes self-publishing from releases; the registry pull request and range-bump steps were removed.
- `package.json` sets the listing category and screenshots from the release instead of the legacy registry entry.
- Development and tests use stable bb 0.52.0 and its plugin SDK 0.6.255 instead of a nightly bb, with the same behavior for users. The test fixtures fill the thread fields that SDK 0.6.255 requires, so the daily bb compatibility check passes again.
- A child thread's header names its parent with a standard header button: an arrow-up-left icon and "Parent: <title>", with long titles shortened and the full title in the tooltip. On a narrow header bb moves it into the thread menu. It replaces the round chip, so the parent's status disc or provider icon no longer shows there, and `bb plugin build` no longer warns about the retired header slot.

## [0.2.1] - 2026-12-02

### Changed

- The type check now builds against BB plugin SDK 0.6.214, with the same behavior for users.
- The README documents installing from GitHub with a version range, so `bb plugin update` takes new releases and keeps your settings.

## [0.2.0]

### Fixed

- Settle marks the settled thread and its settled children read, so a finished thread you never opened stops showing as unread. Undo makes them unread again unless bb recorded a new read since.

### Added

- The row's right-click menu shows thread actions that other plugins add, such as bb's thread notifications, each in the section of its group. bb's native thread list's Move to section stays out, because Thread Inbox does not show those sections.
- A "BB compat" workflow that runs the type check and scratch smoke test daily against the latest stable BB and reports a failure in a `bb-compat` issue.

### Changed

- The e2e seeds tolerate any provider notification that BB does not map (`provider/unhandled`), so a newer Codex CLI cannot fail them. Agent output and provider errors still fail them.
- CI installs the latest Codex CLI for the Browser e2e and BB compat runs instead of a pinned version. The e2e error text and `e2e/README.md` no longer name a version.
- Added the live BB Marketplace badge and installation command, and updated the listing documentation.

### Removed

- The inherited `scripts/bb-compat` tooling and its never-run `bb compatibility` and `bb bump` workflows. The shared "BB compat" workflow from `ysskrishna/bb-plugin-ci` replaces them.

## [0.1.1]

### Changed

- Standardized the package, plugin ID, routes, browser storage, and marketplace entry on `bb-thread-inbox`.
- Renamed the CLI to `bb thread-inbox` and removed the obsolete runtime names.
- Cleaned generated bundles before builds so retired entry points are not carried into packages.
- Updated installation and marketplace instructions for the first marketplace release.

## [0.1.0]

Initial release of Thread Inbox for BB.

- Working, Active, and Settled sections with live status and recent-return ordering.
- Always-visible Search threads control that opens BB's native search, including settled conversations.
- Settle, Un-settle, Undo, Snooze, and Wake with keyboard and touch support.
- Automatic settling for inactivity and merged or closed pull requests, with busy, queue, question, pin, and child protections.
- Light and dark themes, aligned settings, project filtering, and optional compact cards.
- Existing filing data and saved project appearance are preserved.
- Tag-based GitHub Releases, security reporting, and installation documentation.
