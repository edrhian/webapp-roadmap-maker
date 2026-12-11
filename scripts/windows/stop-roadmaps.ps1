# Stops the local roadmap server: the program listening on port 47821, and only if it really is scripts/serve.mjs.
# Run from the project folder:  npm run stop
$port = 47821
$listeners = @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
if ($listeners.Count -eq 0) { Write-Host 'The roadmap server is not running.'; exit 0 }

# Check every listener first, so nothing is stopped unless all of them are the roadmap server.
$ids = @($listeners | Select-Object -ExpandProperty OwningProcess -Unique)
foreach ($id in $ids) {
  $command = (Get-CimInstance Win32_Process -Filter "ProcessId = $id").CommandLine
  if (-not $command -or $command -notmatch 'scripts[\\/]serve\.mjs') {
    Write-Host "Port $port is used by another program (process $id): $command"
    Write-Host 'It was left alone. (A server started with "npm start" is stopped with Ctrl+C in its terminal.)'
    exit 1
  }
}
foreach ($id in $ids) { Stop-Process -Id $id }
Write-Host 'The roadmap server was stopped.'
