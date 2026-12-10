# Shared by install-autostart.ps1 and uninstall-autostart.ps1 (dot-sourced).
# The running server is identified by asking the app's own address who is there, and the answer is checked against
# the process that really owns the port. Nothing is guessed from file paths or command lines, so a moved or
# second copy of the project, or an unrelated Node program, is handled correctly.
$Port = 47821
$IdentityUrl = "http://127.0.0.1:$Port/__local-roadmaps"

# The answer of a Local Roadmaps server on the port ({ app, pid, root }), or $null.
function Get-Instance {
  try {
    $answer = Invoke-RestMethod -Uri $IdentityUrl -TimeoutSec 3 -UseBasicParsing
    if ($answer.app -eq 'local-roadmaps' -and $answer.pid -and $answer.root) { return $answer }
  } catch { }
  return $null
}

function Get-Listener {
  Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
}

# Stops the Local Roadmaps server that holds the port, wherever it was started from. Returns $true if one was
# stopped. Throws if the port is held by anything else (which is left alone) or the server does not stop.
function Stop-Instance {
  $stopped = $false
  # Several rounds: a launch that was already under way can start listening just after the first stop.
  for ($round = 0; $round -lt 4; $round++) {
    $listener = Get-Listener
    if (-not $listener) {
      if ($round -ge 1) { break }
      Start-Sleep -Milliseconds 1500
      continue
    }
    $found = Get-Instance
    if (-not $found -or [int]$found.pid -ne [int]$listener.OwningProcess) {
      throw "Port $Port is used by another program (process $($listener.OwningProcess)), not by this app. It was left alone. Close that program (for example 'npm start') and run this again."
    }
    Stop-Process -Id ([int]$found.pid) -Force
    $stopped = $true
    for ($wait = 0; $wait -lt 20 -and (Get-Listener); $wait++) { Start-Sleep -Milliseconds 250 }
  }
  if (Get-Listener) { throw "The server on port $Port did not stop." }
  return $stopped
}
