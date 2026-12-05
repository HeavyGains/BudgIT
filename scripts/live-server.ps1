# Keeps the BudgIT production server running. Started by the "BudgIT" task
# that `npm run live:install` registers in Task Scheduler. If the server
# exits (a crash, or port 3001 is busy because a dev server is on it), it
# waits a few seconds and starts it again.

$ErrorActionPreference = "Continue"
$root = Split-Path -Parent $PSScriptRoot
$port = if ($env:BUDGIT_PORT) { $env:BUDGIT_PORT } else { "3001" }
$logDir = Join-Path $root "logs"
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir "live.log"

Set-Location $root
$env:NODE_ENV = "production"
$next = Join-Path $root "node_modules\next\dist\bin\next"
$node = (Get-Command node -ErrorAction Stop).Source

function Write-Log($msg) {
  Add-Content -Encoding utf8 $log "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $msg"
}

# cmd does the redirect so the log stays plain UTF-8 text.
function Invoke-Next($nextArgs) {
  cmd /c "`"$node`" `"$next`" $nextArgs >> `"$log`" 2>&1"
}

# Keep the log from growing forever.
if ((Test-Path $log) -and (Get-Item $log).Length -gt 5MB) {
  Move-Item -Force $log (Join-Path $logDir "live.old.log")
}

$delay = 5
while ($true) {
  if (-not (Test-Path (Join-Path $root ".next\BUILD_ID"))) {
    Write-Log "No production build yet. Building."
    Invoke-Next "build"
  }
  Write-Log "Starting BudgIT on port $port"
  $started = Get-Date
  Invoke-Next "start -p $port -H 0.0.0.0"
  Write-Log "Server stopped (exit code $LASTEXITCODE)"
  # Back off when it keeps failing fast (port busy), reset after a good run.
  if (((Get-Date) - $started).TotalSeconds -gt 60) { $delay = 5 } else { $delay = [Math]::Min($delay * 2, 60) }
  Start-Sleep -Seconds $delay
}
