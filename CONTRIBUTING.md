# Contributing to GitFlip

Thank you for helping. GitFlip is in beta, so reports about real setups are as useful as code. You can write in English
or Spanish.

## Report a problem

Open an [issue](https://github.com/yhonaMC/gitflip/issues) with:

- what you did, what you expected and what happened;
- your system, shell and terminal, and the versions of GitFlip, Node.js, Git, and `gh` or Git Credential Manager;
- the output of `gitflip doctor --json`, which holds no names, emails or accounts.

`gitflip status` does print names, emails and accounts: replace them before pasting it. Never paste a token. For a
vulnerability, follow [SECURITY.md](SECURITY.md) instead.

For a new feature, open an issue before writing code.

## Set up the project

You need Node.js 24 or later and Git.

```sh
git clone https://github.com/yhonaMC/gitflip.git
cd gitflip
npm ci
npm run dev        # run from source
```

| Command                    | What it does                                                |
| -------------------------- | ----------------------------------------------------------- |
| `npm test`                 | Unit and interface tests                                    |
| `npm run test:integration` | Build and test with real Git and shells                     |
| `npm run check`            | Format, lint, types and all the tests above                 |
| `npm run test:package`     | Install the package in an empty folder and run it           |
| `npm run format`           | Fix the format                                              |
| `npm run bench`            | Measure the prompt. Read [performance](docs/performance.md) |

The tests of a shell or tool that is not installed are skipped. CI requires them on Windows, Ubuntu and macOS.

## Rules for changes

- Tests use temporary repositories, isolated configuration and invented identities such as `alex@home.example`. They
  must never read your real accounts or use the network.
- Every visible text goes in both `src/i18n/en.json` and `src/i18n/es.json`.
- GitFlip must never save, print or pass a token as an argument, nor write without confirmation.
- Drawing the prompt must not use the network or ask for credentials.
- Add a test that fails without your change, and update both READMEs if the behavior changes.
- Discuss a new dependency first.

Technical decisions are in [docs/decisions.md](docs/decisions.md), in Spanish.

## Pull requests

1. Create a branch from `main`.
2. Use [Conventional Commits](https://www.conventionalcommits.org), such as `fix(shell): keep the exit code`.
3. Run `npm run check` and `npm run test:package`.
4. Explain the problem, the solution and how you tested it. CI must pass on the three systems.

By contributing you accept that your work is published under the [MIT license](LICENSE) and that you follow the
[code of conduct](CODE_OF_CONDUCT.md).
