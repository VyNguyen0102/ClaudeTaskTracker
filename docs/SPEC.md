# ClaudeTaskTracker: Specification

Matches app version 0.2.0.

## 1. Goal

A macOS app that manages coding tasks created and carried out by Claude. The user gives a request, answers questions and approves results. Claude clarifies, splits the work and writes code. The app opens PRs, runs tests and stores evidence.

Main rule: **the app decides when a task moves, not Claude.** Claude can only ask. The app checks the conditions and says what is missing.

Not included: running several builds of one project at once, multiple users, cloud sync, Git hosts other than GitHub.

## 2. Terms

| Term | Meaning |
|---|---|
| Project | A folder that is a git repo with a GitHub remote |
| Request | What the user asked for. It becomes one or more tasks |
| Task | One card, one branch, one PR |
| AC | Acceptance criterion: Given / When / Then |
| TC | Test case. Belongs to at least one AC |
| Evidence | Screenshots and a log tied to one TC and one commit |

## 3. Task life cycle

```mermaid
stateDiagram-v2
    [*] --> Todo: Claude creates the task
    Todo --> Doing: Gate 1 passes, automatic
    Doing --> Finished: Gate 2 passes, automatic
    Finished --> Done: Gate 3 passes and the user approves
    Doing --> Todo: Requirement is wrong or changed
    Finished --> Doing: Sent back, does not meet the requirement
    Finished --> Todo: Sent back, requirement changed
    Todo --> Closed: The user closes it
    Closed --> Todo: The user reopens it, Gate 1 again
    Done --> [*]
```

A request is `interviewing` until Claude splits it into tasks (`planned`). A failed interview sets it to `error`. A request in `interviewing` or `error` can be closed and reopened.

**Close.** The user can close a Todo task (`closeTask`) or a request that has no tasks yet (`closeRequest`). Closing sets `closed_at`, stops the item's sessions, cancels all its open questions (waiting permission callers get a deny) and logs `Close`. A closed task keeps `col='todo'`, and links where other tasks depend on it are deleted. Closed items leave the board and the chat's `get_board`; `snapshot().closed` lists them newest first as `{ type, id, key, title, closed_at }` (a request has no key, its title is its first line). Gate 1, the session queue and resume on restart skip them. Change, Hold, Retry and the chat tools reject them, and `create_tasks` or `update_task_spec` calls still in flight write nothing. `reopenTask` clears `closed_at`, logs `Reopen` and sends the task through Gate 1 again; removed dependency links stay removed. `reopenRequest` sets the request back to `interviewing` and starts a new interview with the full request text and images. No MCP tool can close or reopen.

## 4. Gate 1: Todo to Doing

Automatic when every condition holds and no other task of the project is being built.

| Id | Condition | Checked by |
|---|---|---|
| G1-1 | No unanswered questions | App |
| G1-2 | At least one AC, each with Given, When and Then | App |
| G1-3 | Every AC has a TC | App |
| G1-4 | Every TC has a precondition, steps, expected result, evidence type and an allowed command | App |
| G1-5 | Workflow decision with a reason, and a diagram that renders if one is needed | App |
| G1-6 | Nothing ambiguous, unreasonable or contradictory | Independent review |
| G1-7 | Dependencies are Done | App |
| G1-8 | Not on hold | App |

A workflow is needed with two or more roles or systems, business branches, several states, or async work, retries or rollback.

**Description format.** Claude writes a task's description in Markdown with the sections `## Goal`, `## Changes`, `## Out of scope` and `## Notes`, in that order. Goal is 1 to 2 sentences. Changes and Notes are bullets, at most 8 each. Out of scope is bullets or `- None`; Notes may be `- None`. Each bullet holds one idea in at most 25 words, with file paths and code names in backticks. The prompts and the tool hints ask for this; the app does not block a description that breaks it.

**Independent review.** A separate read-only Claude session looks for mistakes in the spec. Each issue is either fixed by the spec writer or asked to the user. Later rounds check that earlier issues are solved. A description missing a section or breaking the bullet limits is always a fix issue, also in later rounds. After five rounds without passing, the user chooses between fixing it as suggested and continuing.

When a task enters Doing its spec is **locked**. Changing it sends the task back to Todo and through Gate 1 again.

## 5. Gate 2: Doing to Finished

| Id | Condition |
|---|---|
| G2-1 | A PR is open |
| G2-2 | Every TC has a result |
| G2-3 | Every TC passes |
| G2-4 | Every TC has a screenshot |
| G2-5 | The evidence belongs to the PR's latest commit |
| G2-6 | The project's own test command passes, if set |
| G2-7 | The PR has no conflicts |
| G2-8 | There is a change summary |

Claude sends the change summary with `request_finish`, as a Markdown bullet list of at most 6 bullets, each at most 25 words. The app does not check the format.

**The app runs the test commands itself.** For UI tests, the test saves images to `CTT_EVIDENCE_DIR` during that run. For the rest, the app draws a terminal image from the real output and keeps the log. A new commit makes old results invalid.

A TC that cannot be automated states why in the spec. Claude submits an image, and the user confirms it at Gate 3.

After three failed test runs, Claude must ask the user before trying again.

## 6. Gate 3: Finished to Done

| Id | Condition |
|---|---|
| G3-1 | The tests run are exactly the tests defined |
| G3-2 | Every AC has passing tests with screenshots |
| G3-3 | The PR is still the tested commit |
| G3-4 | Claude-reported tests are confirmed by the user |

The user then approves, and the app squash-merges the PR and removes the branch. If the merge fails, the task stays in Finished with the reason.

## 7. What the user sees

- **Needs you**: questions, permission requests and finished tasks from all projects. Every question has 2 to 4 options with one marked **Suggested** and a reason. **Accept all suggestions** answers them at once. Permission requests carry no suggestion. After the last item is handled, the app returns to the project it belonged to.
- **Board**: four columns. The board fills the window height and each column scrolls on its own; its title and count stay pinned at the top, the page header never moves, and a column keeps its scroll position across repaints. When the window is too narrow for four columns, the board scrolls sideways. The header holds the project name, the search box, Pause, Settings and Chat. The **New request** button is not in the header: it is a full-width primary button right under the Todo title, above request cards and tasks. It is sticky, so it stays pinned under the Todo title while Todo scrolls, and it shows when Todo is empty or the search matches nothing. Other columns have no such button. Permission requests, questions and approvals can be answered on the card and in the banner. Dragging a card cannot skip a gate; it shows what is missing. A search box filters cards by key or title while typing, ignoring case and Vietnamese accents. While filtering, column counts read "matches/total" and a column with tasks but no match says "No matching tasks". New request cards are never filtered. The query is cleared when another project opens. Repaints wait while an IME composition (Telex, VNI) is active in the focused area.
  - **Close and reopen**: a Todo task's detail panel has a **Close task** button; tasks in Doing, Finished and Done have none. Request cards with status `interviewing` or `error` have a **Close request** button (`data-act="close-req"`, separate from the drawer's ✕). There is no confirm dialog, since Reopen undoes it. Closing a task closes its panel and shows the toast "Closed <KEY>"; closing a request shows "Closed request". A rejected call shows its message in the error toast, which stays until clicked, and nothing moves. Under New request, **Show closed (N)** appears when the project has N > 0 closed items. It expands a list of all closed tasks and requests, newest close (`closed_at`) first, each with its key and title, or "Request" and the request's first line, and a **Reopen** button. The label then reads **Hide closed (N)**. Reopening brings a task back as a Todo card and a request back as a request card that is interviewing again. The list closes when the last item is reopened or another project opens. Search does not filter the closed list.
- **Working crab**: a card in Doing shows a small animated pixel-art crab (role img, label "Working") and a **Working** chip next to its status label ('Needs answer', 'Needs permission', 'Queued' or 'Running'). Both are hidden when the task has an error (label 'Error' or 'Waiting for GitHub') or the project is paused, and never appear in Todo, Finished or Done. They follow every board render. The crab walks a few pixels left and right in a 1.2 s loop and stands still when Reduce motion is on.
- **Task**: overview with gate conditions, criteria and tests, workflow, evidence, log. On the Overview tab, Description and Change summary are rendered as Markdown (`src/ui/markdown.js`, `renderMarkdown`) in a `.md` container: headings `#` to `###`, `-`/`*` and `1.` lists, `**bold**`, `*italic*`, `` `code` ``, fenced code blocks and blank-line paragraphs. All text is escaped first, raw HTML shows as text, and links are not parsed: link syntax stays as raw text with no `<a>`. Headings inside the text are never larger than the Overview section titles. Plain-text descriptions show as paragraphs. The Original request stays plain text. Actions: Request change, Hold, Close task (Todo only), Stop, Retry, Send back, Approve and merge. The detail panel closes with Escape, its ✕ button, or a click outside it: on the visible board, the board header title, the chat panel or the toast. The clicked control still runs its action. A click on a card opens that card's detail instead, also when it is the open task. Clicks inside the panel, inside an open dialog or on its backdrop, and presses that start or end inside the panel keep it open, as does dragging a card. Banners are covered by the panel, and the drag areas of the sidebar and header never receive clicks.
- **Evidence viewer**: a click on an evidence thumbnail opens the picture in a dialog with **Previous** and **Next** buttons and a counter such as "2 / 5". The arrows move through all evidence images of the task in Evidence table order, taken from the task data: test cases in spec order, each run's images first to last, then the Project tests run. They stop at the ends: Previous is disabled on the first image, Next on the last, and both with one image. The Left and Right arrow keys do the same, but only while this viewer is the open dialog; elsewhere they keep their normal behaviour. Each image id is requested once: the thumbnails and the viewer share the same pending request. The viewer `<img>` carries the image id in `data-id`, and a result that arrives after the user moved to another image is ignored. An image that fails to load still counts: the viewer stays open and shows "Could not load this image. Try the next one or close." in its place. The attachment viewer has no arrows and no counter. Next to the image, the evidence panel (`[data-evidence-panel]`) says what to verify: the test case ID, title and expected result, then every AC the test case lists with its Given, When and Then, in the test case's order. An AC ID that is not in the spec's criteria still shows, with the text "AC not found". For an image of the Project tests row the panel only reads "Project tests: the full project test suite passed" or "... failed", following that run's result, and shows no AC. The panel follows the arrows. It is 300px wide and scrolls on its own when its content is taller than the dialog, so the image keeps its size and stays fully visible. All its text is escaped. Attached images (request, chat, spec) open without a panel.
- **Images**: Chat, New request, Request change and Send back accept up to 10 PNG, JPG, GIF or WebP images of 20 MB each, picked, pasted or dropped. Dropping images on the board opens New request. They are stored in the app's data folder, and Claude opens them with its Read tool.
- **Image viewer**: evidence images (Evidence tab) and attached images (Overview tab) open in `#modal`. An attached image viewed from an open form (New request, Request a change, Send back) opens in a second, nested viewer on top of it, so the form keeps its text and attachments. Both viewers (`dialog.viewer`) have a Close button and close with it, with Escape, or with a backdrop click: the press and the release must both land outside the dialog's bounding box. The dialog's padding and the space around the Close button belong to the dialog. Clicks on the image or text, and drags that start or end inside the dialog, keep it open. Closing the nested viewer closes only that viewer. Other dialogs (forms, Settings, sign-in) never close on a backdrop click, so typed text is never lost.
- **Banners**: up to three banners float in a stack (`#banners`) at the bottom-right of the board: the ask banner (a permission request with Allow/Deny, or "Claude has N questions"), the sign-in banner (View opens the sign-in dialog) and the next setup step with a button (Claude and GitHub sign-in, GitHub CLI, repo creation, unpushed commits). The stack is fixed 20px from the window bottom and 20px from the right edge of the board, or of the chat panel when it is open, at most 420px wide. It takes no space, so the board never moves when a banner comes or goes. The board gets bottom padding so the last card scrolls above the stack, and the toast moves up so it does not cover the stack. The stack sits below the task drawer, dialogs and the toast.
  - Order: newest on top. Each banner has a key (`perm:<question id>`, `questions`, `login`, `setup`) and the time it was first shown, which stays the same across repaints. When the ask banner turns from the summary into a permission request, or into another request, it is a new banner and goes to the top. A key that is no longer shown loses its time; when it comes back it is new. Equal times keep the order ask, sign-in, setup. The rules live in `src/ui/banners.js`.
- **Chat**: a conversation with Claude Code in the project folder, for anything without a button. It can read the board, start requests, revise, hold and retry tasks. It cannot approve or merge through the app's tools and is told never to.

Everything in the app, the code and GitHub is in English. Chat replies use the user's language.

## 8. Architecture

```mermaid
flowchart LR
    User --> UI[Electron window]
    UI --> Core[Gate rules and state]
    Core --> DB[(SQLite)]
    Core --> Runner[Session and test runner]
    Runner -->|claude -p| Claude[Claude Code]
    Claude -->|local HTTP MCP| MCP[MCP server in the app]
    MCP --> Core
    Runner --> Git[git and gh]
    Git --> GitHub
```

| Session | Can do | MCP tools |
|---|---|---|
| Interview | Read | `get_context`, `ask_user`, `create_tasks` |
| Refine | Read | `get_context`, `ask_user`, `update_task_spec` |
| Review | Read | `get_context`, `submit_review` |
| Build | Edit its worktree, run allowed commands | `get_context`, `ask_user`, `open_pr`, `run_test_cases`, `attach_evidence`, `request_finish`, `return_to_todo` |
| Chat | Edit the project folder, run allowed commands | `get_board`, `new_request`, `change_task`, `hold_task`, `retry_task` |

No tool moves a task to Done or merges.

## 9. Safety

- The MCP server listens on `127.0.0.1`, needs a token per session, and rejects requests with a foreign `Host` or any `Origin`.
- Build sessions cannot use `git push` or `gh`. These rules match commands as written, so branch protection on GitHub is still recommended.
- Test commands run without a shell and must match the allow list. Other commands ask the user.
- GitHub CLI is downloaded from its official releases and checked against the published SHA-256.
- Creating a repo is private by default and is blocked when files look like they hold passwords or keys.
- Allowed commands still run code Claude wrote, with the user's access.

## 10. Failure handling

| Situation | Behaviour |
|---|---|
| App closed while working | Sessions resume on reopening |
| Claude not signed in | Sign in button; stopped work retries after sign-in |
| Push interrupted | Retried, then sent over HTTP/1.1 |
| Claude stops early | Told what is missing, twice, then shown as an error with Retry |
| PR conflicts | Before Finished or on approval, the task goes to Claude, who merges the main branch and reruns all tests |
