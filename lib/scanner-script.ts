/**
 * Stetho's Windows scanner (PowerShell 5.1+, no admin needed).
 * Read-only: it changes nothing on the machine. It reads sensors, the battery
 * report and the System event log, opens Stetho with the results in the URL
 * hash (#scan=...), then keeps a Live link open on 127.0.0.1 only, guarded by a
 * random token, so the page can stream readings while you fix things.
 * Close the window (or Ctrl+C) to end it; it also stops by itself after 45 min.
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

function Get-Temps {
  $temps = @(); $src = 'unavailable without admin'
  try {
    $tz = Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction Stop
    $temps = @($tz | ForEach-Object { [math]::Round($_.CurrentTemperature / 10 - 273.15) }); $src = 'ACPI thermal zone'
  } catch {
    try {
      $c = Get-Counter '\Thermal Zone Information(*)\Temperature' -ErrorAction Stop
      $temps = @($c.CounterSamples | ForEach-Object { [math]::Round($_.CookedValue - 273.15) }); $src = 'Thermal Zone counter'
    } catch {}
  }
  $temps = @($temps | Where-Object { $_ -gt 0 -and $_ -lt 130 })
  $max = if ($temps.Count) { ($temps | Measure-Object -Maximum).Maximum } else { $null }
  return @{ maxC = $max; zonesC = $temps; source = $src }
}

function Get-TopProcs($n) {
  return @(Get-Process | Group-Object ProcessName | ForEach-Object {
    [ordered]@{ name = $_.Name; memMB = [int](($_.Group | Measure-Object WorkingSet64 -Sum).Sum / 1MB); cpuSec = [int](($_.Group | Measure-Object CPU -Sum).Sum) }
  } | Sort-Object { $_.memMB } -Descending | Select-Object -First $n)
}

function Get-PowerPlan { return ("" + ((powercfg /getactivescheme) -replace '.*\((.*)\).*', '$1')).Trim() }

function Get-StethoScan {
  $scan = [ordered]@{ v = 1; ts = (Get-Date).ToString('o') }
  $cs  = Get-CimInstance Win32_ComputerSystem
  $os  = Get-CimInstance Win32_OperatingSystem
  $cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
  $scan.device = [ordered]@{
    manufacturer = "$($cs.Manufacturer)".Trim()
    model        = "$($cs.Model)".Trim()
    cpu          = "$($cpu.Name)".Trim()
    cores        = [int]$cpu.NumberOfLogicalProcessors
    ramGB        = [math]::Round($cs.TotalPhysicalMemory / 1GB)
    os           = "$($os.Caption)".Replace('Microsoft ', '').Trim()
    uptimeHours  = [math]::Round(((Get-Date) - $os.LastBootUpTime).TotalHours, 1)
  }
  $scan.cpu = @{ loadPct = [int](Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average }
  $totalKB = [double]$os.TotalVisibleMemorySize; $freeKB = [double]$os.FreePhysicalMemory
  $scan.memory = @{ totalGB = [math]::Round($totalKB / 1MB, 1); usedPct = $(if ($totalKB -gt 0) { [int](100 * ($totalKB - $freeKB) / $totalKB) } else { $null }) }
  $scan.thermal = Get-Temps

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
  } else { $scan.battery = @{ present = $false } }

  $scan.disks = @(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object {
    $size = [math]::Round($_.Size / 1GB); $free = [math]::Round($_.FreeSpace / 1GB)
    [ordered]@{ drive = $_.DeviceID; sizeGB = $size; freeGB = $free; freePct = $(if ($size) { [int](100 * $free / $size) } else { 0 }) }
  })
  $scan.topProcs = Get-TopProcs 8
  $scan.startup = @(Get-CimInstance Win32_StartupCommand | Select-Object -First 40 | ForEach-Object { [ordered]@{ name = "$($_.Name)" } })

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
  $scan.power = @{ plan = Get-PowerPlan }
  return $scan
}

function Get-LiveVitals {
  $os = Get-CimInstance Win32_OperatingSystem
  $totalKB = [double]$os.TotalVisibleMemorySize; $freeKB = [double]$os.FreePhysicalMemory
  $bat = Get-CimInstance Win32_Battery | Select-Object -First 1
  $c = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'"
  $t = Get-Temps
  return [ordered]@{
    tempC        = $t.maxC
    cpuPct       = [int](Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average
    memPct       = $(if ($totalKB -gt 0) { [int](100 * ($totalKB - $freeKB) / $totalKB) } else { $null })
    diskFreePct  = $(if ($c -and $c.Size) { [int](100 * $c.FreeSpace / $c.Size) } else { $null })
    batteryPct   = $(if ($bat) { [int]$bat.EstimatedChargeRemaining } else { $null })
    charging     = $(if ($bat) { $bat.BatteryStatus -eq 2 } else { $null })
    powerPlan    = Get-PowerPlan
    startupCount = @(Get-CimInstance Win32_StartupCommand).Count
    topProcs     = @(Get-TopProcs 3 | ForEach-Object { [ordered]@{ name = $_.name; memMB = $_.memMB } })
  }
}

Write-Host ''
Write-Host '  STETHO  ' -NoNewline -BackgroundColor DarkCyan -ForegroundColor White
Write-Host '  listening to your laptop...' -ForegroundColor Cyan
Write-Host ''

$scan = Get-StethoScan
Say 'Device' "$($scan.device.manufacturer) $($scan.device.model)" 'White'
Say 'CPU load' "$($scan.cpu.loadPct)%" $(if ($scan.cpu.loadPct -ge 80) { 'Red' } else { 'Green' })
Say 'Memory in use' "$($scan.memory.usedPct)%" $(if ($scan.memory.usedPct -ge 90) { 'Red' } elseif ($scan.memory.usedPct -ge 80) { 'Yellow' } else { 'Green' })
if ($scan.thermal.maxC) { Say 'Temperature' "$($scan.thermal.maxC) C" $(if ($scan.thermal.maxC -ge 90) { 'Red' } elseif ($scan.thermal.maxC -ge 80) { 'Yellow' } else { 'Green' }) }
else { Say 'Temperature' 'hidden by Windows (run as admin to read it)' 'DarkGray' }
if ($scan.battery.healthPct) { Say 'Battery health' "$($scan.battery.healthPct)%  ($($scan.battery.cycles) cycles)" $(if ($scan.battery.healthPct -lt 65) { 'Red' } elseif ($scan.battery.healthPct -lt 80) { 'Yellow' } else { 'Green' }) }
$sys = $scan.disks | Where-Object { $_.drive -eq 'C:' } | Select-Object -First 1
if ($sys) { Say 'Free space C:' "$($sys.freeGB) GB ($($sys.freePct)%)" $(if ($sys.freePct -lt 8) { 'Red' } elseif ($sys.freePct -lt 15) { 'Yellow' } else { 'Green' }) }
Say 'Startup apps' "$($scan.startup.Count)" $(if ($scan.startup.Count -ge 12) { 'Yellow' } else { 'Green' })
Say 'Sudden shutdowns (14d)' "$($scan.events.kernelPower41_14d)" $(if ($scan.events.kernelPower41_14d -ge 3) { 'Red' } elseif ($scan.events.kernelPower41_14d -ge 1) { 'Yellow' } else { 'Green' })
if ($scan.events.throttling14d) { Say 'Thermal throttling (14d)' "$($scan.events.throttling14d)" 'Yellow' }
if ($scan.events.bugchecks14d) { Say 'Blue screens (14d)' "$($scan.events.bugchecks14d)" 'Red' }

# --- Live link: 127.0.0.1 only, random token -------------------------------
$listener = $null; $Port = 0
foreach ($p in 47823..47830) {
  try { $l = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $p); $l.Start(); $listener = $l; $Port = $p; break } catch {}
}
$Token = -join ((1..24) | ForEach-Object { '0123456789abcdef'[(Get-Random -Maximum 16)] })
if ($listener) { $scan.live = [ordered]@{ port = $Port; token = $Token } }

# --- Pack & open Stetho ------------------------------------------------------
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

if (-not $listener) { Write-Host '  (Live Mode unavailable: no free local port.)' -ForegroundColor DarkGray; return }

Write-Host ''
Write-Host '  LIVE  ' -NoNewline -BackgroundColor DarkGreen -ForegroundColor White
Write-Host "  streaming readings to Stetho (127.0.0.1:$Port). Keep this window open while you fix." -ForegroundColor Green
Write-Host '         If your browser asks to access devices on your local network, choose Allow.' -ForegroundColor DarkGray
Write-Host '         Close this window or press Ctrl+C to stop.' -ForegroundColor DarkGray

function Send-Response($stream, $status, $body) {
  $data = [Text.Encoding]::UTF8.GetBytes($body)
  $head = "HTTP/1.1 $status" + [char]13 + [char]10 +
    "Content-Type: application/json; charset=utf-8" + [char]13 + [char]10 +
    "Access-Control-Allow-Origin: *" + [char]13 + [char]10 +
    "Access-Control-Allow-Private-Network: true" + [char]13 + [char]10 +
    "Access-Control-Allow-Methods: GET, OPTIONS" + [char]13 + [char]10 +
    "Access-Control-Allow-Headers: *" + [char]13 + [char]10 +
    "Cache-Control: no-store" + [char]13 + [char]10 +
    "Content-Length: $($data.Length)" + [char]13 + [char]10 +
    "Connection: close" + [char]13 + [char]10 + [char]13 + [char]10
  $hb = [Text.Encoding]::ASCII.GetBytes($head)
  $stream.Write($hb, 0, $hb.Length)
  if ($data.Length) { $stream.Write($data, 0, $data.Length) }
}

$deadline = (Get-Date).AddMinutes(45)
$lastSample = [datetime]::MinValue
$vitals = '{}'
try {
  while ((Get-Date) -lt $deadline) {
    if (((Get-Date) - $lastSample).TotalSeconds -ge 2) {
      $vitals = Get-LiveVitals | ConvertTo-Json -Depth 4 -Compress
      $lastSample = Get-Date
    }
    if (-not $listener.Pending()) { Start-Sleep -Milliseconds 80; continue }
    $client = $listener.AcceptTcpClient()
    try {
      $client.ReceiveTimeout = 2000
      $stream = $client.GetStream()
      $reader = New-Object System.IO.StreamReader($stream)
      $first = $reader.ReadLine()
      while ($true) { $h = $reader.ReadLine(); if ($null -eq $h -or $h -eq '') { break } }
      $parts = "$first".Split(' ')
      $method = $parts[0]; $target = $(if ($parts.Length -gt 1) { $parts[1] } else { '/' })
      if ($method -eq 'OPTIONS') { Send-Response $stream '204 No Content' '' }
      elseif ($target -notmatch ('[?&]t=' + $Token + '($|&)')) { Send-Response $stream '403 Forbidden' '{"error":"bad token"}' }
      elseif ($target -like '/vitals*') { Send-Response $stream '200 OK' $vitals }
      elseif ($target -like '/scan*') {
        Write-Host '  Re-scan requested by Stetho...' -ForegroundColor Cyan
        $fresh = Get-StethoScan
        Send-Response $stream '200 OK' ($fresh | ConvertTo-Json -Depth 6 -Compress)
        $deadline = (Get-Date).AddMinutes(10)
      }
      else { Send-Response $stream '404 Not Found' '{}' }
    } catch {} finally { $client.Close() }
  }
} finally {
  $listener.Stop()
  Write-Host '  Live link closed.' -ForegroundColor DarkGray
}
`;
