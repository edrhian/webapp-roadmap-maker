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

# Free the port first: stops an earlier installation (from any folder) or a manual "npm run serve", but refuses,
# without touching it, anything else that holds the port.
$null = Stop-Instance

$launcher = Join-Path ([Environment]::GetFolderPath('Startup')) 'roadmap-app.vbs'
$script = @"
' Starts the local roadmap server without a window. Created by scripts\windows\install-autostart.ps1.
CreateObject("WScript.Shell").Run """$node"" ""$repo\scripts\serve.mjs""", 0, False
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
