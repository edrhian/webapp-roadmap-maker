# Shared by install-autostart.ps1 and uninstall-autostart.ps1 (dot-sourced).
# The running server is identified by asking the app's own address who is there, and the answer is checked against
# the process that really owns the port. Nothing is guessed from file paths or command lines, so a moved or
# second copy of the project, or an unrelated Node program, is handled correctly.
$Port = 47821
$IdentityUrl = "http://127.0.0.1:$Port/__local-roadmaps"
$Launcher = Join-Path ([Environment]::GetFolderPath('Startup')) 'roadmap-app.vbs'
# While a replacement is under way the last working launcher is also kept here (outside Startup).
$BackupDir = Join-Path $env:LOCALAPPDATA 'local-roadmaps'
$Backup = Join-Path $BackupDir 'launcher.previous.vbs'

# The answer of a Local Roadmaps server on the port ({ app, pid, root }), or $null.
function Get-Instance {
  try {
    $answer = Invoke-RestMethod -Uri $IdentityUrl -TimeoutSec 3 -UseBasicParsing
    if ($answer.app -eq 'local-roadmaps' -and $answer.pid -and $answer.root) { return $answer }
  } catch { }
  return $null
}

# Listeners that conflict with the app's own bind (127.0.0.1): that address itself, or an all-addresses listener
# (0.0.0.0, or :: which also takes IPv4). One on another address (a LAN address, ::1) does not block the port.
function Get-Listeners {
  @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
    Where-Object { $_.LocalAddress -in @('127.0.0.1', '0.0.0.0', '::') })
}

# Throws, changing nothing, if anything other than a Local Roadmaps server holds the port on any address.
function Assert-PortNotForeign {
  $listeners = Get-Listeners
  if ($listeners.Count -eq 0) { return }
  $found = Get-Instance
  foreach ($listener in $listeners) {
    if (-not $found -or [int]$found.pid -ne [int]$listener.OwningProcess) {
      throw "Port $Port is used by another program (process $($listener.OwningProcess), address $($listener.LocalAddress)), not by this app. It was left alone. Close that program (for example 'npm start') and run this again."
    }
  }
}

# Stops the Local Roadmaps server that holds the port, wherever it was started from. Returns $true if one was
# stopped. Throws if the port is held by anything else (which is left alone) or the server does not stop.
# A launch that was already under way cannot outlive this: a server started by the launcher checks that the
# launcher still exists, before and after it starts listening, and exits if it was removed (see serve.mjs), so
# callers remove the launcher first.
function Stop-Instance {
  $stopped = $false
  for ($round = 0; $round -lt 4; $round++) {
    $listeners = Get-Listeners
    if ($listeners.Count -eq 0) {
      if ($round -ge 1) { break }
      Start-Sleep -Milliseconds 1500   # a launch just started may not be listening yet
      continue
    }
    $found = Get-Instance
    foreach ($listener in $listeners) {
      if (-not $found -or [int]$found.pid -ne [int]$listener.OwningProcess) {
        throw "Port $Port is used by another program (process $($listener.OwningProcess), address $($listener.LocalAddress)), not by this app. It was left alone. Close that program (for example 'npm start') and run this again."
      }
    }
    Stop-Process -Id ([int]$found.pid) -Force
    $stopped = $true
    for ($wait = 0; $wait -lt 20 -and (Get-Listeners).Count -gt 0; $wait++) { Start-Sleep -Milliseconds 250 }
  }
  if ((Get-Listeners).Count -gt 0) { throw "The server on port $Port did not stop." }
  return $stopped
}
