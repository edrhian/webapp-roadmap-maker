# Removes the sign-in start created by install-autostart.ps1 and stops the running server, wherever it was started
# from. Your saved roadmaps are not touched (they live in the browser).
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

# Remove the launcher first, so nothing can start the server again while it is being stopped.
$launcher = Join-Path ([Environment]::GetFolderPath('Startup')) 'roadmap-app.vbs'
if (Test-Path $launcher) { Remove-Item $launcher }
$link = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Roadmaps.url'
if (Test-Path $link) { Remove-Item $link }

$was = Stop-Instance
if ($was) { Write-Host 'Removed. The app no longer starts with Windows, and the running server was stopped.' }
else { Write-Host 'Removed. The app no longer starts with Windows (it was not running).' }
