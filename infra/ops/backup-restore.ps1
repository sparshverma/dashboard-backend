param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("backup", "restore")]
  [string]$Mode,

  [Parameter(Mandatory = $true)]
  [string]$DatabaseUrl,

  [Parameter(Mandatory = $false)]
  [string]$BackupFile = ".\\backup.dump"
)

$ErrorActionPreference = "Stop"

if ($Mode -eq "backup") {
  Write-Host "Running backup to $BackupFile..."
  pg_dump --format=custom --no-owner --no-privileges --file="$BackupFile" "$DatabaseUrl"
  Write-Host "Backup complete."
  exit 0
}

if ($Mode -eq "restore") {
  if (-not (Test-Path $BackupFile)) {
    throw "Backup file not found: $BackupFile"
  }
  Write-Host "Running restore from $BackupFile..."
  pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$DatabaseUrl" "$BackupFile"
  Write-Host "Restore complete."
  exit 0
}
