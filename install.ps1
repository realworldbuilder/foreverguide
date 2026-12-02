# Forever Guide installer for Windows. One line in PowerShell:
#
#   irm https://realworldbuilder.github.io/foreverguide/install.ps1 | iex
#
# It puts the addon in the game, asks which AI you use and signs you in, checks the AI answers, and starts a
# small background planner that writes a fresh path each time you log out or /reload. Everything it adds
# lives in %USERPROFILE%\ForeverGuide plus one Startup shortcut. To remove it all:
#
#   $env:FG_UNINSTALL=1; irm https://realworldbuilder.github.io/foreverguide/install.ps1 | iex
#
# Settings for testing: FG_BASE, FG_WHEEL (a local wheel), FG_WOW, FG_HOME, FG_NO_AGENT=1.
# Written for Windows PowerShell 5.1 (no ?? or ternaries) and run through iex, so it never calls exit.

& {
# Continue, not Stop: Windows PowerShell 5.1 turns any stderr line of a native program into a terminating error
# under Stop. Cmdlets that must stop say -ErrorAction Stop themselves.
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}

$Base = if ($env:FG_BASE) { $env:FG_BASE } else { 'https://realworldbuilder.github.io/foreverguide' }
$WheelName = 'foreverguide-0.2.1-py3-none-any.whl'
$FgHome = if ($env:FG_HOME) { $env:FG_HOME } else { Join-Path $env:USERPROFILE 'ForeverGuide' }
$Bin = Join-Path $FgHome 'bin'
$Startup = [Environment]::GetFolderPath('Startup')
if (-not $Startup) { $Startup = $FgHome }          # (only when testing this script off Windows)
$Shortcut = Join-Path $Startup 'Forever Guide planner.lnk'

function Say($t)  { Write-Host $t }
function Step($t) { Write-Host ''; Write-Host "==> $t" -ForegroundColor White }
function Ok($t)   { Write-Host "  + $t" -ForegroundColor Green }
function Warn($t) { Write-Host "  ! $t" -ForegroundColor Yellow }
function Fail($t) {
  Write-Host ''; Write-Host "  x $t" -ForegroundColor Red; Write-Host ''
  Write-Host 'Stuck? Message @wowforeverguide on Instagram with a photo of this window.'
  throw 'FG_STOP'
}
function YesNo($q) { $a = Read-Host "$q [Y/n]"; return -not ($a -match '^[nN]') }

function Stop-Planner {
  Get-Process -Name 'fg-watch' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
}

try {
  $env:FOREVERGUIDE_HOME = $FgHome
  $env:UV_TOOL_DIR = Join-Path $FgHome 'tools'
  $env:UV_TOOL_BIN_DIR = $Bin
  $env:UV_PYTHON_INSTALL_DIR = Join-Path $FgHome 'python'
  $env:Path = "$Bin;$env:USERPROFILE\.local\bin;$env:Path"

  if ($env:FG_UNINSTALL) {
    Stop-Planner
    Remove-Item -Force -ErrorAction SilentlyContinue $Shortcut
    Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $FgHome
    Remove-Item Env:FG_UNINSTALL -ErrorAction SilentlyContinue
    Say 'Forever Guide''s planner and the ForeverGuide folder are gone. The addon stays in the game''s AddOns'
    Say 'folder; delete the ForeverGuide folder there if you want it gone too.'
    return
  }

  Say ''
  Write-Host 'Forever Guide' -ForegroundColor White -NoNewline
  Say ' - free leveling guide for World of Warcraft: Forever - @wowforeverguide'
  Say 'This takes about two minutes. You will answer one question.'

  # ------------------------------------------------------------------------------------------------ the game
  Step 'Finding World of Warcraft'
  function Pick-Flavor($d) {
    if (-not $d -or -not (Test-Path -LiteralPath $d -PathType Container)) { return $null }
    if ((Test-Path -LiteralPath (Join-Path $d 'Interface')) -or (Test-Path -LiteralPath (Join-Path $d 'WTF')) -or
        (Test-Path -LiteralPath (Join-Path $d '.flavor.info'))) { return $d }
    foreach ($f in '_forever_', '_classic_beta_', '_beta_') {
      $p = Join-Path $d $f
      if (Test-Path -LiteralPath $p -PathType Container) { return $p }
    }
    return $null
  }
  $roots = New-Object System.Collections.Generic.List[string]
  if ($env:FG_WOW) { $roots.Add($env:FG_WOW) }
  foreach ($key in 'HKLM:\SOFTWARE\WOW6432Node\Blizzard Entertainment\World of Warcraft',
                   'HKLM:\SOFTWARE\Blizzard Entertainment\World of Warcraft') {
    try {
      $ip = (Get-ItemProperty -Path $key -ErrorAction Stop).InstallPath
      if ($ip) {
        $ip = $ip.TrimEnd('\')
        if ((Split-Path $ip -Leaf) -match '^_.*_$') { $ip = Split-Path $ip -Parent }
        $roots.Add($ip)
      }
    } catch {}
  }
  foreach ($drive in (Get-PSDrive -PSProvider FileSystem -ErrorAction SilentlyContinue)) {
    foreach ($rel in 'Program Files (x86)\World of Warcraft', 'Program Files\World of Warcraft',
                     'World of Warcraft', 'Games\World of Warcraft', 'Battle.net\World of Warcraft') {
      $roots.Add((Join-Path $drive.Root $rel))
    }
  }
  $Wow = $null
  foreach ($r in $roots) { $Wow = Pick-Flavor $r; if ($Wow) { break } }
  if (-not $Wow) {
    Warn 'I could not find the game.'
    Say  '  A window will open: pick your World of Warcraft folder (the one with _forever_ inside).'
    Add-Type -AssemblyName System.Windows.Forms
    $dlg = New-Object System.Windows.Forms.FolderBrowserDialog
    $dlg.Description = 'Pick your World of Warcraft folder'
    if ($dlg.ShowDialog() -ne 'OK') { Fail 'No folder picked. Run the line again when you know where the game is.' }
    $Wow = Pick-Flavor $dlg.SelectedPath
    if (-not $Wow) { Fail "There is no _forever_ folder in $($dlg.SelectedPath). Start WoW: Forever once from Battle.net, then run the line again." }
  }
  Ok "Game: $Wow"

  # ------------------------------------------------------------------------------------------- the companion
  Step 'Getting the Forever Guide app'
  New-Item -ItemType Directory -Force -Path $Bin -ErrorAction Stop | Out-Null
  Stop-Planner          # a running planner would lock its own files during the update
  $uv = Get-Command uv -ErrorAction SilentlyContinue
  if (-not $uv) {
    Say '  (first a small Python runner called uv, into the ForeverGuide folder only)'
    $tmp = Join-Path $env:TEMP 'foreverguide-uv-install.ps1'
    Invoke-WebRequest -UseBasicParsing 'https://astral.sh/uv/install.ps1' -OutFile $tmp -ErrorAction Stop
    $env:UV_INSTALL_DIR = $Bin; $env:UV_NO_MODIFY_PATH = '1'; $env:INSTALLER_NO_MODIFY_PATH = '1'
    & powershell -NoProfile -ExecutionPolicy Bypass -File $tmp *> $null
    Remove-Item -Force -ErrorAction SilentlyContinue $tmp
    $uv = Get-Command (Join-Path $Bin 'uv.exe') -ErrorAction SilentlyContinue
    if (-not $uv) { Fail 'Could not download uv. Check your internet connection and run the line again.' }
  }
  $wheel = if ($env:FG_WHEEL) { $env:FG_WHEEL } else { "$Base/download/$WheelName" }
  if (Test-Path -LiteralPath $wheel) {   # a local wheel (testing): uv wants a file:// URL
    $full = (Resolve-Path -LiteralPath $wheel).Path
    if ($full.StartsWith('/')) { $wheel = "file://$full" } else { $wheel = ([Uri]$full).AbsoluteUri }
  }
  $err = Join-Path $FgHome 'install-error.txt'
  # [anthropic]: the official Anthropic SDK, for players who bring an Anthropic API key
  & $uv.Source tool install --quiet --force --python 3.12 "foreverguide[anthropic] @ $wheel" 2> $err | Out-Null
  if ($LASTEXITCODE -ne 0) { Get-Content $err | Write-Host; Fail 'Could not install the Forever Guide app.' }
  $Fg = Join-Path $Bin 'fg.exe'
  if (-not (Test-Path $Fg)) { $Fg = Join-Path $Bin 'fg' }   # (only when testing this script off Windows)
  if (-not (Test-Path $Fg)) { Fail "The app installed, but $Fg is missing." }
  Ok 'App installed in your ForeverGuide folder'

  $Conf = Join-Path $FgHome 'config.toml'
  function Write-Conf($provider) {
    # TOML literal strings ('...') keep the backslashes of a Windows path as they are
    $lines = @('# Written by the Forever Guide installer. Run it again to change anything.', '[wow]', "dir = '$Wow'")
    if ($provider) { $lines += @('[ai]', "provider = '$provider'") }
    [IO.File]::WriteAllLines($Conf, $lines)
  }
  Write-Conf $null

  Step 'Putting the addon in the game'
  & $Fg install 2> $err | Out-Null
  if ($LASTEXITCODE -ne 0) {
    Get-Content $err | Write-Host
    Fail "Could not copy the addon into $Wow\Interface\AddOns. If the game is under Program Files, run PowerShell as administrator once and try again."
  }
  Ok "Addon in $Wow\Interface\AddOns\ForeverGuide"

  # -------------------------------------------------------------------------------------------- which AI
  function Find-Claude {
    $c = Get-Command claude -ErrorAction SilentlyContinue
    if ($c) { return $c.Source }
    foreach ($p in "$env:USERPROFILE\.local\bin\claude.exe", "$env:LOCALAPPDATA\Programs\claude\claude.exe") {
      if (Test-Path $p) { return $p }
    }
    return $null
  }
  $script:Claude = $null
  function Setup-Claude {
    $c = Find-Claude
    if (-not $c) {
      Say '  Forever Guide talks to Claude through Claude Code, Anthropic''s own app. It is not on this PC yet.'
      if (-not (YesNo '  Install Claude Code now (free, from claude.ai)?')) { return $false }
      $tmp = Join-Path $env:TEMP 'claude-code-install.ps1'
      Invoke-WebRequest -UseBasicParsing 'https://claude.ai/install.ps1' -OutFile $tmp -ErrorAction Stop
      & powershell -NoProfile -ExecutionPolicy Bypass -File $tmp
      Remove-Item -Force -ErrorAction SilentlyContinue $tmp
      $c = Find-Claude
      if (-not $c) { Warn 'Claude Code did not install.'; return $false }
    }
    Ok "Claude Code: $c"
    $script:Claude = $c
    Write-Conf 'claude_cli'
    return $true
  }
  function Setup-Key {
    Say ''
    Say '  Whose key is it?'
    Say '    1) Anthropic (Claude)    2) OpenAI    3) Google Gemini    4) OpenRouter'
    $k = Read-Host '  Type a number'
    $map = @{ '1' = @('anthropic', 'anthropic_api'); '2' = @('openai', 'openai_api');
              '3' = @('gemini', 'gemini_api'); '4' = @('openrouter', 'openrouter') }
    if (-not $map.ContainsKey($k)) { Warn 'Pick 1, 2, 3 or 4.'; return $false }
    & $Fg connect key $map[$k][0]
    if ($LASTEXITCODE -ne 0) { return $false }
    Write-Conf $map[$k][1]
    return $true
  }

  while ($true) {
    Step 'Which AI do you use?'
    Say '  1) Claude      your Claude Pro or Max plan (through Claude Code)'
    Say '  2) ChatGPT     your ChatGPT Plus or Pro plan'
    Say '  3) None yet    a free OpenRouter account with free models'
    Say '  4) An API key  Anthropic, OpenAI, Gemini or OpenRouter'
    Say '  5) Ollama      a model running on this PC'
    $choice = (Read-Host '  Type a number and press Enter').Trim()
    $ready = $false
    switch ($choice) {
      '1' { $ready = Setup-Claude }
      '2' { Say '  Sign in with ChatGPT in the browser window that opens.'
            & $Fg connect chatgpt
            if ($LASTEXITCODE -eq 0) { Write-Conf 'chatgpt'; $ready = $true } else { Warn 'ChatGPT sign-in did not finish.' } }
      '3' { Say '  Make a free account (or sign in) in the browser window that opens, then press Authorize.'
            & $Fg connect openrouter
            if ($LASTEXITCODE -eq 0) { Write-Conf 'openrouter'; $ready = $true } else { Warn 'OpenRouter sign-in did not finish.' } }
      '4' { $ready = Setup-Key }
      '5' { if (Get-Command ollama -ErrorAction SilentlyContinue) { Write-Conf 'ollama'; $ready = $true }
            else { Warn 'Ollama is not installed (ollama.com). Pick another.' } }
      default { Warn 'Type 1, 2, 3, 4 or 5.' }
    }
    if (-not $ready) { continue }

    Step 'Checking the AI answers'
    $out = & $Fg test 2>&1 | Out-String
    $tested = $LASTEXITCODE
    if ($tested -ne 0 -and $choice -eq '1') {
      & $script:Claude auth status *> $null
      if ($LASTEXITCODE -ne 0) {
        Say '  Sign in with your Claude account in the browser window that opens.'
        & $script:Claude auth login
        $out = & $Fg test 2>&1 | Out-String
        $tested = $LASTEXITCODE
      }
    }
    if ($tested -eq 0) {
      $ans = ($out -split "`r?`n" | Where-Object { $_ -like 'answer:*' } | Select-Object -First 1)
      Ok ($ans -replace '^answer: ', '')
      break
    }
    ($out.Trim() -split "`r?`n" | Select-Object -Last 3) | ForEach-Object { Say "    $_" }
    Warn 'That AI did not answer.'
    if (-not (YesNo '  Pick a different one?')) { Fail 'The AI is not working yet. Run the line again to try once more.' }
  }

  # ------------------------------------------------------------------------------------- background planner
  if (-not $env:FG_NO_AGENT) {
    Step 'Starting the planner'
    $watch = Join-Path $Bin 'fg-watch.exe'
    $ws = New-Object -ComObject WScript.Shell
    $lnk = $ws.CreateShortcut($Shortcut)
    $lnk.TargetPath = $watch
    $lnk.WorkingDirectory = $FgHome
    $lnk.Description = 'Forever Guide: writes a fresh leveling path when you log out of WoW'
    $lnk.Save()
    Stop-Planner
    Start-Process -FilePath $watch -WorkingDirectory $FgHome -WindowStyle Hidden
    Ok 'Running in the background, and again each time you sign in to Windows'
  }

  # ------------------------------------------------------------------------------- a first path if we can
  $saves = Get-ChildItem -Path (Join-Path $Wow 'WTF\Account') -Recurse -Filter 'ForeverGuide.lua' -ErrorAction SilentlyContinue |
           Where-Object { $_.Directory.Name -eq 'SavedVariables' }
  if ($saves) {
    Step 'Writing your first path (about a minute)'
    $first = Join-Path $FgHome 'first-plan.txt'
    & $Fg plan *> $first
    if ($LASTEXITCODE -eq 0) { Ok 'Path ready. In the game, type /reload to see it.' }
    else { Get-Content $first -Tail 3 | ForEach-Object { Say "    $_" }; Warn 'No path this time; the planner tries again next time you log out.' }
  }

  Say ''
  Write-Host 'All set.' -ForegroundColor Green
  Say ''
  Say '  1. Start WoW: Forever. Already in the game? Log out to the character screen and back in.'
  Say '  2. Type /fg to open the guide.'
  Say '  3. Play. Each time you log out or type /reload, a fresh path is written for you.'
  Say '     Press New path in the guide any time to ask for one now.'
  Say ''
  Say '  Change the AI: run the same line again.'
  Say ''
} catch {
  if ($_.Exception.Message -ne 'FG_STOP') {
    Write-Host ''
    Write-Host "  x Something went wrong: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host 'Stuck? Message @wowforeverguide on Instagram with a photo of this window.'
  }
}
}
