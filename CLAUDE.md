# ClaudeTaskTracker

Electron app for macOS. A four-column board (Todo, Doing, Finished, Done) where Claude Code clarifies requests, splits them into tasks, builds each one as a PR and shows test evidence. The user answers questions and approves.

## Language

**English only.** This covers UI text, code, comments, tests, docs, prompts, task specs, branch names, commit messages, and PR titles and descriptions, even when the request is written in another language. A test fails if Vietnamese text appears in `src/`. Exceptions: `src/ui/search.js` handles Vietnamese letters, and test data may need them.

Replies to the user in chat may be in the user's language.

## Commits and PRs

- Short imperative subject, for example `Add search box to the board`. No trailing period.
- One purpose per commit. Explain why in the body when it is not obvious.
- Task branches are named `task/<key>-<slug>`. The app pushes them and opens the PR.

## Commands

```bash
npm install
npm start          # run the app
npm test           # gates and full flow, with fake Claude and GitHub
npm run test:ui    # click through the real window and take screenshots
npm run test:board-search  # board search in the real window. Run after board UI changes
npm run pack       # build the .app into dist/
```

Run `npm test` before every commit. Run `npm run test:ui` after UI changes.

## Layout

| Path | Role |
|---|---|
| `src/core/gates.js` | The rules for moving between columns. Pure functions |
| `src/core/service.js` | State, sessions, questions, chat, tests, evidence, merge |
| `src/core/setup.js` | Sign-in, GitHub CLI download, repo creation, environment checks |
| `src/core/mcp.js` | Local MCP server and tool definitions |
| `src/core/prompts.js` | Everything Claude is told |
| `src/core/claude.js` | Starts Claude Code and reads its output |
| `src/ui/` | Plain HTML, CSS and JS. No framework, no build step |
| `test/fixtures/` | Fake `claude` and `gh` |

The full behaviour is in `docs/SPEC.md`. Keep it in step with the code.

## Rules that must not break

- The app decides column moves, never Claude. No MCP tool may approve or merge.
- The app runs the tests itself. Claude's word is not evidence, except for tests marked manual, which the user confirms.
- A spec is locked while its task is in Doing.
- Test commands run without a shell and must match the project's allow list.
- Escape everything shown in the UI with `h()`.
- The MCP server listens on 127.0.0.1 only, with a token per session.

## Making it easy for the user

- The user should mostly click. Every question has 2 to 4 options, one marked as suggested, with a reason.
- Anything the user must do has a button in the app. Never send them to a terminal.
- Images can be added wherever the user writes a longer text: picked, pasted or dropped.
- Errors say what happened and what to do next, and stay on screen until dismissed.
