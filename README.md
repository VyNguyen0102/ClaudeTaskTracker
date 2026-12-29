# ClaudeTaskTracker

A four-column board (Todo, Doing, Finished, Done) for macOS where Claude Code clarifies your request, splits it into tasks, writes the code and shows test evidence. You answer questions and approve.

## Requirements

- Claude Code and `git` installed

Everything else happens in the app: signing in to Claude, installing GitHub CLI, signing in to GitHub and creating a repo.

## Open the app

Open `ClaudeTaskTracker.app`, or run from source with Node.js 22.12 or later:

```bash
npm install
npm start
```

## How it works

1. **Add project** and choose a folder. Follow the banner until it disappears.
2. **New request** (the button at the top of the Todo column): describe what you want. Drop or paste screenshots into it.
3. **Needs you** collects everything that waits for you. Each question has a suggested answer, and **Accept all suggestions** takes them all at once.
4. Tasks build themselves. Finished tasks also appear in **Needs you**, with test results and screenshots. Click **Approve and merge**, or **Send back** from the task.
5. **Chat** (Cmd+J) talks to Claude in the project folder, for anything without a button. It takes images too.

Merging does not change your own folder. Run `git pull` when you want the changes there, or ask in Chat.

## Safety

Claude edits files and runs only allowed commands on its own. Anything else asks first. Allowed commands such as `npm test` still run code Claude wrote, with your account's access, so review the list in **Settings**.

## Development

See [CLAUDE.md](CLAUDE.md) for commands and conventions, and [docs/SPEC.md](docs/SPEC.md) for the full behaviour. Data, logs and screenshots are stored in `~/Library/Application Support/ClaudeTaskTracker/`.
