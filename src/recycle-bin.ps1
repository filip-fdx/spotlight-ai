# Looks into the Windows Recycle Bin for Spotlight AI and prints one JSON object.
#
#   LMS_BIN_ACTION = list     what is in the bin
#                    restore  put the named items back where they came from
#                    delete   remove the named items for good
#                    empty    remove everything for good
#   LMS_BIN_NAMES  = JSON array of item names (for restore and delete)
#
# The app asks the user before running anything but "list".
# (This file is fed to PowerShell on standard input: keep it plain ASCII.)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$action = $env:LMS_BIN_ACTION
$names = @()
if ($env:LMS_BIN_NAMES) { $names = @($env:LMS_BIN_NAMES | ConvertFrom-Json) }

$shell = New-Object -ComObject Shell.Application
$bin = $shell.Namespace(10)   # 10 = the Recycle Bin

function Get-BinItems {
  foreach ($item in @($bin.Items())) {
    $name = $item.Name
    # Explorer may hide file extensions; the stored file still has it.
    $ext = [System.IO.Path]::GetExtension($item.Path)
    if ($ext -and -not $name.ToLower().EndsWith($ext.ToLower())) { $name = $name + $ext }
    [pscustomobject]@{
      item = $item
      name = $name
      from = $bin.GetDetailsOf($item, 1)      # column 1 = original location
      deleted = ($bin.GetDetailsOf($item, 2) -replace '[^\x20-\x7E]', '')   # column 2 = date deleted
      size = [int64]$item.Size
      path = $item.Path
    }
  }
}

# An item is named by its file name, or by its full original path.
function Select-Named($items) {
  $picked = @(); $missing = @()
  foreach ($wanted in $names) {
    $w = ([string]$wanted).Trim().ToLower()
    $hit = @($items | Where-Object { $_.name.ToLower() -eq $w -or (Join-Path $_.from $_.name).ToLower() -eq $w -or [System.IO.Path]::GetFileNameWithoutExtension($_.name).ToLower() -eq $w })
    if ($hit.Count -gt 0) { $picked += $hit } else { $missing += [string]$wanted }
  }
  @{ picked = @($picked | Select-Object -Unique); missing = $missing }
}

$items = @(Get-BinItems)

if ($action -eq 'list') {
  @{ count = $items.Count; items = @($items | Select-Object -First 200 | ForEach-Object { @{ name = $_.name; from = $_.from; deleted = $_.deleted; size = $_.size } }) } | ConvertTo-Json -Depth 4 -Compress
  exit
}

if ($action -eq 'empty') {
  Clear-RecycleBin -Force -ErrorAction SilentlyContinue
  @{ emptied = $items.Count } | ConvertTo-Json -Compress
  exit
}

$chosen = Select-Named $items
$done = @(); $failed = @()

if ($action -eq 'delete') {
  foreach ($entry in $chosen.picked) {
    try {
      Remove-Item -LiteralPath $entry.path -Recurse -Force
      # Each deleted file has a small companion record next to it ($R... data, $I... record).
      $leaf = Split-Path $entry.path -Leaf
      if ($leaf.StartsWith('$R')) {
        $record = Join-Path (Split-Path $entry.path) ('$I' + $leaf.Substring(2))
        if (Test-Path -LiteralPath $record) { Remove-Item -LiteralPath $record -Force }
      }
      $done += $entry.name
    } catch { $failed += $entry.name }
  }
} elseif ($action -eq 'restore') {
  foreach ($entry in $chosen.picked) {
    $target = Join-Path $entry.from $entry.name
    try {
      if (Test-Path -LiteralPath $target) { $failed += ($entry.name + ' (something with that name is already there)'); continue }
      $entry.item.InvokeVerb('undelete')
      for ($i = 0; $i -lt 20 -and -not (Test-Path -LiteralPath $target); $i++) { Start-Sleep -Milliseconds 100 }
      if (Test-Path -LiteralPath $target) { $done += $target } else { $failed += $entry.name }
    } catch { $failed += $entry.name }
  }
} else {
  @{ error = 'unknown action' } | ConvertTo-Json -Compress
  exit
}

@{ done = $done; failed = $failed; missing = $chosen.missing } | ConvertTo-Json -Compress
