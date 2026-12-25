---
title: Pull requests
description: Title a pull request, prepare it for review, get it merged and understand how Dependabot updates merge on their own.
sidebar:
  order: 4
---

This page explains how to title and prepare a pull request, how it gets reviewed and merged, and how dependency updates flow in.

## Write the title

Every pull request title follows [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/): `type(scope): description`. The scope is optional. Add `!` before the colon for a breaking change. The **Conventional PR title** check fails any other title.

| Title                                    | What it says                    |
| ---------------------------------------- | ------------------------------- |
| `fix(backend): handle a missing session` | A bug fix in the backend        |
| `feat(web): add keyboard controls`       | A new feature in the web client |
| `docs: explain saved browser sessions`   | A docs change with no scope     |
| `feat(api)!: remove the old route`       | A breaking change               |

Use one of these types:

| Type                   | Use it for                                  |
| ---------------------- | ------------------------------------------- |
| `feat`                 | A new feature                               |
| `fix`                  | A bug fix                                   |
| `perf`                 | A performance improvement                   |
| `refactor`             | A code change that doesn't change behaviour |
| `docs`                 | Documentation only                          |
| `test`                 | Tests only                                  |
| `build`, `ci`, `chore` | Build tooling, CI workflows and maintenance |
| `style`                | Formatting only                             |
| `revert`               | Undoing an earlier change                   |

The title matters beyond the check. Desktop release notes group merged changes by type.

## Prepare the pull request

- **Keep it focused** on one change, and fill in the template.
- **Explain why** the change is needed and how you tested it. Add screenshots or a short video for UI changes. For a new feature, make a [feature video](/contribute/feature-videos/).
- **Call out safety-sensitive changes.** Changes to approvals, the trust check, Vault, sign-in, the sandbox or owner isolation get a closer review and need tests.
- **Keep secrets out.** No keys, credentials, real accounts or private content in code, tests, logs or screenshots.
- **Follow the existing style.** Mates' code has no comments or JSDoc, and its docs use short, plain sentences.

The template's checklist asks you to review the change, take responsibility for it, and list the checks that apply. That applies whether you or a coding agent wrote it. Documentation and media changes do not need application tests or builds. See [Checks and tests](/contribute/checks-and-tests/) to choose the checks.

## Review and merge

```mermaid
flowchart LR
  open([Open the PR]):::accent --> ci[CI and<br/>title check]
  ci --> review[Maintainer<br/>review]
  review --> merge[Squash merge<br/>to main]:::go
  merge --> after[Next desktop release<br/>or server update]:::muted
```

- Workflows from first-time contributors start after a maintainer approves them.
- A maintainer reviews every change.
- Use a squash merge for a normal pull request. Merge commits are also allowed. Rebase merges are turned off.
- Keep the pull request title as the commit title when you merge.

:::note[For maintainers]
Require **Conventional PR title** in the status checks for `main`. In the merge settings, use the pull request title and a blank body for both squash merges and merge commits. In the Actions settings, keep the default workflow permissions read-only; every workflow declares the permissions it needs.
:::

## From merge to release

Merged changes reach desktop users in the next desktop release. Once this repository has a [release workflow](/contribute/desktop-releases/), a maintainer runs **Release desktop**, merges its version pull request, and CI publishes one GitHub release. Installed Mac and Windows apps then update on their own. Linux x64 preview users install the next Flatpak bundle. See [Desktop releases](/contribute/desktop-releases/). Self-hosted servers follow the [server update procedure](/deploy/server-operations/); merging does not update a running server.

## Dependency updates

[Dependabot](https://github.com/soumyacodes007/mates/blob/main/.github/dependabot.yml) checks for updates every Monday at 06:00 Europe/Lisbon. It covers npm packages in the app, the desktop app and the docs site, GitHub Actions, Dockerfiles and Compose images.

| Rule     | What it does                                                                                                                                                                 |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cooldown | A version update waits until the release is at least three days old. Security updates don't wait.                                                                            |
| Grouping | Related npm packages update together, such as Pi, Tiptap, the chat SDK, React and Tailwind. Patch and minor updates to one Docker image share a pull request across folders. |
| Limits   | Up to 10 open version-update pull requests per ecosystem. Security updates have a separate limit set by GitHub.                                                              |

A person reviews and merges every update, after its checks pass. A passing CI run lowers the risk of an update, but it doesn't guarantee compatibility.

:::caution[Not every pin is covered]
Dependabot doesn't update Python packages installed inline in Dockerfiles, tools downloaded by pinned workflow commands, or the desktop runtime's custom build lock. Update those by hand. It also skips `@composio/client`, which must match the exact version `@composio/core` depends on: change both together.
:::

## Related resources

- [Contribute to Mates](/contribute/)
- [Checks and tests](/contribute/checks-and-tests/)
- [Desktop releases](/contribute/desktop-releases/)
- [Write docs](/contribute/write-docs/)
