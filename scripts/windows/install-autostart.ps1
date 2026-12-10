# Starts the local roadmap server (hidden, no console window) every time you sign in to Windows.
# No administrator rights needed. Run from the project folder:  npm run autostart:install
# Optional desktop link to the app:  npm run autostart:install -- -DesktopShortcut
# There is one installation per Windows user: installing again (for example from a moved folder) replaces it.
param([switch]$DesktopShortcut)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if (-not (Test-Path (Join-Path $repo 'dist\index.html'))) { throw 'There is no build yet. Run "npm run build" first.' }
$node = (Get-Command node -ErrorAction Stop).Source

$launcher = Join-Path ([Environment]::GetFolderPath('Startup')) 'roadmap-app.vbs'

# 1. Refuse, before changing anything, if another program holds the port (on any address).
Assert-PortNotForeign
# 2. Remove an earlier launcher so it cannot start a server again, then stop the earlier server (from any folder,
#    or a manual "npm run serve").
if (Test-Path $launcher) { Remove-Item $launcher }
$null = Stop-Instance

$script = @"
' Starts the local roadmap server without a window (it exits by itself if this file is removed). Created by scripts\windows\install-autostart.ps1.
CreateObject("WScript.Shell").Run """$node"" ""$repo\scripts\serve.mjs"" --launcher """ & WScript.ScriptFullName & """", 0, False
"@
Set-Content -Path $launcher -Value $script -Encoding Unicode   # UTF-16, so folder names with accents survive

if ($DesktopShortcut) {
  $link = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Roadmaps.url'
  Set-Content -Path $link -Value "[InternetShortcut]`r`nURL=http://127.0.0.1:$Port/" -Encoding ASCII
}

# Start it now, and only report success once this folder's server answers on the port.
Start-Process -FilePath 'wscript.exe' -ArgumentList "`"$launcher`""
$running = $null
for ($i = 0; $i -lt 40 -and -not $running; $i++) { Start-Sleep -Milliseconds 250; $running = Get-Instance }
if (-not $running) {
  throw "The launcher is installed ($launcher), but the app did not start. Run 'npm run serve' to see why."
}
$expected = [IO.Path]::GetFullPath((Join-Path $repo 'dist'))
if (-not [string]::Equals([IO.Path]::GetFullPath($running.root), $expected, [StringComparison]::OrdinalIgnoreCase)) {
  throw "The launcher is installed, but the server on port $Port serves $($running.root), not $expected."
}

Write-Host "Installed and running: http://127.0.0.1:$Port/  (starts by itself when you sign in)"
Write-Host 'After updating the code, run "npm run build"; no restart is needed. If you move this folder or change Node, run this install again.'
