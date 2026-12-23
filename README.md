# GitFlip (provisional name)

[Español](README.es.md)

Use a different identity in each project: the author of your commits and the GitHub account that pushes.
See which one will be used and switch it with profiles, without touching other projects or the `gh` session.

```text
  GitFlip  v0.2.0-dev.0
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

Before changing anything it shows exactly what changes and what does not:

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

"Check access of my accounts" asks GitHub about every account you have in `gh`:

```text
Access to demo/demo-shop

✓ alex-home  Write access
• alex-work  Access not confirmed  active in gh
× alex-old   Session expired

✓ Recommended candidate: alex-home. It is the only one with confirmed write
  access.
! main has rules: you may need a pull request to push to it.
```

**Status:** in development, not published on npm. It has been used by hand only on Windows; Linux and macOS are
not validated. Switching the account is **experimental**: the automatic tests use real Git, Git Credential
Manager and `gh` with invented accounts. SSH and GitHub Enterprise are not supported yet. See
[docs/release-readiness.md](docs/release-readiness.md) (in Spanish).

## Run it from a clone

Requires Node.js 24 or later and Git. GitHub CLI (`gh`) is optional.

```sh
git clone https://github.com/yhonaMC/gitflip.git
cd gitflip
npm ci
npm run build
node dist/cli.js
```

The installed command is `gitflip`. From the clone, use `node dist/cli.js` instead. Everything is in the
menu: the other commands are shortcuts, and those that write ask for confirmation in an interactive
terminal.

To inspect another project, go to its folder and run `node /path/to/this/clone/dist/cli.js`.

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

## JSON

```sh
node dist/cli.js status --json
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

## Profiles and changes

A **profile** is yours: name, author, email, color and, if you like, a GitHub account as a reference. An
**account** is a session in `gh` or Git Credential Manager. A profile does not sign in and does not prove
access.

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
that set the author, or is a bare repository. Undo restores author and account in one step, including the
absence of a key, and stops if another program changed them.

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

## Privacy and limits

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
- Checking every account needs a `gh` with `auth status --json` and `auth token --user`. Older
  versions check the active account only.
- "Write access" is the permission on the repository. Branch rules can still reject a push.
- Unknown credential managers are read as text; GitFlip does not run or change them.
- Credentials embedded in remote addresses are hidden and reported.
- The JSON includes the author name and email, which are personal data.
- A preferred user is a preference, not proof of access. GitFlip never tests a push.
- The author shown is the one for a normal commit. `--author`, amend and rebase can change it.

## Development

```sh
npm run dev               # run from source
npm run check             # format, lint, types, unit, TUI and integration tests
npm run test:package      # install the tarball in an empty folder and run it
```

Tests use temporary repositories, isolated configuration and fictitious data. Decisions are recorded
in [docs/decisions.md](docs/decisions.md) (in Spanish).

## License

[MIT](LICENSE)
