# GitFlip

**Multiple GitHub accounts. One terminal.**

[Español](README.es.md)

GitFlip is an open source command line tool to manage several Git and GitHub identities. It shows which one each
project will use, switches it per repository and can keep it visible in your prompt.

> **Beta.** Commands and formats can still change. Read the [known limitations](#known-limitations) and
> [tell us](https://github.com/yhonaMC/gitflip/issues) what fails.

```text
  GitFlip  v0.2.0-beta.1
  demo-shop  /  main

  Profile       ● Personal  in use

  Next commit   Alex Rivera <alex@home.example>
  Push account  alex-home  from the credential manager
  GitHub CLI    alex-work  not checked
  Access        not checked

  › Switch profile
    Manage profiles
    Check access of my accounts  uses the network
    See details
    Diagnose project
    Undo last change
    Settings
    Exit
```

## The problem

With a personal and a work account on one computer, it is easy to commit with the wrong email or to push with the
account that has no access. Git decides the author, a credential manager decides who pushes, and `gh` has its own
active account: three answers in three places. GitFlip shows them together and changes only the project you are in.

## Features

- See the author of the next commit, the account that will push and the active account of `gh`.
- Save identities as profiles and apply one to a repository, with a review before writing.
- Check which of your accounts can write to the repository.
- Diagnose problems and go to each solution.
- Undo the last change of a project.
- Show the active profile in your prompt, if you want.
- Interactive menu, numbered text and JSON, in English and Spanish.

## Requirements

- [Node.js](https://nodejs.org) 24 or later.
- Git.
- To switch the account that pushes: Git Credential Manager or [GitHub CLI](https://cli.github.com) (`gh`) 2.40 or
  later, already signed in to that account. To switch only the author, neither is needed.

## Installation

```sh
npm install -g @yhonamc/gitflip@beta
```

This command will work once the first beta is published on npm. Until then, or to try the latest code, run it from a
clone:

```sh
git clone https://github.com/yhonaMC/gitflip.git
cd gitflip
npm ci
npm run build
node dist/cli.js
```

To uninstall, first run `gitflip shell uninstall` if you turned on the terminal integration, and then
`npm uninstall -g @yhonamc/gitflip`.

## Quick start

```sh
cd demo-shop          # any Git project
gitflip add           # create a profile, for example Personal
gitflip use personal  # review the change and apply it to this project
gitflip status        # see the result
```

Or run `gitflip` and choose from the menu: everything is there. The other commands are shortcuts, and those that
write ask for confirmation in an interactive terminal.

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

## Manage profiles

A **profile** is yours: name, author, email, color and, if you like, a GitHub account as a reference. An
**account** is a session in `gh` or Git Credential Manager. A profile does not sign in and does not prove
access.

Create one with `gitflip add`: from an account of `gh`, from the identity of the project or by hand. Edit and delete
them in `gitflip profiles`. Deleting a profile does not change the projects where you applied it.

## Switch accounts per repository

`gitflip use` shows exactly what changes and what does not before writing:

```text
  Apply the profile Personal

  Project         demo-shop
  Profile         ● Personal
  Email           alex@work.example → alex@home.example
  Push account    alex-work → alex-home
  Authentication  Git Credential Manager

  Unchanged
  Global Git      the same in your other projects
  GitHub CLI      alex-work  not checked

  • Only this project changes: its future commits and the account it uses to
    push and download from github.com over HTTPS.

  › Cancel
    Apply changes
    See technical details
```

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

## Diagnose

`gitflip doctor` reviews the project and offers the solution to each problem. It does not use the network.

"Check access of my accounts", in the menu, does ask GitHub about every account you have in `gh`:

```text
Access to demo/demo-shop

✓ alex-home  Write access
• alex-work  Access not confirmed  active in gh
× alex-old   Session expired

✓ Recommended candidate: alex-home. It is the only one with confirmed write
  access.
! main has rules: you may need a pull request to push to it.
```

## Undo a change

`gitflip undo` restores author and account in one step, including the absence of a key. It shows the change and asks
first, and stops if another program changed those values. It keeps only the last change of each clone.

If a change is interrupted halfway, GitFlip detects it the next time and offers to recover the previous values.

## In your terminal

Optional: the prompt can always show the identity of each project, and update when you change folder, profile
or settings.

```text
● Personal · alex-home │ PS C:\projects\demo-shop>
```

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

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md). Changes are listed in
[CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE)
