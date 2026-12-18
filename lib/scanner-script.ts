/**
 * Stetho's Windows scanner (PowerShell 5.1+, no admin needed).
 * Read-only: it changes nothing on the machine. It reads sensors, the battery
 * report and the System event log, then opens Stetho with the results in the
 * URL hash (#scan=...), which browsers never send to a server.
 */
export const SCAN_PS1 = String.raw`
# ---------------------------------------------------------------
#  Stetho scanner - reads your laptop's vitals (read-only, no admin)
#  https://github.com/Shanks-btc/Stetho
# ---------------------------------------------------------------
$ErrorActionPreference = 'SilentlyContinue'
$Origin = '__STETHO_ORIGIN__'

function Say($label, $value, $color = 'Gray') {
  Write-Host ('  {0,-26}' -f $label) -NoNewline -ForegroundColor DarkGray
  Write-Host $value -ForegroundColor $color
}

Write-Host ''
Write-Host '  STETHO  ' -NoNewline -BackgroundColor DarkGreen -ForegroundColor White
Write-Host '  listening to your laptop...' -ForegroundColor Green
Write-Host ''

$scan = [ordered]@{ v = 1; ts = (Get-Date).ToString('o') }

# --- Device ---------------------------------------------------------------
$cs  = Get-CimInstance Win32_ComputerSystem
$os  = Get-CimInstance Win32_OperatingSystem
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$uptime = [math]::Round(((Get-Date) - $os.LastBootUpTime).TotalHours, 1)
$scan.device = [ordered]@{
  manufacturer = "$($cs.Manufacturer)".Trim()
  model        = "$($cs.Model)".Trim()
  cpu          = "$($cpu.Name)".Trim()
  cores        = [int]$cpu.NumberOfLogicalProcessors
  ramGB        = [math]::Round($cs.TotalPhysicalMemory / 1GB)
  os           = "$($os.Caption)".Replace('Microsoft ', '').Trim()
  uptimeHours  = $uptime
}
Say 'Device' "$($scan.device.manufacturer) $($scan.device.model)" 'White'

# --- CPU load & memory ----------------------------------------------------
$load = [int](Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average
$scan.cpu = @{ loadPct = $load }
$totalKB = [double]$os.TotalVisibleMemorySize; $freeKB = [double]$os.FreePhysicalMemory
$usedPct = if ($totalKB -gt 0) { [int](100 * ($totalKB - $freeKB) / $totalKB) } else { $null }
$scan.memory = @{ totalGB = [math]::Round($totalKB / 1MB, 1); usedPct = $usedPct }
Say 'CPU load' "$load%" $(if ($load -ge 80) { 'Red' } else { 'Green' })
Say 'Memory in use' "$usedPct%" $(if ($usedPct -ge 90) { 'Red' } elseif ($usedPct -ge 80) { 'Yellow' } else { 'Green' })

# --- Temperature (often hidden without admin) -----------------------------
$temps = @(); $tsrc = 'unavailable without admin'
try {
  $tz = Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction Stop
  $temps = @($tz | ForEach-Object { [math]::Round($_.CurrentTemperature / 10 - 273.15) }); $tsrc = 'ACPI thermal zone'
} catch {
  try {
    $c = Get-Counter '\Thermal Zone Information(*)\Temperature' -ErrorAction Stop
    $temps = @($c.CounterSamples | ForEach-Object { [math]::Round($_.CookedValue - 273.15) }); $tsrc = 'Thermal Zone counter'
  } catch {}
}
$temps = @($temps | Where-Object { $_ -gt 0 -and $_ -lt 130 })
$maxC = if ($temps.Count) { ($temps | Measure-Object -Maximum).Maximum } else { $null }
$scan.thermal = @{ maxC = $maxC; zonesC = $temps; source = $tsrc }
if ($maxC) { Say 'Temperature' "$maxC C" $(if ($maxC -ge 90) { 'Red' } elseif ($maxC -ge 80) { 'Yellow' } else { 'Green' }) }
else { Say 'Temperature' 'hidden by Windows (run as admin to read it)' 'DarkGray' }

# --- Battery (powercfg battery report, no admin) --------------------------
$bat = Get-CimInstance Win32_Battery | Select-Object -First 1
if ($bat) {
  $b = [ordered]@{ present = $true; percent = [int]$bat.EstimatedChargeRemaining; charging = ($bat.BatteryStatus -eq 2) }
  $xmlPath = Join-Path $env:TEMP 'stetho-battery.xml'
  powercfg /batteryreport /xml /output "$xmlPath" | Out-Null
  if (Test-Path $xmlPath) {
    [xml]$br = Get-Content $xmlPath
    $one = @($br.BatteryReport.Batteries.Battery)[0]
    if ($one) {
      $b.designMWh = [double]$one.DesignCapacity
      $b.fullMWh   = [double]$one.FullChargeCapacity
      $b.cycles    = [int]$one.CycleCount
      if ($b.designMWh -gt 0) { $b.healthPct = [int](100 * $b.fullMWh / $b.designMWh) }
    }
    Remove-Item $xmlPath -Force
  }
  $scan.battery = $b
  if ($b.healthPct) { Say 'Battery health' "$($b.healthPct)%  ($($b.cycles) cycles)" $(if ($b.healthPct -lt 65) { 'Red' } elseif ($b.healthPct -lt 80) { 'Yellow' } else { 'Green' }) }
} else { $scan.battery = @{ present = $false } }

# --- Disks ----------------------------------------------------------------
$scan.disks = @(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object {
  $size = [math]::Round($_.Size / 1GB); $free = [math]::Round($_.FreeSpace / 1GB)
  [ordered]@{ drive = $_.DeviceID; sizeGB = $size; freeGB = $free; freePct = $(if ($size) { [int](100 * $free / $size) } else { 0 }) }
})
$sys = $scan.disks | Where-Object { $_.drive -eq 'C:' } | Select-Object -First 1
if ($sys) { Say 'Free space C:' "$($sys.freeGB) GB ($($sys.freePct)%)" $(if ($sys.freePct -lt 8) { 'Red' } elseif ($sys.freePct -lt 15) { 'Yellow' } else { 'Green' }) }

# --- Processes & startup apps ---------------------------------------------
$scan.topProcs = @(Get-Process | Group-Object ProcessName | ForEach-Object {
  [ordered]@{ name = $_.Name; memMB = [int](($_.Group | Measure-Object WorkingSet64 -Sum).Sum / 1MB); cpuSec = [int](($_.Group | Measure-Object CPU -Sum).Sum) }
} | Sort-Object { $_.memMB } -Descending | Select-Object -First 8)
$scan.startup = @(Get-CimInstance Win32_StartupCommand | Select-Object -First 40 | ForEach-Object { [ordered]@{ name = "$($_.Name)" } })
Say 'Startup apps' "$($scan.startup.Count)" $(if ($scan.startup.Count -ge 12) { 'Yellow' } else { 'Green' })

# --- Event log: sudden shutdowns, crashes, throttling (last 14 days) ------
$since = (Get-Date).AddDays(-14)
$ev = @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; StartTime = $since; Id = 41, 6008, 1001, 37 } -ErrorAction SilentlyContinue)
$k41  = @($ev | Where-Object { $_.Id -eq 41 -and $_.ProviderName -like '*Kernel-Power*' })
$u6008 = @($ev | Where-Object { $_.Id -eq 6008 })
$bug  = @($ev | Where-Object { $_.Id -eq 1001 -and $_.ProviderName -like '*WER-SystemErrorReporting*' })
$thr  = @($ev | Where-Object { $_.Id -eq 37 -and $_.ProviderName -like '*Kernel-Processor-Power*' })
$recent = @($ev | Where-Object { $_.Id -in 41, 1001, 37 } | Select-Object -First 6 | ForEach-Object {
  $msg = "$($_.Message)".Split([char]10)[0].Trim(); if ($msg.Length -gt 140) { $msg = $msg.Substring(0, 140) }
  [ordered]@{ time = $_.TimeCreated.ToString('s'); id = $_.Id; source = ($_.ProviderName -replace 'Microsoft-Windows-', ''); message = $msg }
})
$scan.events = [ordered]@{
  unexpectedShutdowns14d = $u6008.Count + $k41.Count
  kernelPower41_14d      = $k41.Count
  bugchecks14d           = $bug.Count
  throttling14d          = $thr.Count
  recent                 = $recent
}
Say 'Sudden shutdowns (14d)' "$($k41.Count)" $(if ($k41.Count -ge 3) { 'Red' } elseif ($k41.Count -ge 1) { 'Yellow' } else { 'Green' })
if ($thr.Count) { Say 'Thermal throttling (14d)' "$($thr.Count)" 'Yellow' }
if ($bug.Count) { Say 'Blue screens (14d)' "$($bug.Count)" 'Red' }

# --- Power plan -----------------------------------------------------------
$plan = (powercfg /getactivescheme) -replace '.*\((.*)\).*', '$1'
$scan.power = @{ plan = "$plan".Trim() }

# --- Pack & open Stetho ---------------------------------------------------
$json  = $scan | ConvertTo-Json -Depth 6 -Compress
$bytes = [Text.Encoding]::UTF8.GetBytes($json)
$ms = New-Object IO.MemoryStream
$gz = New-Object IO.Compression.GZipStream($ms, [IO.Compression.CompressionMode]::Compress)
$gz.Write($bytes, 0, $bytes.Length); $gz.Close()
$payload = [Convert]::ToBase64String($ms.ToArray()).TrimEnd('=').Replace('+', '-').Replace('/', '_')

Write-Host ''
if ($payload.Length -lt 28000) {
  Write-Host '  Scan done. Opening Stetho in your browser...' -ForegroundColor Green
  Start-Process "$Origin/#scan=$payload"
} else {
  Set-Clipboard -Value $payload
  Write-Host '  Scan done. Copied to clipboard - paste it into Stetho.' -ForegroundColor Green
  Start-Process "$Origin/#paste"
}
Write-Host ''
`;
