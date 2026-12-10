# Removes the sign-in start created by install-autostart.ps1 and stops the running server.
# Your saved roadmaps are not touched (they live in the browser).
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path

$launcher = Join-Path ([Environment]::GetFolderPath('Startup')) 'roadmap-app.vbs'
if (Test-Path $launcher) { Remove-Item $launcher }
$link = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Roadmaps.url'
if (Test-Path $link) { Remove-Item $link }

# Stop only the server started from this folder.
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
  Where-Object { $_.CommandLine -and $_.CommandLine.Contains((Join-Path $repo 'scripts\serve.mjs')) } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Write-Host 'Removed. The app no longer starts with Windows.'
