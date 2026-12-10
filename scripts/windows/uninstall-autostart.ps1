# Removes the sign-in start created by install-autostart.ps1 and stops the running server, wherever it was started
# from. Your saved roadmaps are not touched (they live in the browser).
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

# Remove the launcher first, so nothing can start the server again while it is being stopped.
if (Test-Path $Launcher) { Remove-Item $Launcher }
# Also drop a pending saved launcher (left by an install that was cut short), so no later install can bring it back.
foreach ($leftover in @($Backup, "$Backup.tmp")) { if (Test-Path $leftover) { Remove-Item $leftover } }
# Only a convenience: a failure here must not stop the server from being stopped.
try {
  $link = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Roadmaps.url'
  if (Test-Path $link) { Remove-Item $link }
} catch { Write-Warning "The desktop shortcut could not be removed: $($_.Exception.Message)" }

$was = Stop-Instance
if ($was) { Write-Host 'Removed. The app no longer starts with Windows, and the running server was stopped.' }
else { Write-Host 'Removed. The app no longer starts with Windows (it was not running).' }
