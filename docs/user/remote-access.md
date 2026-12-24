# Remote access

Drive T3 Code from your phone, browser (`app.t3.codes`), or another desktop app while your agents run on a host computer or server. The host must stay awake and running while you work.

## T3 Connect (recommended)

T3 Connect links your host to your other devices without router port-forwarding. When a device can reach the host over your LAN or Tailscale, the desktop and mobile apps connect directly instead, which is faster and allows attachments up to 2 GB. This needs no setup. On Windows, allow T3 Code when Windows Firewall asks.

- **Desktop host**: Open **Settings → Sharing & access**, sign in, and turn on **T3 Connect** (note: closing the desktop app's last window stops its local server—use the [background service](./background-service.md) for unattended access).
- **CLI / headless host**: Run `t3 up` (or `t3 connect` / `t3 up --connect --lan --yes` for non-interactive scripts) and complete the printed sign-in link on any device. Check status with `t3 status [--json]`.
- **Other devices**: Sign in to the same T3 Connect account. Every environment on the account is added and connects by itself. To leave one out on a device, switch it off or remove it in **Settings → Environments**. A removed environment stays removed on that device until you add it again or sign out.

### Add a machine without signing in on it

On the machine you want to add, run this command with a verified email address on your T3 account. Check the address carefully. Whoever owns it can approve the request and control this machine.

```sh
t3 connect --for you@example.com
```

Save the code the command prints. You can close the terminal. In the T3 Code desktop app, click the T3 Connect notification to review the request. The machine supplies its own name. Only select **Add machine** if the code matches the one you saved. The background service connects it automatically.

Closing the notification, selecting **Not now**, or rejecting a request mutes join notifications for this account on this desktop for 24 hours. Requests made during that time stay silent. To turn off these notifications, go to **Settings → General → Notifications → T3 Connect join requests**.

To review pending requests on any signed-in device, open your account menu → **T3 Connect**. Requests last up to 7 days and can expire earlier if the list fills up. If your request disappears before you approve it, run the command again and compare the new code.

Run `t3 connect request status` to check progress or `t3 connect request cancel` to withdraw the request. If setup fails after the machine uses your approval, run the command again and approve the new code.

### Name your environments

Environments use their machine's name. To rename one on every device, choose **Rename…** from its menu in **Settings → Environments**, run `t3 environment name "Big Box"` on the host, or set `"environmentName"` in its `userdata/settings.json`. Connected devices show the new name right away.

### Approve new devices

By default, any device signed into your T3 Connect account can connect. Turn on **Require approval for new devices** in **Settings → Sharing & access** on the host so new devices must present a short code (valid 10 minutes) that you approve from an existing device or via `t3 auth connect-device approve <code>`. Revoke devices anytime in **Settings → Sharing & access** or `t3 auth connect-device revoke <code>`.

### More machines with T3 Chat

Free T3 Connect accounts can link up to **3 host machines** (phones and browsers don't count). Link a paid T3 Chat account from your account menu → **T3 Chat → Link T3 Chat** to raise the limit to **10** (Pro) or **100** (Premier).

## Pair over a LAN or private network

- **Desktop host**: Enable **Settings → Sharing & access → Network access** (restarts desktop) and create a one-time pairing link.
- **CLI host**: Run `t3 up --lan` (background service) or `t3 serve --lan` (foreground), then run `t3 pair` to generate a QR code / pairing URL (`t3code://pair` opens directly in the desktop app).
- **Hosted web app (`app.t3.codes`)**: Requires an HTTPS endpoint (T3 Connect or Tailscale HTTPS). For plain HTTP on a LAN, open the direct pairing URL in a local browser or pair from the desktop/mobile app. For custom CAs on Android, install the CA certificate in Android security settings.
- **Session lifetime**: Paired devices stay signed in while active; sessions unused for 30 days must re-pair.

### Reach one machine several ways

A host can have multiple routes (LAN, Tailscale, VPN, public URL, SSH, T3 Connect). T3 Code learns LAN and Tailscale routes from any host that has T3 Connect or network access on. It reconnects over the route that worked last, then moves to a higher-priority route once that one is connected, so switching never interrupts your session. Reorder or add routes in **Settings → Environments** (**Add route**).

Routes T3 Code finds for a machine you added through T3 Connect still sign in through T3 Connect, so they stop working within an hour if T3 Connect is unreachable. To make one independent, choose **Pair directly** on that route while you are connected through T3 Connect. The button appears only when the machine runs a T3 Code version that supports it; update the machine if you don't see it. The host then lists this device under **Sharing & access** like any paired device, and you can revoke it there. Signing out of T3 Connect, or switching accounts, removes these routes from the device.

### Tailscale HTTPS

Join both devices to a tailnet with [MagicDNS and HTTPS certificates](https://tailscale.com/docs/how-to/set-up-https-certificates) enabled (on Linux, grant [operator permission](https://tailscale.com/docs/reference/troubleshooting/linux/linux-operator-permission)).

- **Desktop**: Enable **Settings → Sharing & access → Tailscale HTTPS**. In WSL-only mode, sign in to Tailscale on Windows and keep WSL localhost forwarding enabled.
- **CLI**: Run `t3 serve --tailscale-serve` or `t3 pair --tailscale` (use `--tailscale-serve-port` if 443 is taken; remove with `tailscale serve --https=443 --set-path=/ off`).

### Balance new threads across machines

On web and desktop with 2+ connected machines, enable **Settings → Environments → Load balancing** (per client) to auto-select a host for new threads in shared projects. Set each machine to **Prefer**, **Normal**, **Less often**, or **Manual only**.

### Machines that are often offline

T3 Code learns which machines stay online. A machine that is online less than 22 hours on most days, such as a laptop, counts as often offline after two days of use. While another machine is connected or connecting, mobile loads without waiting for it and does not report it as failing to connect. Load balancing picks it only when no other machine can take the thread, also while it is online. There is no setting.

## Desktop-managed SSH

In the desktop app, open **Settings → Environments → Add environment → SSH** and enter a host or SSH alias (e.g. `user@example.com`). T3 Code downloads its runtime to `~/.t3/runtime` on the Linux or Apple Silicon macOS host, starts or reuses a server, and manages port forwarding automatically.

- Provider CLIs must be on a non-interactive login shell's `PATH` (check with `ssh user@example.com 'sh -lc "command -v claude codex"'`).
- For 2FA/Duo hosts on macOS/Linux, enable SSH `ControlMaster` in `~/.ssh/config` and open a terminal SSH session first.
- Revoke unused SSH sessions in **Settings → Sharing & access** or `t3 auth session revoke <id>`.
- If you open the T3 Code app on the host itself while a server started over SSH uses the host's default T3 home, the app stops that server and uses the home, and the SSH environment reconnects to the app's server. This interrupts work running on that server. A server from a newer T3 Code version is left running, and the app explains how to stop it.

On macOS, the desktop app can update its SSH-managed servers from its bundled runtime. After
installing and reopening a newer app, use the sidebar update action to bring an older environment
onto the same build. Reconnecting alone leaves the running server in place. This also detects
changes between fork builds that share a version number. The remote must match the architecture
of the bundled runtime; manually started servers keep their existing update method.

For several Tailscale daemons or tailnets, use a separate SSH config alias for each
route. T3 Code uses the alias for both commands and port forwarding, including its
`ProxyCommand`. A userspace Tailscale daemon can carry SSH through
`ProxyCommand /absolute/path/to/tailscale --socket=/path/to/tailscaled.sock nc %h %p`.
Shell aliases such as `ts2` do not configure an SSH host; put the route in your
SSH config, then select that host in T3 Code.

This fork saves desktop connections with local encryption when Keychain storage
is disabled. The local key stays in the T3 data directory with owner-only access.
Back up the complete data directory, including `local-secrets`, to restore saved
connections later. Existing Keychain-encrypted connection data is retained.

The remote host must have [provider setup](./install.md#providers) and the archive tools
`tar` and `sha256sum` or `shasum`. A macOS desktop package uploads its bundled server to a
matching Mac; the remote does not need Node or npm. Other supported hosts use the existing
release-download path and also need `curl` or `wget`. First setup takes longer than reconnecting.

Closing or restarting the desktop app leaves its remote servers running. If SSH reconnecting
fails after an app update, retry the launch once. Removing
the connection stops a server that T3 Code launched; a server that was already
running is left alone.

## Browser on a remote environment

Browser tabs belong to the host environment so you and your agents share them from any device.

- **Streaming & local loading**: Web and mobile stream tabs from the host. In the desktop app, tabs you open for a remote environment load locally while routing `localhost` requests to the host over the **preview tunnel** (so element picker and annotations work locally).
- **Port forwarding (desktop)**: Forward any remote host port to your local `localhost` via the thread's **Servers** list or **Forwarded ports** in the command palette (`Cmd/Ctrl-click` forwards and opens in your browser).
- **Open on this device (mobile)**: Tap **Open on this device** on a streamed `localhost` tab or long-press a `localhost` link in chat for native touch scrolling.
- **Disable preview tunnel**: Turn off **Settings → Sharing & access → Preview tunnel** on the host (or via [managed policy](./managed-policy.md#other-capabilities)) to disable port forwarding and **Open on this device** (streamed tabs continue working).
- **Take control**: Click **Take control** before typing into an agent's tab, and release control when done.
- **Local servers**: T3 Code lists listening ports from your terminals and agents as `http://localhost:<port>` (set a script's **Preview URL** for HTTPS or subpaths). Disable discovery with `T3CODE_PORT_DISCOVERY=0`.

### Browser host setup

The first server browser tab downloads ~120 MB headless Chromium (shared with [HTML renders](./html-renders.md)). On Ubuntu 23.10+ or minimal Linux containers, run the one-time setup command on the host:

```sh
sudo t3 browser setup
```

This installs an AppArmor profile for Chrome's sandbox plus missing libraries and fonts. Never run the T3 server as root (Chrome's sandbox rejects root); if sandboxing is impossible on your host, set `T3CODE_SERVER_BROWSER_SANDBOX=0` in the server environment and restart.

## Link another environment

Link two T3 Code machines so agents on one can launch, message, delegate to, and manage threads on the other.

1. On the source machine, open **Settings → Environments → Linked environments → Link** (or drag from one machine's `+` to another on the Environments map, or run `t3 environment link <address> --pairing-code <code> --access <mode>`). Use **Link several…** or `--from <file>` for batch linking. Update both machines first: older versions refuse links unless **Settings → Labs → Linked environments** is on (or `"linkedEnvironmentsEnabled": true` in `userdata/settings.json`).
2. Links are one-way (tick **Also link … back** for two-way) and do not chain. Links expire after 30 days of inactivity and can be revoked in **Settings → Sharing & access** or **Forget**.

- **Access boundary**: Agents never get more permissions on the target than the link's access level or their own thread mode. Below Full access, linked agents can only modify threads they started and skip project setup scripts.
- **Delegation**: Agents can target a linked machine with `delegate_task`, or ask you to link an unlinked machine via an in-thread approval card.

### Read a linked machine's threads

Open a delegated task or thread link on a linked machine to follow it live (read-only) in the right panel without pairing your client directly. Click **Connect to interact** to pair and take action (one-click if the link has Full access and you can manage access). Files, images, and HTML renders stay on the remote machine until you connect directly.

### Continue a thread on another machine

A thread can move to a linked machine with its conversation and its code: commits you have not pushed, uncommitted edits and new files. Choose **Continue on another machine** from the thread's menu or the command palette (the thread's long-press menu on mobile), then pick the machine. The thread has to be idle.

You can also tell the agent to move it, for example "I need to wrap up, move this to my VPS". The agent can only ask: a card in the thread lets you pick the machine and confirm, or decline. Once you accept, the agent finishes its reply, then the thread moves and picks up where it said it would. Sending a message before then cancels the move.

If you choose a machine this app is connected to and it still needs a link, you can set up that link from the move card. If the project is missing, choose **Add project and move** to clone it on the destination as part of the move.

A **No project** thread continues in its own new folder under **No project** on the other machine. Update T3 Code on both machines first. The folder can contain up to 10,000 files and folders and must fit in a 50 MiB transfer. Files excluded by `.gitignore`, `.env` files and their variants, and `node_modules` stay behind. The move stops if the folder contains links, special files, nested Git repositories, or names with colons or backslashes. If the other machine treats two names as the same file, the move also stops. In both cases the original thread stays active.

A Git checkout continues in a new worktree of the project with the same repository. After either kind of move, the copy here becomes read-only with a way to open it there.

If the thread's branch is already checked out on the other machine, that checkout is left alone and the new worktree starts without a branch, on the thread's commit. Scheduled tasks that send to the thread stay on this machine and turn off the next time they run, so create them again on the other machine. Ignored files such as `.env` stay behind, and a move larger than 50 MB asks you to push the branch first. A long conversation arrives with its most recent messages. Submodules are checked out on the other machine from their remotes according to its worktree submodule setting (a move with uncommitted submodule or parent gitlink changes is refused if that setting is **Skip**—commit the parent gitlink change or choose another submodule setting on the other machine), so commit and push any changes inside a submodule first; run `git submodule init -- <path>` there if you later run Git submodule commands in the moved worktree.

If the other machine's branch is not checked out there and has commits this one lacks, the move is refused and nothing changes on either side. Outside **No project**, the thread's folder must be a Git repository with at least one commit.

Update T3 Code on both machines before moving a thread with Git LFS files or subagent branches. Stage any renames, copies or deletions of LFS files before moving. Commit and push new or changed LFS content first. LFS files inside a submodule cannot move.

Git LFS files arrive as pointers. To download their contents, the other machine needs Git LFS installed and a trusted LFS endpoint. If the agent cannot verify the endpoint, it will ask you to confirm it before downloading.

Let subagents finish or stop them before moving. Their threads stay on the original machine. The conversation brings their tasks and last reports, with shorter summaries for older tasks when space is limited.

If a subagent’s separate checkout has only pushed commits that the thread’s branch lacks, the report gives the remote commit. Unpushed work travels as a branch named `t3code/moved/…`. Its last commit includes any uncommitted changes. If the staged version differed, the preceding commit preserves it. These branches travel with the thread on later moves. The report lists work left behind, for example when a checkout contains unpushed LFS files or the bundle would exceed 50 MB.

If the other machine has one of these subagent branches checked out at a different commit, the move is refused. Switch that worktree to another branch before you try again.

Over a link with less than full access, the thread arrives limited the way that link's delegated work is: it runs at most in the link's mode, and its agent cannot change your other threads there or use that machine's links. Moving it from an app that is also connected to the other machine lifts this. Otherwise open the thread there and choose **Make it a normal thread**.

## Let agents coordinate across machines

You can also ask an agent to delegate new work to another connected environment. For example:
“Use a subagent on Build Mac, which has Blender, create a model there, and bring the model and
rendered preview back to this project.” The parent discovers the remote project's paths and
available models, starts a tracked remote task, receives its result, and copies the requested
output files back through T3's file-transfer tools. Inputs can be sent there the same way.

Both servers and the relaying app must support remote delegation. Keep the desktop/web app open
and connected to both environments, including direct SSH connections. No additional environment
link is required for an app-connected machine. A configured server link retains its existing
access limits. Remote tasks run in the destination project's checkout, not the parent's local
worktree. Completion and cancellation use the same task controls as local delegates; unfinished
tasks resume following after reconnect or restart.

Copies handle binary files and folders in verified chunks, keep file permissions, and do not
overwrite existing files unless requested. Paths must be inside registered projects or thread
worktrees on each machine, and copying requires a full-access agent. Have the worker save its
outputs there and return absolute paths. A result mentioning remote paths has not downloaded them;
the parent must complete the copy and report the local paths.

Keep the desktop or web app connected to both environments. Ask your agent to find the other
conversation, send it a message, and watch for its reply. Direct SSH connections work; T3 Connect
is optional. Both servers and the relaying app need a version that supports peer thread messaging.
Messages appear in the receiving conversation with the sending machine and thread identified.

The sending agent can choose one reply notification, continue watching subsequent replies, or send
without watching. Ask it to list or stop its watches whenever needed. Stop, archive, and settlement
clear that thread's watches. Stopping a watch leaves the recipient's work running; Stop retains
its usual behavior for child tasks owned by that thread. Watches resume after a
disconnect, and retries with the same request ID do not send duplicate messages.

T3-managed subagents can use the same tools to communicate with siblings and their parent on one
machine. The parent can read and join those exchanges. Provider-native subagents use their provider's
messaging tools; Claude workers need distinct names to address one another. Their imported T3
conversations remain readable but do not accept ordinary T3 turns.

To read these exchanges, open the thread details panel and choose **Agent communication**.
Select a task, or use **Show map** and select a connection, to read its conversation, including parent messages
addressed to those agents. On the native mobile app, open the Agents list and choose
**Agent communication**. No setting is required, and viewing does not send messages or start work.
Only recorded communication appears: task instructions, returned results, and supported agent
messages. Load earlier history when needed; claims written in ordinary replies or shared files
are not evidence that a message was delivered.

Messages use short Markdown previews by default. Expand individual messages to read them fully,
or use **Collapse all** to scan compact rows and **Expand all** to read the loaded exchanges.

Conversations and exchanges are ordered newest first. The web viewer lets you search task titles,
machines and models, and load older entries as needed. Its map separates delegated tasks from
agent-to-agent messages and counts both directions. For large histories, expand the overview or
focus a selected conversation explicitly. Discovered agents stay available while the viewer is
open; totals cover the loaded history and can grow when earlier history is loaded.

## See the desktop's environments on your phone

In this fork, open the Mac desktop host's usual web address on your phone (for example over
Tailscale). After pairing with that host, the browser also discovers environments connected in
the desktop app, including SSH connections. Keep the desktop app open and connected. No SSH
setup, remote pairing link, or separate T3 Connect subscription is needed on the phone.

In the native fork app, pair with the desktop host once. Its shared environments are discovered
automatically too, using the phone’s existing host credential. These connections are labeled
**Shared through desktop host** and managed on the desktop. Existing environments paired directly
on the phone keep their own connections. This requires a native app build with shared-host
discovery; older mobile builds need updating.

Both the host and remote server need a fork build supporting shared environment access.
Discovery takes up to ten seconds. The browser uses the host's existing authenticated route;
remote SSH tunnels and credentials stay on the Mac. Shared entries are temporary and do not
copy the desktop's connection secrets into browser storage. If the host disconnects, its shared
environments stay listed as unavailable until it reconnects. Disabling/removing an environment
in the desktop app removes it from the shared catalog. A remote server upgrade uses the usual
SSH-managed fork installation; the gateway does not download upstream over the fork.

Open **Settings → Connections → Authorized clients → Edit permissions** on an administrative
client to change an existing phone's permissions. Enable **View environment** and **View relay
and shared environments** to see shared environments. Other selected permissions, such as
operating tasks or writing files, apply there too, limited by the host's remote credential.
Changes reconnect existing clients without re-pairing. You cannot edit your own current client;
use another administrative client to avoid removing your own access accidentally.

Shared SSH and direct bearer connections work through the host over your existing network.
Proof-authenticated T3 Connect routes are shown as unavailable through this gateway; they still
work through their usual direct T3 Connect connection.

## Manage or revoke access

Manage pairing links and active client sessions in **Settings → Sharing & access** or via `t3 auth --help`.

With several environments, **Clients** at the top of that page lists every client once, with when it last connected to each environment. Open a device to revoke it on every connected environment that lists it and that you can manage. The app names any environment where it may still have access, so you can try again there. Clients that only look alike stay separate sessions, because T3 Code can't tell whether they are the same device. If a device you revoke is also listed as a separate client, revoke that one too.

- **Scoped tokens**: Pass `--scope <scope>` (repeatable) to `t3 pair`, `t3 auth pairing create`, or `t3 auth session issue` to restrict permissions (e.g. `orchestration:read`, `source-control:write`, `filesystem:read`, `filesystem:write`, `terminal:operate`, `relay:configure`). Re-pair with a fresh link to change an existing client's scopes.
- **Deregister from T3 Connect**: Open your account menu → **T3 Connect → Deregister** (or `t3 connect unlink` / `t3 connect logout` on CLI hosts). Idle tunnels are automatically cleaned up after 5–10 minutes offline and recreated on reconnect (hosts on older versions offline for 7+ days need an update first).
- Treat pairing URLs and codes as passwords—never paste them into logs or screenshots.

## Desktop app as a remote only

Switch off **Settings → Environments → Local environment** in the desktop app to run with no local server, WSL backend, or incoming connections while continuing to drive remote hosts (if a local background service uses the same T3 home, **Open in** still works locally).

## Troubleshooting

See [T3 Connect troubleshooting](./t3-connect-troubleshooting.md) for step-by-step connection diagnostics, and [Outside agents](./outside-agents.md) for MCP connections.
