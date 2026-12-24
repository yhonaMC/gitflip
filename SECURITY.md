# Security policy

## Supported versions

GitFlip is in beta. Only the latest published version receives security fixes.

## Report a vulnerability

Do not publish the details in an issue.

1. If the [Security tab](https://github.com/yhonaMC/gitflip/security) of the repository shows **Report a
   vulnerability**, use it: the report is private.
2. If it does not, open an [issue](https://github.com/yhonaMC/gitflip/issues) that only asks for a private contact,
   without describing the problem.

In the private report include the version, the system, the steps to reproduce it and its impact. Use invented accounts,
and never send a real token. One person maintains the project, so there is no guaranteed response time.

## What matters most

- A token or password that is saved, printed, or passed as an argument.
- A repository that makes GitFlip run a program, or that puts control characters in the terminal.
- Writing outside the project settings that GitFlip documents, or without confirmation.
- Text that a shell evaluates when it draws the prompt.

How GitFlip handles credentials and data is described in the
[README](README.md#security-and-privacy). Failures of Git, Git Credential Manager or GitHub CLI themselves should be
reported to those projects.
