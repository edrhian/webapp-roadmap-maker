# Stops the local roadmap server: the program listening on port 47821, and only if it really is "node scripts/serve.mjs".
# Run from the project folder:  npm run stop
$port = 47821
function Get-Listeners { @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) }

$listeners = Get-Listeners
if ($listeners.Count -eq 0) { Write-Host 'The roadmap server is not running.'; exit 0 }

# Check every listener first, so nothing is stopped unless all of them are the roadmap server. The command line must be
# node followed by exactly that script (relative or absolute path, either slash), nothing before or after it.
$entry = '^"?[^"]*\bnode(\.exe)?"?\s+"?([^"]*[\\/])?scripts[\\/]serve\.mjs"?\s*$'
$ids = @($listeners | Select-Object -ExpandProperty OwningProcess -Unique)
foreach ($id in $ids) {
  $command = (Get-CimInstance Win32_Process -Filter "ProcessId = $id").CommandLine
  if (-not $command -or $command -notmatch $entry) {
    Write-Host "Port $port is used by another program (process $id): $command"
    Write-Host 'It was left alone. (A server started with "npm start" is stopped with Ctrl+C in its terminal.)'
    exit 1
  }
}
foreach ($id in $ids) { Stop-Process -Id $id }

# Report success only once the port is really free.
for ($i = 0; $i -lt 10 -and (Get-Listeners).Count -gt 0; $i++) { Start-Sleep -Milliseconds 200 }
if ((Get-Listeners).Count -gt 0) { Write-Host "Something is still listening on port $port."; exit 1 }
Write-Host 'The roadmap server was stopped.'
