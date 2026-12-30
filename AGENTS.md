# AGENTS.md

- Run Cargo through cargo gc: `cargo gc build`, `cargo gc test`, `cargo gc clippy`, and so on.

## Releases

Release with CalVer `YYYY.M.PATCH`: the four-digit year, the month without a leading zero (1-12), and a PATCH that starts at 0 for the first release of a month and goes up by 1 for each later release that month. The first release of December 2026 is `2026.12.0`, the next one that month is `2026.12.1`. Do not use SemVer versions such as `0.1.0` for a release.

A release sets the same version in `apps/fluffy-github/package.json`, `apps/fluffy-github/src-tauri/Cargo.toml` (and the `fluffy-github` entry of `Cargo.lock`) and `apps/fluffy-github/src-tauri/tauri.conf.json`, is committed as `Release fluffy-github <version>`, and tags that commit `v<version>`. Release only when the user asks.
