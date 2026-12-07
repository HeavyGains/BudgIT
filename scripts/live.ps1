# Controls the always-on BudgIT server (production build on port 3001).
#   npm run live:install    start BudgIT whenever you sign in to Windows
#   npm run live:uninstall  remove that
#   npm run live:start      start it now
#   npm run live:stop       stop it (frees port 3001 for `npm run dev`)
#   npm run live:update     rebuild from the current code and restart
#   npm run live:status     is it running, and the last lines of its log
param([Parameter(Mandatory)][ValidateSet("install", "uninstall", "start", "stop", "update", "status")][string]$Action)

$ErrorActionPreference = "Stop"
$task = "BudgIT"
$root = Split-Path -Parent $PSScriptRoot
$server = Join-Path $PSScriptRoot "live-server.ps1"
$log = Join-Path $root "logs\live.log"
$port = if ($env:BUDGIT_PORT) { [int]$env:BUDGIT_PORT } else { 3001 }

function Get-Task { Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue }

# The process listening on the port, and whether it is a dev server.
function Get-Listener {
  $listen = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $listen) { return $null }
  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($listen.OwningProcess)"
  $parent = Get-CimInstance Win32_Process -Filter "ProcessId=$($p.ParentProcessId)" -ErrorAction SilentlyContinue
  [pscustomobject]@{
    Process = $p
    Parent  = $parent
    IsDev   = "$($p.CommandLine) $($parent.CommandLine)" -match "next`"? dev(\s|$)"
  }
}

function Stop-Live {
  # End the watcher and everything it started (cmd, next, the server).
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
    Where-Object { $_.CommandLine -match "live-server\.ps1" -and $_.ProcessId -ne $PID } |
    ForEach-Object { taskkill /PID $_.ProcessId /T /F *> $null }
  if (Get-Task) { Stop-ScheduledTask -TaskName $task }
  # A server left behind by an earlier watcher. Never touch a dev server.
  $l = Get-Listener
  if ($l -and -not $l.IsDev -and $l.Process.CommandLine -match [regex]::Escape($root)) {
    if ($l.Parent -and $l.Parent.CommandLine -match "next`"? start") { taskkill /PID $l.Parent.ProcessId /T /F *> $null }
    else { taskkill /PID $l.Process.ProcessId /T /F *> $null }
  }
}

function Start-Live {
  if (-not (Get-Task)) {
    Write-Host "BudgIT isn't installed yet. Run: npm run live:install"
    exit 1
  }
  Start-ScheduledTask -TaskName $task
  $l = Get-Listener
  if ($l -and $l.IsDev) {
    Write-Host "A dev server is on port $port. Stop it (Ctrl+C in its window) and BudgIT takes over within a minute."
    return
  }
  Write-Host "Starting BudgIT on port $port. Give it about 10 seconds, then open http://localhost:$port"
}

function Show-Status {
  $t = Get-Task
  if ($t) { Write-Host "Auto-start task: installed ($($t.State))" } else { Write-Host "Auto-start task: not installed" }
  $l = Get-Listener
  if ($l) {
    $kind = if ($l.IsDev) { "a dev server (npm run dev)" } else { "the always-on server" }
    Write-Host "Port ${port}: in use by $kind, process $($l.Process.ProcessId)"
  } else {
    Write-Host "Port ${port}: nothing is listening"
  }
  if (Test-Path $log) {
    Write-Host "`nLast lines of logs\live.log:"
    Get-Content $log -Tail 8 | ForEach-Object { Write-Host "  $_" }
  }
}

switch ($Action) {
  "install" {
    $user = "$env:USERDOMAIN\$env:USERNAME"
    $taskAction = New-ScheduledTaskAction -Execute "powershell.exe" `
      -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$server`"" `
      -WorkingDirectory $root
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
    # Watchdog: the task's restart setting only covers a failed launch, not the
    # watcher being killed (a stray Ctrl+C took BudgIT down on 2026-12-06).
    # Firing every 5 minutes starts it again; IgnoreNew makes it a no-op while
    # it's running. After live:stop it comes back within 5 minutes; while a dev
    # server holds the port it just waits, then takes over when dev stops.
    $watchdog = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5)
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
      -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
      -MultipleInstances IgnoreNew -StartWhenAvailable
    $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
    Register-ScheduledTask -TaskName $task -Action $taskAction -Trigger @($trigger, $watchdog) -Settings $settings `
      -Principal $principal -Description "Keeps BudgIT running on port $port" -Force | Out-Null
    Write-Host "Installed: BudgIT will start each time you sign in to Windows."
    Start-Live
  }
  "uninstall" {
    Stop-Live
    if (Get-Task) { Unregister-ScheduledTask -TaskName $task -Confirm:$false }
    Write-Host "Removed. BudgIT no longer starts on its own."
  }
  "start" { Start-Live }
  "stop" {
    Stop-Live
    Write-Host "Stopped. Port $port is free for npm run dev. BudgIT starts again on its own within 5 minutes and waits for the port; npm run live:start brings it back now."
  }
  "update" {
    Stop-Live
    # Keep the watchdog from starting the server halfway through the build.
    if (Get-Task) { Disable-ScheduledTask -TaskName $task | Out-Null }
    Push-Location $root
    try {
      & node (Join-Path $root "node_modules\next\dist\bin\next") build
      if ($LASTEXITCODE -ne 0) { throw "Build failed; BudgIT was not restarted." }
    } finally {
      Pop-Location
      # Re-enabled even when the build fails, so the watchdog brings back the old build.
      if (Get-Task) { Enable-ScheduledTask -TaskName $task | Out-Null }
    }
    Start-Live
  }
  "status" { Show-Status }
}
