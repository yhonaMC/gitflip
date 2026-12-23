import { PROTOCOL } from '../../core/indicator.js'

/**
 * The scripts each shell loads. They keep the last answer in memory and compare dates of files
 * with functions of the shell itself, so an ordinary prompt starts no process. Node runs only
 * when the project, a watched file or a variable changes, or when the answer is too old.
 *
 * Text from GitFlip is only ever data: it is stored in a variable and never evaluated.
 */

export const SHELLS = ['powershell', 'pwsh', 'bash', 'zsh', 'fish'] as const
/** `powershell` is Windows PowerShell 5.1 and `pwsh` is PowerShell 7. */
export type Shell = (typeof SHELLS)[number]
type Syntax = 'ps1' | 'bash' | 'zsh' | 'fish'

export const syntaxOf = (shell: Shell): Syntax =>
  shell === 'powershell' || shell === 'pwsh' ? 'ps1' : shell

/**
 * Literal strings of each shell. PowerShell also closes a string with typographic quotes, and
 * Windows PowerShell damages other characters that arrive through a pipe, so there only ASCII
 * is written as it is.
 */
export const quote: Record<Syntax, (text: string) => string> = {
  ps1: (text) => {
    const literal = `'${text
      .replaceAll("'", "''")
      .replace(/[^\x20-\x7e]/g, (c) => `'+[char]${c.charCodeAt(0)}+'`)}'`
    return literal.includes('[char]') ? `(${literal})` : literal
  },
  bash: (text) => `'${text.replaceAll("'", `'\\''`)}'`,
  zsh: (text) => `'${text.replaceAll("'", `'\\''`)}'`,
  fish: (text) => `'${text.replace(/[\\']/g, '\\$&')}'`,
}

export interface Program {
  /** Absolute paths, so that a project cannot put its own program first. */
  node: string
  cli: string
  /** Folder for the marks of Bash sessions. */
  marks: string
}

/** Seconds an answer lives when nothing it watches has changed. */
export const MAX_AGE = 300
/** Below this width only the profile is shown. */
const NARROW = 60
/** Variables that change the identity. Tokens count only as present or absent. */
const VARIABLES = [
  'GIT_AUTHOR_NAME',
  'GIT_AUTHOR_EMAIL',
  'EMAIL',
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_COMMON_DIR',
  'GIT_CEILING_DIRECTORIES',
  'GH_CONFIG_DIR',
  'HOME',
  'XDG_CONFIG_HOME',
  'NO_COLOR',
]

const PS1 = String.raw`
if ($ExecutionContext.SessionState.LanguageMode -eq 'FullLanguage') {
  $null = New-Module -Name GitFlipPrompt -ArgumentList @NODE@, @CLI@, @ALWAYS@ -ScriptBlock {
    param($Node, $Cli, $Always)
    Set-StrictMode -Off
    $script:Entries = @{}
    $script:Original = $null
    $script:Bar = ''

    # Folder that decides the answer. A link inside the project may lead to another one.
    function Find-Key([string]$Path) {
      if ($env:GIT_DIR) { return "path:$Path" }
      $dir = $Path
      $linked = $false
      while ($dir) {
        $git = [IO.Path]::Combine($dir, '.git')
        if ([IO.Directory]::Exists($git) -or [IO.File]::Exists($git)) {
          if ($linked) { return "path:$Path" }
          return "root:$dir"
        }
        if (([int][IO.File]::GetAttributes($dir) -band 1024) -and
          (Get-Item -LiteralPath $dir -Force -ErrorAction Ignore).LinkType) { $linked = $true }
        $dir = [IO.Path]::GetDirectoryName($dir)
      }
      if ($linked) { return "path:$Path" }
      return ''
    }

    function Get-Signature {
      $text = @ENV@ -join [char]0
      if ($env:GIT_CONFIG_COUNT -or $env:GIT_CONFIG_PARAMETERS -or $env:GIT_CONFIG_GLOBAL -or
        $env:GIT_CONFIG_SYSTEM -or $env:GIT_CONFIG_NOSYSTEM) {
        foreach ($item in (Get-ChildItem Env:GIT_CONFIG* | Sort-Object Name)) {
          $text += [char]0 + $item.Name + '=' + $item.Value
        }
      }
      return $text
    }

    # A missing file has a fixed date, so creating it is also a change.
    function Get-Dates($Files) {
      $text = [Text.StringBuilder]::new()
      foreach ($file in $Files) {
        $null = $text.Append([IO.File]::GetLastWriteTimeUtc($file).Ticks).Append(' ')
      }
      return $text.ToString()
    }

    function Read-Answer([string]$Path) {
      if (-not ([IO.File]::Exists($Node) -and [IO.File]::Exists($Cli))) { return $null }
      $info = [Diagnostics.ProcessStartInfo]::new($Node)
      $info.Arguments = '"' + $Cli + '" prompt --hook' + $Always
      $info.WorkingDirectory = $Path
      $info.UseShellExecute = $false
      $info.RedirectStandardInput = $true
      $info.RedirectStandardOutput = $true
      $info.RedirectStandardError = $true
      $info.StandardOutputEncoding = [Text.UTF8Encoding]::new($false)
      $process = [Diagnostics.Process]::Start($info)
      try {
        $process.StandardInput.Close()
        $output = $process.StandardOutput.ReadToEndAsync()
        if (-not $output.Wait(3000)) {
          $process.Kill()
          return $null
        }
        $lines = $output.Result.Split([char]10)
        if ($lines[0] -cne '@PROTOCOL@' -or $lines.Count -lt 8) { return $null }
        return , $lines
      }
      finally { $process.Dispose() }
    }

    function Get-Entry {
      $location = $global:PWD
      if ($location.Provider.Name -ne 'FileSystem') { return $null }
      $path = $location.ProviderPath
      $key = Find-Key $path
      if (-not $key) { return $null }
      $signature = Get-Signature
      $now = [DateTime]::UtcNow
      $entry = $script:Entries[$key]
      if ($entry -and $now -lt $entry.Expires -and $entry.Signature -ceq $signature -and
        (Get-Dates $entry.Files) -ceq $entry.Dates) { return $entry }

      if ($script:Entries.Count -ge 64) { $script:Entries.Clear() }
      $entry = @{ Signature = $signature; Files = @(); Dates = ''; Text = ''; Short = ''; Color = '' }
      $entry.Placement = 'prompt'
      # Without an answer nothing is shown, and it is asked again later, not on every prompt.
      $entry.Expires = $now.AddSeconds(30)
      $script:Entries[$key] = $entry
      $lines = Read-Answer $path
      if (-not $lines) { return $entry }
      $entry.Placement = $lines[1]
      $entry.Text = $lines[2] -replace '\p{Cc}', ''
      $entry.Short = $lines[3] -replace '\p{Cc}', ''
      if ($lines[4] -match '^[0-9;]+$') { $entry.Color = $lines[4] }
      $script:Bar = $lines[5] -replace '\p{Cc}', ''
      $entry.Files = @($lines[6..($lines.Count - 1)] | Where-Object { $_ })
      $entry.Dates = Get-Dates $entry.Files
      $entry.Expires = $now.AddSeconds(@MAX_AGE@)
      # Something was written while it was being read: ask again next time.
      foreach ($file in $entry.Files) {
        if ([IO.File]::GetLastWriteTimeUtc($file) -ge $now) { $entry.Expires = $now }
      }
      return $entry
    }

    function Get-Mark {
      $entry = Get-Entry
      if (-not $entry -or $entry.Placement -ne 'prompt' -or -not $entry.Text) {
        if ($entry -and $entry.Placement -eq 'variable' -and $entry.Text) {
          $env:GITFLIP_PROMPT = $entry.Text
        }
        elseif ($null -ne $env:GITFLIP_PROMPT) { $env:GITFLIP_PROMPT = $null }
        return ''
      }
      if ($null -ne $env:GITFLIP_PROMPT) { $env:GITFLIP_PROMPT = $null }
      $width = $Host.UI.RawUI.WindowSize.Width
      $text = if ($width -gt 0 -and $width -lt @NARROW@) { $entry.Short } else { $entry.Text }
      if ($entry.Color -and $Host.UI.SupportsVirtualTerminal) {
        $escape = [char]27
        return "$escape[$($entry.Color)m$text$escape[39m"
      }
      return $text
    }

    function Join-Mark([string]$Mark, [string]$Rest) {
      if (-not $Mark) { return $Rest }
      # Colors and the title of the window take no columns.
      $plain = $Rest -replace '\x1b(\[[0-9;?]*[ -/]*[@-~]|\][^\x07\x1b]*(\x07|\x1b\\))', ''
      if ($plain -match '^\r?\n') { return "$Mark$Rest" }
      $gap = if ($plain.StartsWith(' ')) { '' } else { ' ' }
      return "$Mark $($script:Bar)$gap$Rest"
    }

    # Not Get-Item, which loads a module and takes longer than all the rest.
    $current = $ExecutionContext.InvokeCommand.GetCommand('prompt', 'Function')
    # Loading the profile again must not wrap the prompt twice.
    if ($current -and $current.ScriptBlock.ToString() -notmatch 'gitflip-wrapper') {
      $script:Original = $current.ScriptBlock
      function global:prompt {
        # gitflip-wrapper: shows the identity and then the prompt that was here before.
        $gitflipOk = $global:?
        $gitflipCode = $global:LASTEXITCODE
        $gitflipErrors = $global:Error.Count
        try { $gitflipMark = Get-Mark }
        catch {
          $gitflipMark = ''
          while ($global:Error.Count -gt $gitflipErrors) { $global:Error.RemoveAt(0) }
        }
        $global:LASTEXITCODE = $gitflipCode
        # The previous prompt may show whether the last command failed.
        if ($gitflipOk) { $null = 1 } else { Write-Error '' -ErrorAction Ignore }
        $gitflipRest = & $script:Original
        $global:LASTEXITCODE = $gitflipCode
        Join-Mark $gitflipMark $(if ("$gitflipRest") { -join $gitflipRest } else { 'PS>' })
      }
      # So that GitFlip can tell what is loaded here from what is only installed.
      $env:GITFLIP_SESSION = $(if ($PSVersionTable.PSEdition -eq 'Core') { 'pwsh' } else { 'powershell' }) + ':@MODE@'
    }
    Export-ModuleMember -Function @()
  }
}
`

/** Shared by Bash and Zsh: the folder that decides the answer, in $__gitflip_key. */
const FIND_KEY = String.raw`
  # Folder that decides the answer. A link inside the project may lead to another one.
  __gitflip_find() {
    local dir=$PWD linked=
    __gitflip_key=
    if [[ -n "${'$'}{GIT_DIR-}" ]]; then
      __gitflip_key="path:$PWD"
      return 0
    fi
    while :; do
      if [[ -e "$dir/.git" ]]; then
        __gitflip_key="root:$dir"
        [[ -n "$linked" ]] && __gitflip_key="path:$PWD"
        return 0
      fi
      [[ -z "$dir" ]] && break
      [[ -L "$dir" ]] && linked=1
      [[ "$dir" == */* ]] || break
      dir=${'$'}{dir%/*}
    done
    [[ -n "$linked" ]] && __gitflip_key="path:$PWD"
    return 0
  }
`

const BASH = String.raw`
if [[ $- == *i* && -n "${'$'}{BASH_VERSION-}" && -z "${'$'}{__gitflip_loaded-}" ]]; then
  __gitflip_loaded=1
  # So that GitFlip can tell what is loaded here from what is only installed.
  export GITFLIP_SESSION=bash:@MODE@
  __gitflip_node=@NODE@
  __gitflip_cli=@CLI@
  # An empty file written before each reading. What it is not newer than may have changed: Bash 3
  # compares whole seconds, so equal dates count as a change.
  __gitflip_mark=@MARKS@/bash-$$
  __gitflip_out= __gitflip_text= __gitflip_short= __gitflip_color= __gitflip_place=prompt __gitflip_bar=
  __gitflip_last= __gitflip_vars= __gitflip_at=0 __gitflip_age=0
  __gitflip_files=()
  __gitflip_found=()
  [[ -d @MARKS@ ]] || mkdir -p -m 700 -- @MARKS@ 2>/dev/null
  # Marks of sessions that ended.
  for __gitflip_file in @MARKS@/bash-*; do
    [[ -e "$__gitflip_file" ]] || continue
    kill -0 "${'$'}{__gitflip_file##*-}" 2>/dev/null || rm -f -- "$__gitflip_file" 2>/dev/null
  done
  unset __gitflip_file
@FIND@
  __gitflip_fresh() {
    local i now
    [[ "$__gitflip_key" == "$__gitflip_last" && "$1" == "$__gitflip_vars" ]] || return 1
    (( SECONDS - __gitflip_at < __gitflip_age )) || return 1
    [[ -e "$__gitflip_mark" ]] || return 1
    for i in "${'$'}{!__gitflip_files[@]}"; do
      now=0
      if [[ -e "${'$'}{__gitflip_files[i]}" ]]; then
        now=1
        [[ "$__gitflip_mark" -nt "${'$'}{__gitflip_files[i]}" ]] || return 1
      fi
      [[ "$now" == "${'$'}{__gitflip_found[i]}" ]] || return 1
    done
    return 0
  }

  __gitflip_read() {
    local line n=0 answer IFS=
    __gitflip_last=$__gitflip_key __gitflip_vars=$1 __gitflip_at=$SECONDS
    __gitflip_text= __gitflip_short= __gitflip_color= __gitflip_place=prompt
    __gitflip_files=() __gitflip_found=()
    # Without an answer nothing is shown, and it is asked again later, not on every prompt.
    __gitflip_age=30
    { : >|"$__gitflip_mark"; } 2>/dev/null || __gitflip_age=0
    [[ -f "$__gitflip_node" && -f "$__gitflip_cli" ]] || return 0
    answer=$("$__gitflip_node" "$__gitflip_cli" prompt --hook@ALWAYS@ 2>/dev/null </dev/null) || return 0
    while read -r line; do
      case $n in
        0) [[ "$line" == @PROTOCOL@ ]] || return 0 ;;
        1) __gitflip_place=$line ;;
        2) __gitflip_text=${'$'}{line//[[:cntrl:]]/} ;;
        3) __gitflip_short=${'$'}{line//[[:cntrl:]]/} ;;
        4) [[ "$line" == *[!0-9\;]* ]] || __gitflip_color=$line ;;
        5) __gitflip_bar=${'$'}{line//[[:cntrl:]]/} ;;
        *)
          __gitflip_files+=("$line")
          if [[ -e "$line" ]]; then __gitflip_found+=(1); else __gitflip_found+=(0); fi
          ;;
      esac
      n=$((n + 1))
    done <<<"$answer"
    __gitflip_age=@MAX_AGE@
  }

  __gitflip_update() {
    local name vars= text
    __gitflip_out=
    __gitflip_find
    if [[ -n "$__gitflip_key" ]]; then
      vars="@ENV@"
      for name in "${'$'}{!GIT_CONFIG@}"; do vars+="|$name=${'$'}{!name}"; done
      __gitflip_fresh "$vars" || __gitflip_read "$vars"
      if [[ "$__gitflip_place" == variable && -n "$__gitflip_text" ]]; then
        export GITFLIP_PROMPT="$__gitflip_text"
        return 0
      fi
      if [[ -n "$__gitflip_text" ]]; then
        text=$__gitflip_text
        (( ${'$'}{COLUMNS:-80} < @NARROW@ )) && text=$__gitflip_short
        # \001 and \002 tell Readline that a color takes no columns.
        [[ -n "$__gitflip_color" ]] &&
          text=$'\001\e['$__gitflip_color$'m\002'$text$'\001\e[39m\002'
        __gitflip_out=$text
      fi
    fi
    unset GITFLIP_PROMPT
    return 0
  }

  # Runs first, so that an engine that follows finds the variable.
  __gitflip_hook() {
    local status=$?
    __gitflip_update
    return "$status"
  }
  # Runs last, because a theme may write PS1 again. Bash expands the variable, not its content.
  __gitflip_place_it() {
    local status=$? rest
    if [[ "$__gitflip_place" == prompt ]] && shopt -q promptvars; then
      [[ "${'$'}{PS1-}" == '${'$'}{__gitflip_out-}'* ]] || PS1='${'$'}{__gitflip_out-}'"${'$'}{PS1-}"
      if [[ -n "$__gitflip_out" ]]; then
        rest=${'$'}{PS1#'${'$'}{__gitflip_out-}'}
        # Colors and the title of the window take no columns.
        while [[ "$rest" == '\['*'\]'* ]]; do rest=${'$'}{rest#*'\]'}; done
        case $rest in
          '\n'* | $'\n'*) ;;
          ' '*) __gitflip_out+=" $__gitflip_bar" ;;
          *) __gitflip_out+=" $__gitflip_bar " ;;
        esac
      fi
    fi
    return "$status"
  }
  if [[ "$(declare -p PROMPT_COMMAND 2>/dev/null)" == 'declare -a'* ]]; then
    PROMPT_COMMAND=(__gitflip_hook "${'$'}{PROMPT_COMMAND[@]}" __gitflip_place_it)
  else
    PROMPT_COMMAND=__gitflip_hook$'\n'"${'$'}{PROMPT_COMMAND-}"$'\n'__gitflip_place_it
  fi
fi
`

const ZSH = String.raw`
if [[ -o interactive && -z "${'$'}{__gitflip_loaded-}" ]] && zmodload -F zsh/stat b:zstat 2>/dev/null; then
  typeset -g __gitflip_loaded=1 __gitflip_bar=
  # So that GitFlip can tell what is loaded here from what is only installed.
  export GITFLIP_SESSION=zsh:@MODE@
  typeset -g __gitflip_node=@NODE@ __gitflip_cli=@CLI@
  typeset -g __gitflip_text= __gitflip_short= __gitflip_color= __gitflip_place=prompt
  typeset -g __gitflip_last= __gitflip_vars= __gitflip_dates= __gitflip_prefix= __gitflip_key=
  typeset -gi __gitflip_at=0 __gitflip_age=0
  typeset -ga __gitflip_files
  zmodload zsh/datetime 2>/dev/null
@FIND@
  __gitflip_stat() {
    emulate -L zsh
    local file
    local -A info
    REPLY=
    for file in "$__gitflip_files[@]"; do
      info=()
      zstat -H info -- "$file" 2>/dev/null
      REPLY+="$info[mtime].$info[ctime].$info[inode].$info[size] "
      # Written in the second it was read: the date cannot tell a later change apart.
      (( ${'$'}{info[mtime]:-0} >= ${'$'}{1:-9999999999} )) && __gitflip_age=0
    done
    return 0
  }

  __gitflip_read() {
    emulate -L zsh
    local answer
    local -a lines
    __gitflip_last=$__gitflip_key __gitflip_vars=$1 __gitflip_dates=
    __gitflip_text= __gitflip_short= __gitflip_color= __gitflip_place=prompt
    __gitflip_files=()
    __gitflip_at=$EPOCHSECONDS
    # Without an answer nothing is shown, and it is asked again later, not on every prompt.
    __gitflip_age=30
    [[ -f "$__gitflip_node" && -f "$__gitflip_cli" ]] || return 0
    answer=$("$__gitflip_node" "$__gitflip_cli" prompt --hook@ALWAYS@ 2>/dev/null </dev/null) || return 0
    lines=("${'$'}{(@f)answer}")
    [[ "$lines[1]" == @PROTOCOL@ ]] || return 0
    __gitflip_place=$lines[2]
    __gitflip_text=${'$'}{lines[3]//[[:cntrl:]]/}
    __gitflip_short=${'$'}{lines[4]//[[:cntrl:]]/}
    [[ "$lines[5]" == *[^0-9\;]* ]] || __gitflip_color=$lines[5]
    __gitflip_bar=${'$'}{lines[6]//[[:cntrl:]]/}
    __gitflip_files=("${'$'}{(@)lines[7,-1]}")
    __gitflip_age=@MAX_AGE@
    __gitflip_stat $__gitflip_at
    __gitflip_dates=$REPLY
  }

  __gitflip_precmd() {
    local __gitflip_status=$?
    emulate -L zsh
    local name vars= text= prefix= bar= REPLY
    __gitflip_find
    if [[ -n "$__gitflip_key" ]]; then
      vars="@ENV@"
      for name in ${'$'}{(ok)parameters[(I)GIT_CONFIG*]}; do vars+="|$name=${'$'}{(P)name}"; done
      __gitflip_stat
      if [[ "$__gitflip_key" != "$__gitflip_last" || "$vars" != "$__gitflip_vars" ||
        "$REPLY" != "$__gitflip_dates" ]] || (( EPOCHSECONDS - __gitflip_at >= __gitflip_age )); then
        __gitflip_read "$vars"
      fi
      text=$__gitflip_text
    fi
    if [[ -n "$text" && "$__gitflip_place" == variable ]]; then
      export GITFLIP_PROMPT="$text"
      text=
    else
      unset GITFLIP_PROMPT
    fi
    [[ -n "$__gitflip_prefix" ]] && PROMPT=${'$'}{PROMPT#"$__gitflip_prefix"}
    # The text travels in psvar, which prompts insert as it is: % and $ mean nothing there.
    if [[ -n "$text" ]]; then
      (( COLUMNS > 0 && COLUMNS < @NARROW@ )) && text=$__gitflip_short
      psvar[20]=$text
      case $PROMPT in
        $'\n'*) ;;
        ' '*) bar=" $__gitflip_bar" ;;
        *) bar=" $__gitflip_bar " ;;
      esac
      prefix="%20v$bar"
      [[ -n "$__gitflip_color" ]] && prefix="%{"$'\e['"${'$'}{__gitflip_color}m%}%20v%{"$'\e[39m'"%}$bar"
    fi
    PROMPT="$prefix$PROMPT"
    __gitflip_prefix=$prefix
    return $__gitflip_status
  }
  # An engine reads the variable in its own hook, so this one goes before the others.
  typeset -ga precmd_functions
  precmd_functions=(__gitflip_precmd ${'$'}{precmd_functions:#__gitflip_precmd})
  # A theme may write PROMPT again after that, so the text is put back at the end.
  __gitflip_replace() {
    local __gitflip_status=$?
    [[ -n "$__gitflip_prefix" && "$PROMPT" != "$__gitflip_prefix"* ]] && PROMPT="$__gitflip_prefix$PROMPT"
    return $__gitflip_status
  }
  precmd_functions+=(__gitflip_replace)
fi
`

const FISH = String.raw`
if status is-interactive; and not set -q __gitflip_loaded; and builtin -q path
    set -g __gitflip_loaded 1
    # So that GitFlip can tell what is loaded here from what is only installed.
    set -gx GITFLIP_SESSION fish:@MODE@
    set -g __gitflip_bar ''
    set -g __gitflip_node @NODE@
    set -g __gitflip_cli @CLI@
    set -g __gitflip_until 0
    set -g __gitflip_pwd ''
    set -g __gitflip_parts
    set -g __gitflip_place prompt
    set -g __gitflip_text ''
    set -g __gitflip_short ''
    set -g __gitflip_color ''
    set -g __gitflip_last ''
    set -g __gitflip_vars ''
    set -g __gitflip_dates ''
    set -g __gitflip_files

    # Each (…) is slow on some systems, so an ordinary prompt uses only two.

    # Folder that decides the answer. A link inside the project may lead to another one.
    function __gitflip_find
        set -g __gitflip_key ''
        if set -q GIT_DIR[1]; and test -n "$GIT_DIR"
            set -g __gitflip_key "path:$PWD"
            return 0
        end
        if test "$PWD" != "$__gitflip_pwd"
            set -g __gitflip_pwd $PWD
            set -g __gitflip_parts (string split -n / -- $PWD)
        end
        set -l dir ''
        test -e /.git; and set -g __gitflip_key root:/
        for part in $__gitflip_parts
            set dir "$dir/$part"
            if test -L "$dir"
                set -g __gitflip_key "path:$PWD"
            end
            if test -e "$dir/.git"
                set -g __gitflip_key "root:$dir"
            end
        end
    end

    function __gitflip_stat
        # Dates come only for files that exist, so which ones do is noted too.
        set -l found
        for file in $__gitflip_files
            test -e "$file"; and set -a found 1; or set -a found 0
        end
        set -l dates (path mtime -- $__gitflip_files)
        set -g __gitflip_now_dates "$found $dates"
    end

    function __gitflip_read
        set -g __gitflip_last $__gitflip_key
        set -g __gitflip_vars $argv[1]
        set -g __gitflip_place prompt
        set -g __gitflip_text ''
        set -g __gitflip_short ''
        set -g __gitflip_color ''
        set -g __gitflip_dates ''
        set -g __gitflip_files
        # Without an answer nothing is shown, and it is asked again later, not on every prompt.
        set -g __gitflip_until (math $argv[2] + 30)
        set -l began (math (path mtime -- $__gitflip_node; or echo 0) + $argv[2])
        test -f $__gitflip_node; and test -f $__gitflip_cli; or return 0
        set -l lines ($__gitflip_node $__gitflip_cli prompt --hook@ALWAYS@ 2>/dev/null </dev/null)
        test "$lines[1]" = @PROTOCOL@; or return 0
        set -g __gitflip_place $lines[2]
        set -g __gitflip_text (string replace -ra '[[:cntrl:]]' '' -- "$lines[3]")
        set -g __gitflip_short (string replace -ra '[[:cntrl:]]' '' -- "$lines[4]")
        string match -qr '^[0-9;]+$' -- "$lines[5]"; and set -g __gitflip_color $lines[5]
        set -g __gitflip_bar (string replace -ra '[[:cntrl:]]' '' -- "$lines[6]")
        set -g __gitflip_files $lines[7..]
        set -g __gitflip_until (math $argv[2] + @MAX_AGE@)
        __gitflip_stat
        set -g __gitflip_dates $__gitflip_now_dates
        # Written in the second it was read: the date cannot tell a later change apart.
        for date in (path mtime -- $__gitflip_files)
            test $date -ge $began; and set -g __gitflip_until 0
        end
        return 0
    end

    function __gitflip_update
        set -g __gitflip_show ''
        __gitflip_find
        if test -n "$__gitflip_key"
            set -l tokens
            set -q GH_TOKEN; and set -a tokens gh
            set -q GITHUB_TOKEN; and set -a tokens github
            set -l vars "@ENV@|$tokens"
            if set -q GIT_CONFIG_COUNT; or set -q GIT_CONFIG_PARAMETERS; or set -q GIT_CONFIG_GLOBAL
                or set -q GIT_CONFIG_SYSTEM; or set -q GIT_CONFIG_NOSYSTEM
                for name in (set -nx | string match 'GIT_CONFIG*')
                    set vars "$vars|$name=$$name"
                end
            end
            # A clock without a process: the age of a file that does not change.
            set -l now (path mtime -R -- $__gitflip_node; or echo 0)
            __gitflip_stat
            if test "$__gitflip_key" != "$__gitflip_last"
                or test "$vars" != "$__gitflip_vars"
                or test $now -ge $__gitflip_until
                or test "$__gitflip_now_dates" != "$__gitflip_dates"
                __gitflip_read "$vars" $now
            end
            set -g __gitflip_show $__gitflip_text
        end
        if test -n "$__gitflip_show"; and test "$__gitflip_place" = variable
            set -gx GITFLIP_PROMPT $__gitflip_show
            set -g __gitflip_show ''
        else
            set -e GITFLIP_PROMPT
        end
        if test -n "$__gitflip_show"; and set -q COLUMNS; and test "$COLUMNS" -lt @NARROW@
            set -g __gitflip_show $__gitflip_short
        end
    end

    function __gitflip_status
        return $argv[1]
    end

    # Wraps the prompt just before the first one, when config.fish has already chosen it.
    function __gitflip_setup --on-event fish_prompt
        functions -e __gitflip_setup
        functions -q fish_prompt; or return 0
        functions -c fish_prompt __gitflip_original_prompt
        function fish_prompt
            set -l last $status
            __gitflip_update
            if test -n "$__gitflip_show"
                if test -n "$__gitflip_color"
                    printf '\e[%sm%s\e[39m %s ' $__gitflip_color $__gitflip_show $__gitflip_bar
                else
                    printf '%s %s ' $__gitflip_show $__gitflip_bar
                end
            end
            __gitflip_status $last
            __gitflip_original_prompt
        end
    end
end
`

const TEMPLATES: Record<Syntax, string> = { ps1: PS1, bash: BASH, zsh: ZSH, fish: FISH }

const HEADER = '# GitFlip terminal integration. Generated: changes here are lost.\n'

/** `always` shows the indicator even when it is off, to try it in one session. */
export function hookScript(shell: Shell, program: Program, always = false): string {
  const syntax = syntaxOf(shell)
  const literal = quote[syntax]
  const slashes = (path: string) => (syntax === 'ps1' ? path : path.replaceAll('\\', '/'))
  const env = {
    ps1: `@(${VARIABLES.map((name) => `$env:${name}`).join(', ')}, [bool]$env:GH_TOKEN, [bool]$env:GITHUB_TOKEN)`,
    bash: [...VARIABLES.map((name) => `\${${name}-}`), '${GH_TOKEN:+1}', '${GITHUB_TOKEN:+1}'].join(
      '|',
    ),
    zsh: [...VARIABLES.map((name) => `\${${name}-}`), '${GH_TOKEN:+1}', '${GITHUB_TOKEN:+1}'].join(
      '|',
    ),
    fish: VARIABLES.map((name) => `$${name}`).join('|'),
  }[syntax]
  const values: Record<string, string> = {
    NODE: literal(slashes(program.node)),
    CLI: literal(slashes(program.cli)),
    MARKS: literal(slashes(program.marks)),
    ALWAYS: syntax === 'ps1' ? (always ? "' --always'" : "''") : always ? ' --always' : '',
    MODE: always ? 'temporary' : 'installed',
    ENV: env,
    FIND: FIND_KEY.trimEnd(),
    PROTOCOL,
    MAX_AGE: String(MAX_AGE),
    NARROW: String(NARROW),
  }
  // One pass, so that a path containing a marker is not replaced again.
  return (
    HEADER +
    TEMPLATES[syntax]
      .trimStart()
      .replace(/@([A-Z_]+)@/g, (all, name: string) => values[name] ?? all)
  )
}
