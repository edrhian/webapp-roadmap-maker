# Starts the local roadmap server (hidden, no console window) every time you sign in to Windows.
# No administrator rights needed. Run from the project folder:  npm run autostart:install
# Optional desktop link to the app:  npm run autostart:install -- -DesktopShortcut
# There is one installation per Windows user: installing again (for example from a moved folder) replaces it.
# If anything fails, the previous launcher (and server) is put back. The desktop link is optional and never
# makes a working installation fail.
param([switch]$DesktopShortcut)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if (-not (Test-Path (Join-Path $repo 'dist\index.html'))) { throw 'There is no build yet. Run "npm run build" first.' }
$node = (Get-Command node -ErrorAction Stop).Source

$launcher = Join-Path ([Environment]::GetFolderPath('Startup')) 'roadmap-app.vbs'
$previous = if (Test-Path $launcher) { [IO.File]::ReadAllBytes($launcher) } else { $null }
# Proves, below, that the server answering is the one started by THIS launcher (not an older one that was
# still starting, or one that used another Node).
$token = [guid]::NewGuid().ToString()

# 1. Refuse, before changing anything, if another program holds the port (on a conflicting address).
Assert-PortNotForeign

try {
  # 2. Remove an earlier launcher so it cannot start a server again, then stop the earlier server (from any
  #    folder, or a manual "npm run serve").
  if (Test-Path $launcher) { Remove-Item $launcher }
  $null = Stop-Instance

  # 3. Write the launcher, start it, and wait until the server it started answers with this token.
  $script = @"
' Starts the local roadmap server without a window (it exits by itself if this file is removed). Created by scripts\windows\install-autostart.ps1.
CreateObject("WScript.Shell").Run """$node"" ""$repo\scripts\serve.mjs"" --launcher """ & WScript.ScriptFullName & """ --token $token", 0, False
"@
  Set-Content -Path $launcher -Value $script -Encoding Unicode   # UTF-16, so folder names with accents survive
  Start-Process -FilePath 'wscript.exe' -ArgumentList "`"$launcher`""
  $running = $null
  for ($i = 0; $i -lt 40 -and -not $running; $i++) {
    Start-Sleep -Milliseconds 250
    $answer = Get-Instance
    if ($answer -and $answer.token -eq $token) { $running = $answer }
  }
  if (-not $running) { throw "The server did not start from the new launcher. Run 'npm run serve' to see why." }
} catch {
  $reason = $_.Exception.Message
  # Put the last working setup back: drop the new launcher (its server then exits by itself), stop what is
  # left of it, restore the old launcher and start the old server again.
  Remove-Item $launcher -ErrorAction SilentlyContinue
  try { $null = Stop-Instance } catch { }
  if ($previous) {
    [IO.File]::WriteAllBytes($launcher, $previous)
    Start-Process -FilePath 'wscript.exe' -ArgumentList "`"$launcher`""
    # Say "restored" only once the old server answers again (a foreign listener, if any, is left untouched).
    $back = $null
    for ($i = 0; $i -lt 40 -and -not $back; $i++) { Start-Sleep -Milliseconds 250; $back = Get-Instance }
    if ($back) { throw "$reason The previous start-up setup was restored and is running." }
    throw "$reason The previous launcher was put back, but its server is not answering on port $Port. Run 'npm run serve' to see why."
  }
  throw $reason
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
