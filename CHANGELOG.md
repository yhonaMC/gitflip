# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org). During the beta, any version can change commands and formats.

## [0.2.0-beta.1] - Unreleased

First public beta.

### Added

- Summary of the identity of a project: author of the next commit, account that will push and active account of `gh`.
- Profiles: create, edit, delete and apply to a repository, with a review before writing.
- Switching of the push account on github.com over HTTPS, with Git Credential Manager or `gh`. Experimental.
- `gitflip undo`, and recovery of a change that was interrupted.
- Access check of every account of `gh` on the current repository.
- `gitflip doctor`, which diagnoses the project and leads to each solution.
- `gitflip prompt` and an optional terminal integration for PowerShell 5.1 and 7, Bash, Zsh and Fish. Zsh and Fish are
  experimental. Starship and Oh My Posh are set up by hand.
- Interactive menu, numbered text mode, and JSON output for `status`, `doctor` and `prompt`.
- English and Spanish.

### Known limitations

- SSH and GitHub Enterprise are not supported for switching the account.
- Linux and macOS pass the automatic tests, but nobody has used GitFlip there by hand yet.
