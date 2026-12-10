# Starts the local roadmap server (hidden, no console window) every time you sign in to Windows.
# No administrator rights needed. Run from the project folder:  npm run autostart:install
# Optional desktop link to the app:  npm run autostart:install -- -DesktopShortcut
# There is one installation per Windows user: installing again (for example from a moved folder) replaces it.
# If anything fails or the window is closed, the previous launcher (and server) is put back. The desktop link is
# optional and never makes a working installation fail.
param([switch]$DesktopShortcut)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if (-not (Test-Path (Join-Path $repo 'dist\index.html'))) { throw 'There is no build yet. Run "npm run build" first.' }
$node = (Get-Command node -ErrorAction Stop).Source
# Windows expands %NAME% inside the command line a launcher runs, so a path with a percent sign could start a different
# folder than the one written here. Such paths are refused instead of guessed at.
foreach ($path in @($repo, $node)) {
  if ($path.Contains('%')) { throw "The path '$path' contains a percent sign, which the Windows launcher would expand. Move the project (or Node.js) to a path without one." }
}

$launcher = $Launcher; $backupDir = $BackupDir; $backup = $Backup
# The last working launcher is also kept on disk (outside Startup) while a replacement is under way, so a run that
# is cut short (window closed, power loss) is repaired by the next run. An empty file means "there was none".
if (Test-Path $backup) {
  $saved = [IO.File]::ReadAllBytes($backup)
  if ($saved.Length -gt 0) { [IO.File]::WriteAllBytes($launcher, $saved) } else { Remove-Item $launcher -ErrorAction SilentlyContinue }
  Remove-Item $backup
}
$previous = if (Test-Path $launcher) { [IO.File]::ReadAllBytes($launcher) } else { $null }
# The server of the launcher being replaced (if it had a token): rollback only accepts that one. The token is the
# last argument of the generated line, so text earlier in it (a folder name) can't be mistaken for it.
$oldToken = $null
if ($previous -and ([Text.Encoding]::Unicode.GetString($previous) -match '--token ([\w-]+)", 0, False\s*$')) { $oldToken = $Matches[1] }
# Proves, below, that the server answering is the one started by THIS launcher (not an older one that was
# still starting, or one that used another Node).
$token = [guid]::NewGuid().ToString()

# 1. Refuse, before changing anything, if another program holds the port (on a conflicting address).
Assert-PortNotForeign
$null = New-Item -ItemType Directory -Force -Path $backupDir
# Written whole to a temporary file, then renamed, so a half-written file can never count as a backup.
# (An empty array must be passed through a variable: inline it would be enumerated away to $null.)
$bytes = [byte[]]@()
if ($previous) { $bytes = $previous }
[IO.File]::WriteAllBytes("$backup.tmp", $bytes)
Move-Item -Force -Path "$backup.tmp" -Destination $backup

# Puts the last working setup back: drop the new launcher (its server then exits by itself), stop what is left of
# it, restore the old launcher and start the old server again. Runs once; returns a sentence for the error message.
$script:rolledBack = $null
function Restore-Previous {
  if ($null -ne $script:rolledBack) { return $script:rolledBack }
  Remove-Item $launcher -ErrorAction SilentlyContinue
  try { $null = Stop-Instance } catch { }   # a foreign listener, if any, is left untouched
  if (-not $previous) { Remove-Item $backup -ErrorAction SilentlyContinue; return ($script:rolledBack = '') }
  [IO.File]::WriteAllBytes($launcher, $previous)
  Start-Process -FilePath 'wscript.exe' -ArgumentList "`"$launcher`""
  # Say "restored" only once the OLD launcher's server answers (same token; none for a launcher without one).
  $back = $null
  for ($i = 0; $i -lt 40 -and -not $back; $i++) {
    Start-Sleep -Milliseconds 250
    $answer = Get-Instance
    if ($answer -and $answer.token -eq $oldToken) { $back = $answer }
  }
  Remove-Item $backup -ErrorAction SilentlyContinue
  if ($back) { return ($script:rolledBack = 'The previous start-up setup was restored and is running.') }
  return ($script:rolledBack = "The previous launcher was put back, but its server is not answering on port $Port. Run 'npm run serve' to see why.")
}

$done = $false
try {
  # 2. Remove an earlier launcher so it cannot start a server again, then stop the earlier server (from any
  #    folder, or a manual "npm run serve").
  if (Test-Path $launcher) { Remove-Item $launcher }
  $null = Stop-Instance

  # 3. Write the launcher, start it, and wait until the server it started answers with this token.
  $vbs = @"
' Starts the local roadmap server without a window (it exits by itself if this file is removed). Created by scripts\windows\install-autostart.ps1.
CreateObject("WScript.Shell").Run """$node"" ""$repo\scripts\serve.mjs"" --launcher """ & WScript.ScriptFullName & """ --token $token", 0, False
"@
  Set-Content -Path $launcher -Value $vbs -Encoding Unicode   # UTF-16, so folder names with accents survive
  Start-Process -FilePath 'wscript.exe' -ArgumentList "`"$launcher`""
  $running = $null
  for ($i = 0; $i -lt 40 -and -not $running; $i++) {
    Start-Sleep -Milliseconds 250
    $answer = Get-Instance
    if ($answer -and $answer.token -eq $token) { $running = $answer }
  }
  if (-not $running) { throw "The server did not start from the new launcher. Run 'npm run serve' to see why." }
  $done = $true
  # The saved copy must not outlive a successful install (the next run would take it for an interrupted one). If it
  # cannot be deleted, make it a copy of the new launcher instead, so replaying it changes nothing.
  try { Remove-Item $backup -ErrorAction Stop }
  catch {
    try {
      # Published whole (temporary file, then rename), so a failure leaves the existing saved copy intact.
      [IO.File]::WriteAllBytes("$backup.tmp", [IO.File]::ReadAllBytes($launcher))
      Move-Item -Force -Path "$backup.tmp" -Destination $backup
    } catch {
      Remove-Item "$backup.tmp" -ErrorAction SilentlyContinue
      Write-Warning "Installed, but the saved copy $backup could not be removed. Delete it by hand."
    }
  }
} catch {
  $reason = $_.Exception.Message
  throw "$reason $(Restore-Previous)".TrimEnd()
} finally {
  if (-not $done) { $null = Restore-Previous }   # also when stopped with Ctrl+C
}

# Only a convenience, so a failure here must not undo or fail an installation that already works.
if ($DesktopShortcut) {
  try {
    $link = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Roadmaps.url'
    Set-Content -Path $link -Value "[InternetShortcut]`r`nURL=http://127.0.0.1:$Port/" -Encoding ASCII
  } catch { Write-Warning "The desktop shortcut could not be created: $($_.Exception.Message)" }
}
Write-Host "Installed and running: http://127.0.0.1:$Port/  (starts by itself when you sign in)"
Write-Host 'After updating the code, run "npm run build"; no restart is needed. If you move this folder or change Node, run this install again.'
