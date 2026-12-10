# Starts the local roadmap server (hidden, no console window) every time you sign in to Windows.
# No administrator rights needed. Run from the project folder:  npm run autostart:install
# Optional desktop link to the app:  npm run autostart:install -- -DesktopShortcut
param([switch]$DesktopShortcut)
$ErrorActionPreference = 'Stop'

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if (-not (Test-Path (Join-Path $repo 'dist\index.html'))) { throw 'There is no build yet. Run "npm run build" first.' }
$node = (Get-Command node -ErrorAction Stop).Source

$launcher = Join-Path ([Environment]::GetFolderPath('Startup')) 'roadmap-app.vbs'
$script = @"
' Starts the local roadmap server without a window. Created by scripts\windows\install-autostart.ps1.
CreateObject("WScript.Shell").Run """$node"" ""$repo\scripts\serve.mjs""", 0, False
"@
Set-Content -Path $launcher -Value $script -Encoding Unicode   # UTF-16, so folder names with accents survive

if ($DesktopShortcut) {
  $link = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Roadmaps.url'
  Set-Content -Path $link -Value "[InternetShortcut]`r`nURL=http://127.0.0.1:47821/" -Encoding ASCII
}

# Start it now too (if it is already running, the new copy just exits).
Start-Process -FilePath 'wscript.exe' -ArgumentList "`"$launcher`""
Write-Host "Installed: $launcher"
Write-Host 'The app is at http://127.0.0.1:47821/ and starts by itself when you sign in.'
Write-Host 'After updating the code, run "npm run build"; no restart is needed. If you move this folder or change Node, run this again.'
