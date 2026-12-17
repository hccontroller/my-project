# Rebind the WorkBuddy app card's localDir to the folder containing this script.
# Windows PowerShell. Kept ASCII-only to avoid encoding issues on PS 5.1.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$card = Join-Path $root '.wbapp_6iQi8S1HYxXp5kGIfJhL6A.genie'
if (-not (Test-Path -LiteralPath $card)) {
  Write-Host "App card not found: $card"
  exit 1
}
$enc = New-Object System.Text.UTF8Encoding($false)
$text = [System.IO.File]::ReadAllText($card, $enc)
$lines = $text -split "`r?`n"
$win = $root -replace '/', '\'
$found = $false
for ($i = 0; $i -lt $lines.Length; $i++) {
  if ($lines[$i] -match '^\s*localDir\s*:') {
    $lines[$i] = 'localDir: ' + $win
    $found = $true
  }
}
if (-not $found) { $lines = $lines + @('localDir: ' + $win) }
[System.IO.File]::WriteAllText($card, (($lines -join "`n") + "`n"), $enc)
Write-Host "Rebound localDir to: $win"
Write-Host "Done. Open the .genie app card in WorkBuddy to continue."
