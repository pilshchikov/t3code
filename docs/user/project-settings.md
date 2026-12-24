# Settings and project overrides

T3 Code separates **device preferences** (saved locally per browser/device, like Appearance and Confirmations) from **server settings** (stored on each environment, like Threads, Worktrees, and Source control).

## Scope and inheritance

Use the **"Applying settings for …"** selector at the top of Settings (web/desktop) or the header filter (mobile) to choose which **environment(s)** and **project** you are editing:

- **All environments**: Bulk-edits every currently connected environment (offline environments keep their values). Controls show **Mixed** where environments disagree. A model is saved only on the environments that have it.
- **Project scope**: Creates a project override for that setting without changing environment defaults. Settings that cannot be overridden appear read-only.
- **Inheritance order**: `Project override` → `Environment setting` → `t3.json` in the repo → `Built-in default`. Leave a setting on **Inherit** to defer to the next tier.
- Click the **layers icon** beside a server setting to inspect its inheritance chain, jump to overriding projects, or **Reset all** back to the environment default.
- Where environments disagree, the same menu groups them by value. **Apply to all** copies a group's value to every other connected environment.
- **Per-project providers**: With a project selected in **Settings → Providers**, toggling a provider enables or disables it for that project only (in either direction). Running turns finish; no new turns start on a disabled provider.

## Pin and archive projects

- **Pin**: Pinned projects sort first in project pickers, the command palette, the sidebar filter, and mobile (`mod+shift+p` on a highlighted row, or **Settings → Projects**).
- **Archive**: Archive finished projects in **Settings → Projects** (mobile: **Settings → Projects → Organize**). Archived projects leave pickers while keeping their threads, settings, and files; unarchive anytime from Settings.
- Pinning or archiving a project that exists on multiple machines requires all of those machines to be connected.

## Project icons and multi-repo projects

- **Icons**: In **Settings → Projects**, set an icon, emoji, monogram, or image (applies across checkouts). Without one, T3 Code generates a two-character monogram (or single CJK character) from the project name.
- **Multiple repositories**: See [Projects with several repositories](./multi-repo-projects.md).

## Worktree settings

Configure worktrees in **Settings → Worktrees** (environment default or project override):

- **Projects inside another repository**: A project folder that sits inside a repository without being committed to it can't start a worktree; T3 Code names that repository's root instead of checking out the whole parent tree. Add the repository root as the project, or run `git init` in the folder and create an initial commit.

- **Branch naming**: Choose a static prefix (default `t3/`), model-selected semantic prefix (`feat/`, `fix/`), or custom instructions. With a static prefix, a thread or task that already has a title gets its branch name from that title. Falls back to the temporary branch name if generation fails or collides.
- **Submodules** (under Advanced): Defaults to recursive checkout; set to **Top level only** or **Skip** (or `"worktreeSubmodules"` in `t3.json`) for repos with heavy nested submodules.
- **Sparse checkout**: Set `"worktreeSparsePatternsPath"` in `t3.json` to a repo-relative file of Git sparse-checkout patterns (non-cone syntax; requires Git 2.35+; enables `extensions.worktreeConfig`). Set Submodules to **Skip** if you don't want submodules initialized under excluded paths.
- **Worktree location** (per machine): Set an absolute path (e.g. `D:\worktrees` or `~/worktrees`) to store new worktrees elsewhere. Existing worktrees stay where they are; cleanup covers both folders.
- **Fast worktree checkout (macOS beta)**: Enable **Settings → Labs → Fast worktree checkout** (Git 2.42+) to clone new worktrees via APFS copy-on-write from a local cache. Falls back to normal checkout for cross-drive paths, sparse checkouts, or Git LFS/filter repos.

### Storage cleanup

Enable automatic cleanup in **Settings → Worktrees → Cleanup** (runs on startup, on change, and hourly). Worktree removal on settlement is on by default; the other rules are off. Turn off **Delete worktrees when threads settle** to use a delay instead. Projects can set **Automatic worktree cleanup** to **Inherit**, **Off**, or **Custom**.

- **Triggers**: Inactive days, days after settlement (`0` = next cleanup), merged PRs (including GitHub squash/rebase merges into the default branch), or settled/archived threads with no commits beyond the default branch.
- **Safety**: Active sessions and shared worktrees are never removed. **Keep worktrees with local changes** defaults to **Any local files** (protects tracked edits, untracked files, and ignored files except `node_modules`). Choose **Uncommitted changes** (allows ignored files like `.env`/build output to be deleted) or **Edited tracked files** (protects tracked edits only).
- **Delete with deleted threads**: Enable **Delete worktrees with deleted threads** to automatically clean up safe worktrees once their last thread is deleted.
- **Scratch folders**: Inactive and settled rules also apply to [no-project scratch folders](./thread-sidebar.md#start-without-a-project) (skipped if they contain a Git repo or enabled scheduled task). Because scratch files aren't in Git, deleted files cannot be recovered.
- **Manual run**: Click **Delete now** in **Settings → Maintenance → Cleanup** to run rules immediately and inspect what was removed, kept, or orphaned (untracked folders are listed but never auto-deleted).
- **Captures and logs**: Browser captures and rotated logs have separate machine-wide retention periods.

## Keep the default branch current

Enable **Settings → Source control & issues → Automatically pull** to fast-forward clean default-branch checkouts from their configured upstream. Skips checkouts with local changes, untracked files, local commits, other branches, or no upstream.

## Scheduled tasks and webhooks

Create and manage scheduled tasks in **Settings → Scheduled tasks** (web, desktop, and mobile).

- **Schedules**: Recurring fixed-time schedules use the target environment's time zone. **Once** uses your local time zone (runs on reconnect if offline).
- **Destination**: Choose **New thread each run**, **One thread (continue conversation)**, or **One thread (fresh session each run)**. Deleting a target thread deletes tasks bound to it; archiving a target thread causes runs to fail (settle it instead).
- **Delivery** applies when runs continue a conversation in one thread. **Queue** waits for the current turn to finish. This is the default. Choose **Steer or start** to reach an agent that stays in one long turn. It sends the prompt to the active turn if the agent can accept it without interrupting work. It queues the prompt during approvals, questions, compaction, or a queue pause. Both modes start a turn if the thread is idle. Web and desktop show **Queued** while the prompt waits.
- **Quiet runs**: A successful run with no reply (for example, a check that found nothing) moves its thread to Settled without a completion alert, even if the thread was active. The thread stays if, for example, it is pinned, snoozed, has auto-settle turned off for that thread, watches a pull request, or waits on you or on work. If that changes later, the earlier check does not settle it. A reply, a failure, or a question works as usual.
- **Controls**: Edit, pause, resume, run now (except webhook tasks), or delete from the list.

### Webhook automations

Choose **On webhook** as a task's schedule to trigger runs from external services (e.g., GitHub PR or CI events). A public URL requires a [T3 Connect](./remote-access.md) tunnel; click **Rotate** to invalidate and replace the URL.

- **Prompt placeholders**: Insert `{{body.path}}`, `{{headers.name}}`, `{{query.name}}`, `{{body}}`, or `{{request}}`. Missing values render empty.
- **Untrusted input protection**: Placeholder values are wrapped in `<webhook-data-…>` tags, and `$`/`@`/leading `/` tokens are neutralized so untrusted payloads can't invoke skills or commands.
- **Signatures** (web/desktop setup): Enable **Require signature** to verify HMAC signatures (for GitHub, keep `x-hub-signature-256`, hex, and `sha256=` prefix with the same secret and `application/json`).
- **Filters**: Add conditions (using paths without braces, e.g. `headers.x-github-event` equals `pull_request`, or `body.action` is one of `opened, reopened`). All filters must match; non-matching requests are logged as **Filtered**.
- **Deduplication & coalescing**: Set a **Duplicate request key** (e.g. `{{headers.delivery-id}}`; ignores repeats for 7 days) or a **Coalesce key** with a 10–3600s window (default 120s; runs once with the latest payload when the window closes). Coalesced updates are rate-limited to 60/min (`HTTP 429`).
- **Offline delivery**: By default, offline environments return an error. Enable **Settings → Sharing & access → Hold webhooks while offline** to buffer T3 Connect webhooks for up to 24 hours, and optionally set **Skip requests older than** on the task.
- **Debugging**: Open **Deliveries** from a task's menu (web/desktop) to inspect recent payloads and rendered prompts.

## Project quick access

On web and desktop, right-click a project in the narrow project rail and choose **Settle project**
to hide its quick-access shortcut. The project stays in the sidebar's project dropdown and in
the project picker for new threads. Its threads keep running normally.

Use the rail's **Settled projects** archive icon to open one of those projects. To return its
shortcut to the rail, choose it under **Unsettle project** in the same menu. These choices are
saved on this device, together with your rail groups and order.

## One project on several machines

A project shows every folder that belongs to it, on any connected machine. Folders that share a
Git remote are matched by default. Any other folder joins a project when you attach it, whatever
its path or remote.

To add a folder as part of a project you already have, choose **Add project**, pick the machine,
then pick the project under **Part of an existing project** before choosing the folder or
repository. To attach a project you already added, open **Settings → Projects**, select it, and
use **Show under another project** in **Grouping**. **Detach** in the same place undoes it.

When every machine involved is up to date, the machines keep the group, so your other devices,
including mobile, show it too. With an older machine, the attachment is saved on this device
only. Each folder keeps its own files, threads and settings, and nothing is copied between
machines. Once attached, a new thread's machine menu lists every machine that has a folder for
the project.

An agent can do the same: ask it to start work on another machine in this project, and it adds
the folder there as part of the project when it is missing.

### Move a thread to another machine or project

Right-click a thread and choose **Move to**. The menu lists this project on your other connected
machines, then your other projects on the thread's own machine. The thread continues as a new
thread there: its first message carries the conversation so far and a link back, and the old
thread is archived. Move is unavailable while the thread is running.

An agent can move a thread too. Ask it to continue on another machine or in another project, and
name any uncommitted files to bring along. Committed work travels through Git.

### Files Git does not carry

Git moves tracked work between machines. For the rest, such as `.env` files, large files and
ignored data, ask an agent in one of the project's threads: "copy `.env` to the Mac mini", or
"check what the mini has that this machine is missing". The agent sees your other machines and
the project's folder on each, lists and compares files there, and copies files or folders either
way.

A folder, or a set of files and folders you name together, such as a release binary and its assets,
travels as one compressed archive and is unpacked on the other machine. Files that already exist
there are kept unless you ask to replace them.

Agents reach only project folders and thread worktrees, never delete, and need a **Full access**
thread to copy. The app carries the files, so the desktop or web app has to be open and connected
to both machines. Mobile does not carry files.

## Project memory

Select a project in Settings → Projects and open Project memory. Add an entry with a short name,
a description of when to use it, and its content. Edit reads the full entry; Delete asks for
confirmation. You can also ask an agent to remember a fact for the project.

New threads receive a short memory index on their first message. Agents read relevant entries
through T3 Code's MCP tools rather than loading every memory into every prompt. Updates are
available through those tools immediately, but the initial index is not repeated in an existing
conversation. Memories may become stale, so verify details before using them for consequential work.

Memories stay in the hosting T3 Code database and are shared by the project's threads, including
threads using worktrees or multiwork copies. A separately registered project or another environment
has its own memories. Do not store passwords, API keys, or other secrets.

## Customize a project color

A project can carry a color that marks its threads in the sidebar.

1. Open **Settings** and select **Projects**.
2. Select the project.
3. Under **Appearance**, select one of the swatches beside **Project colour**, or **Custom** to
   pick any color.

The color washes the project's threads from the right while the sidebar is showing every project,
and tints the project's own row in the sidebar's project menu. Select **Reset** to clear it.

Project colors are kept on the device you set them on.
