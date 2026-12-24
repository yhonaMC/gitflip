<p align="center">
  <a href="https://www.npmjs.com/package/@yhonamc/gitflip">
    <img alt="GitFlip. Multiple GitHub accounts. One terminal. A split-flap board shows the profile and the account each repository uses." src="https://raw.githubusercontent.com/yhonaMC/gitflip/main/.github/assets/banner.svg" width="100%">
  </a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@yhonamc/gitflip"><img alt="npm beta" src="https://img.shields.io/npm/v/@yhonamc/gitflip/beta?style=for-the-badge&labelColor=0C0D10&color=FFC72C&label=npm"></a>
  <a href="https://github.com/yhonaMC/gitflip/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/yhonaMC/gitflip/ci.yml?branch=main&style=for-the-badge&labelColor=0C0D10&label=CI"></a>
  <a href="https://nodejs.org"><img alt="Node.js" src="https://img.shields.io/node/v/@yhonamc/gitflip/beta?style=for-the-badge&labelColor=0C0D10&color=FFC72C&label=node"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/npm/l/@yhonamc/gitflip?style=for-the-badge&labelColor=0C0D10&color=FFC72C"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#features">Features</a> ·
  <a href="#in-your-terminal">Your prompt</a> ·
  <a href="#compatibility">Compatibility</a> ·
  <a href="#security-and-privacy">Security</a> ·
  <a href="README.es.md">Español</a>
</p>

<h1 align="center">GitFlip</h1>

<p align="center">
  <strong>Stop committing with the wrong email and pushing with the wrong account.</strong><br>
  GitFlip shows which Git and GitHub identity each repository will use,<br>
  switches it in seconds and keeps it visible in your prompt.
</p>

```sh
npm install -g @yhonamc/gitflip@beta
```

<p align="center">
  <img alt="Home screen of GitFlip in the project demo-shop: profile Personal, author of the next commit, push account and account of gh, with a menu to switch profile, check access and diagnose." src="https://raw.githubusercontent.com/yhonaMC/gitflip/main/.github/assets/home.en.svg" width="735">
</p>

> [!NOTE]
> GitFlip is in **beta**. Commands and formats can still change. Read the [known limitations](#known-limitations) and
> [tell us](https://github.com/yhonaMC/gitflip/issues) what fails.

## The problem

Git decides who signs the commit. A credential manager decides who pushes. `gh` has its own active account. With a
personal and a work account on one computer, those are **three answers in three places**.

GitFlip puts them on one screen and changes only the repository you are in.

## Features

| Feature                   | What you get                                                                            |
| ------------------------- | --------------------------------------------------------------------------------------- |
| **See who you are**       | Author of the next commit, account that will push and active account of `gh`, together. |
| **Flip per repository**   | Save identities as profiles and apply one. Your other projects do not change.           |
| **Review before writing** | Every change is shown first, and nothing is written until you confirm.                  |
| **Check real access**     | Ask GitHub which of your accounts can write to the repository.                          |
| **Diagnose**              | `gitflip doctor` finds the problem and takes you to the solution.                       |
| **Undo**                  | Restore author and account in one step.                                                 |
| **Always visible**        | Your active profile in PowerShell, Bash, Zsh or Fish. Optional.                         |
| **Private**               | No telemetry, no server, and tokens are never saved.                                    |

## Quick start

You need [Node.js](https://nodejs.org) 24 or later and Git.

```sh
npm install -g @yhonamc/gitflip@beta

cd demo-shop          # any Git project
gitflip add           # create a profile, for example Personal
gitflip use personal  # review the change and apply it to this project
gitflip status        # see the result
```

Or just run `gitflip`: everything is in the menu.

To switch the account that pushes you also need Git Credential Manager or [GitHub CLI](https://cli.github.com) (`gh`)
2.40 or later, already signed in to that account. To switch only the author, neither is needed.

<details>
<summary><strong>All the commands</strong></summary>

| Command                  | What it does                                                                                                          |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `gitflip`                | Open the start screen. In a pipe, print the summary                                                                   |
| `gitflip status`         | Print the summary                                                                                                     |
| `gitflip status --json`  | Print a JSON document                                                                                                 |
| `gitflip profiles`       | Manage profiles. In a pipe, print them separated by tabs                                                              |
| `gitflip add`            | Create a profile                                                                                                      |
| `gitflip use [profile]`  | Review and apply a profile to this project                                                                            |
| `gitflip undo`           | Undo the last change in this project                                                                                  |
| `gitflip doctor`         | Diagnose the project and go to each solution                                                                          |
| `gitflip doctor --json`  | Print the diagnosis as a JSON document                                                                                |
| `gitflip prompt`         | Prints the indicator in one line. Accepts `--style`, `--path`, `--plain`, `--no-color` and `--json`                   |
| `gitflip shell`          | [Terminal integration](#in-your-terminal): `install`, `uninstall`, `status`, `enable`, `disable`, `preview`, `doctor` |
| `--lang es`, `--lang en` | Chooses the language. Otherwise the system one is used                                                                |
| `--plain`                | Numbered text, without colors or cursor movement                                                                      |
| `--help`, `--version`    | Work outside a Git project too                                                                                        |

Keys: ↑ ↓ move, Enter chooses, Esc goes back, `?` explains the terms, Ctrl+C exits. `NO_COLOR` is
respected. It opens on a separate screen and leaves a short summary when you exit. `TERM=dumb`, `INK_SCREEN_READER=true` and windows under 36 columns use the numbered text.

</details>

<details>
<summary><strong>Run it from a clone</strong></summary>

```sh
git clone https://github.com/yhonaMC/gitflip.git
cd gitflip
npm ci
npm run build
node dist/cli.js
```

</details>

<details>
<summary><strong>Uninstall</strong></summary>

If you turned on the terminal integration, remove it first with `gitflip shell uninstall`. Then:

```sh
npm uninstall -g @yhonamc/gitflip
```

</details>

## Manage profiles

A **profile** is yours: name, author, email, color and, if you like, a GitHub account as a reference. An
**account** is a session in `gh` or Git Credential Manager. A profile does not sign in and does not prove
access.

Create one with `gitflip add`: from an account of `gh`, from the identity of the project or by hand. Edit and delete
them in `gitflip profiles`. Deleting a profile does not change the projects where you applied it.

## Switch accounts per repository

`gitflip use` shows exactly what changes and what does not before writing:

<p align="center">
  <img alt="Review screen of the profile Personal: the email changes from alex@work.example to alex@home.example and the push account from alex-work to alex-home. Global Git and GitHub CLI do not change." src="https://raw.githubusercontent.com/yhonaMC/gitflip/main/.github/assets/apply.en.svg" width="735">
</p>

It writes only in the local settings of the project. Global settings, the active account of `gh`, saved credentials,
remotes, keys and previous commits stay as they are.

<details>
<summary><strong>What it writes, and when it refuses</strong></summary>

When the profile has an account you choose what to change: author and account, only the author, or only the
account.

Everything is written in the local settings of the project:

- **Author:** `user.name` and `user.email`.
- **Account:** `credential.https://github.com.username` with Git Credential Manager. Otherwise,
  `credential.https://github.com.helper` with a helper that asks `gh` for the credential of that account on
  each connection. It holds the username, never a token.

It does not change global settings, the active account of `gh`, saved credentials, remotes, keys or previous
commits. After writing, GitFlip reads again and, if anything fails, restores what was there.

The account only changes for pushes to github.com over HTTPS. With SSH, several push addresses or unknown
credential managers, GitFlip explains it and lets you change only the author. The full list is in the
[compatibility matrix](docs/authentication-strategy.md#matriz-de-compatibilidad) (in Spanish).

It does not write the author, and says why, when the project has several worktrees or sets the identity per worktree,
repeated values, an author from an included file, `author.name` or `author.email`, environment variables
that set the author, or is a bare repository.

</details>

## Check access and diagnose

"Check access of my accounts", in the menu, asks GitHub about every account you have in `gh`:

<p align="center">
  <img alt="Access to demo/demo-shop: alex-home has write access, the access of alex-work is not confirmed and the session of alex-old expired." src="https://raw.githubusercontent.com/yhonaMC/gitflip/main/.github/assets/access.en.svg" width="735">
</p>

`gitflip doctor` reviews the project without the network and offers the solution to each problem.

## Undo a change

`gitflip undo` restores author and account in one step, including the absence of a key. It shows the change and asks
first, and stops if another program changed those values. It keeps only the last change of each clone.

If a change is interrupted halfway, GitFlip detects it the next time and offers to recover the previous values.

## In your terminal

Change folder and the prompt tells you who you are. Optional, local and reversible.

<p align="center">
  <img alt="Three PowerShell prompts: Personal and alex-home in demo-shop, Work and alex-work in api-core, and Personal again in dotfiles." src="https://raw.githubusercontent.com/yhonaMC/gitflip/main/.github/assets/prompt.en.svg" width="735">
</p>

Turn it on in **Settings → Terminal integration**, or with `gitflip shell install`. Before writing it shows the
file and the exact three lines. It works in PowerShell 5.1 and 7 and in Git Bash; Zsh and Fish are experimental.
Starship and Oh My Posh receive the text in a variable, with a few lines that you copy.

In Warp, choose **Shell (PS1)** in Settings → Appearance → Input type.

To remove it, `gitflip shell uninstall`, which keeps your style and profiles, or delete by hand the lines between the
`gitflip managed integration` marks. Compatibility, styles and recovery are in
[docs/shell-integration.md](docs/shell-integration.md) and times in [docs/performance.md](docs/performance.md), both in Spanish.

## Compatibility

| Environment                                       | Status                                                      |
| ------------------------------------------------- | ----------------------------------------------------------- |
| Windows                                           | Automatic tests, and used by hand on Windows 11             |
| Linux (Ubuntu) and macOS                          | Automatic tests only. Not used by hand yet                  |
| WSL                                               | Not tested. It needs Node.js, Git and GitFlip inside        |
| Prompt in PowerShell 5.1 and 7, and Bash          | Available                                                   |
| Prompt in Zsh and Fish                            | Experimental                                                |
| Starship and Oh My Posh                           | Experimental, with manual setup. Tested with PowerShell     |
| Switching the account, github.com over HTTPS      | Experimental: it depends on Git Credential Manager and `gh` |
| Switching the account with SSH, GitHub Enterprise | Not supported. The author can still be switched             |

## Security and privacy

- **No telemetry, account or server.** Your data stays on your computer.
- **Tokens are never saved, shown or passed as arguments.**
- **The network is used only when you ask**, to check access or look up your addresses.
- **Nothing is written without confirmation.**

<details>
<summary><strong>Every detail: what is stored, where, and how credentials are handled</strong></summary>

- No telemetry, account or server. Data is kept only on your computer:

  | System  | Profiles and language           | Undo history                            |
  | ------- | ------------------------------- | --------------------------------------- |
  | Windows | `%APPDATA%\GitFlip`             | `%LOCALAPPDATA%\GitFlip\State`          |
  | macOS   | `~/Library/Preferences/gitflip` | `~/Library/Application Support/gitflip` |
  | Linux   | `~/.config/gitflip`             | `~/.local/state/gitflip`                |

  It contains names, emails and usernames. Never tokens, passwords, keys or project paths. The history
  keeps the last change of each clone, identified by a hash. To delete everything, remove those folders:
  projects keep the author they have.

- Inside a project only the four keys above are written, after you confirm.
- The terminal integration, if you turn it on, adds three lines to the file of your shell and keeps in those
  folders a script, your preferences and a private copy of that file. Drawing the prompt does not use the network
  or ask for credentials. The profile name and the account are visible in the terminal, also in screenshots.
- Opening it does not use the network. "Check access", "Use an existing GitHub account" and "Look up the
  addresses" do, only when you choose them.
- "Look up the addresses" reads the verified addresses of an account if its session already allows it.
  GitFlip does not ask for more permissions, and only the address you choose is saved.
- The result of a check lives in memory for ten minutes at most, and is dropped when the destination, the
  branch or the account changes.
- For that check, GitFlip asks `gh` for the token of each account, keeps it in memory, and passes it to
  `gh api` queries to github.com only. Tokens are never saved, shown or passed as arguments, and the
  active account of `gh` does not change.
- The same check asks Git for the credential it would use, only when all its managers are known, and asks
  GitHub whose it is. When preparing an account change, GitFlip asks `gh` for the token only to know whether
  it exists, and discards it.
- Unknown credential managers are read as text; GitFlip does not run or change them.
- Credentials embedded in remote addresses are hidden and reported.
- The JSON includes the author name and email, which are personal data.

</details>

To report a vulnerability, read [SECURITY.md](SECURITY.md).

## Known limitations

- Switching the account is experimental. The automatic tests use real Git, Git Credential Manager and `gh` with
  invented accounts and no network.
- SSH, GitHub Enterprise, GitLab, CMD and Nushell are not supported.
- After updating GitFlip or Node.js, turn on the terminal integration again. Until then the prompt works without the
  indicator.
- The first prompt in a new project takes about 100 ms on a fast computer.
- Checking every account needs a `gh` with `auth status --json` and `auth token --user`. Older
  versions check the active account only.
- "Write access" is the permission on the repository. Branch rules can still reject a push.
- A preferred user is a preference, not proof of access. GitFlip never tests a push.
- The author shown is the one for a normal commit. `--author`, amend and rebase can change it.

## JSON

`status`, `doctor` and `prompt` have a `--json` option for scripts.

<details>
<summary><strong>Format and exit codes</strong></summary>

```sh
gitflip status --json
```

`author`, `push` and `gh` are independent. A missing value is `null`, and each section has a `status`
that explains why. `verification` stays `unknown` because this command does not use the network.
`findings` lists stable codes, most important first. Errors have the shape
`{"version":1,"error":{"code","message"}}`.

`doctor --json` is a separate document, `{"version":1,"summary","checks"}`. Each check has `id`, `status`
(`ok`, `info`, `warning`, `error` or `unverified`), a stable `code`, a `message` and the `command` that opens
the solution, or `null`. It holds no names, emails or accounts. It exits 1 when some check is an `error`.

Exit codes: 0 done (also with partial information), 1 failure, 2 usage, 3 not a Git project,
4 conflict while writing, 130 interrupted.

</details>

## Contributing

Reports about real setups are as useful as code. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the
[code of conduct](CODE_OF_CONDUCT.md). Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE) © Yhonaiker Moncada
