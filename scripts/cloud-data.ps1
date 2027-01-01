param(
    [ValidateSet('Plan','Migrate','Backup','Verify','RestorePlan','Restore')]
    [string]$Mode = 'Plan',
    [string]$BackupId = '-',
    [string]$PlanId = '-'
)
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    if ($env:ANRVS_NEON_DIRECT -or $env:ANRVS_BACKUP_PHRASE) { throw 'Clear the temporary ANRVS credentials first.' }
    node .\scripts\setup-cloud.mjs --check-terminal
    if ($LASTEXITCODE -ne 0) { throw 'Terminal check failed.' }
    if (($Mode -in 'Verify','RestorePlan','Restore') -and $BackupId -cnotmatch '^[0-9]{14}-[0-9a-f]{12}$') { throw 'Use -BackupId from Backup.' }
    if (($Mode -in 'Migrate','Restore') -and $PlanId -cnotmatch '^[0-9a-f]{16}$') { throw 'Review the plan and supply -PlanId first.' }
    $phrase = $null
    $again = $null
    $inputGuard = $null
    try {
        if ($Mode -ne 'Plan') {
            $phrase = Read-Host 'Private backup passphrase (at least 16 characters)' -AsSecureString
            if ($phrase.Length -lt 16) { throw 'Passphrase too short.' }
            $env:ANRVS_BACKUP_PHRASE = [System.Net.NetworkCredential]::new('', $phrase).Password
            if ($Mode -in 'Backup','Migrate') {
                $again = Read-Host 'Repeat the passphrase and save it privately' -AsSecureString
                if ($env:ANRVS_BACKUP_PHRASE -cne [System.Net.NetworkCredential]::new('', $again).Password) { throw 'Passphrases differ.' }
            }
        }
        if ($Mode -ne 'Verify') {
            Write-Host 'Copy the DIRECT Neon URL with pooling OFF now. For Restore use a fresh initialized target.'
            $inputGuard = Read-Host 'Return here and press ENTER only. Do not paste' -AsSecureString
            if ($inputGuard -and $inputGuard.Length) { throw 'Press Enter without typing.' }
            $env:ANRVS_NEON_DIRECT = Get-Clipboard -Raw -ErrorAction Stop
            Set-Clipboard -Value ' '
        }
        node .\scripts\cloud-data.mjs $Mode $BackupId $PlanId
        if ($LASTEXITCODE -ne 0) { throw 'Cloud data operation stopped.' }
    } finally {
        Remove-Item Env:ANRVS_NEON_DIRECT,Env:ANRVS_BACKUP_PHRASE -ErrorAction SilentlyContinue
        foreach ($value in @($phrase,$again,$inputGuard)) { if ($value) { $value.Dispose() } }
    }
} finally { Pop-Location }
