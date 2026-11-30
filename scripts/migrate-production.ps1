# 운영 DB에 마이그레이션을 적용한다. 접속 정보는 .env.deploy 에서만 읽는다.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
if (-not (Test-Path '.env.deploy')) { Write-Host '.env.deploy 이 없습니다. docs/DEPLOY.md 를 확인하세요.'; exit 1 }
$line = Get-Content '.env.deploy' -Encoding UTF8 | Where-Object { $_ -match '^MIGRATE_DATABASE_URL=' } | Select-Object -First 1
if (-not $line) { Write-Host 'MIGRATE_DATABASE_URL 이 없습니다. docs/DEPLOY.md 를 확인하세요.'; exit 1 }
$url = ($line -replace '^MIGRATE_DATABASE_URL=', '').Trim().Trim('"')
$uri = [Uri]$url
if ($url -notmatch 'sslmode=require' -or $url -notmatch 'sslaccept=strict' -or $url -notmatch 'sslcert=') { Write-Host '주소에 sslmode=require, sslaccept=strict, sslcert=인증서 경로가 모두 필요합니다.'; exit 1 }
Write-Host "대상 DB: $($uri.Host)$($uri.AbsolutePath)"
if ((Read-Host '백업을 확인했습니까? 적용하려면 yes 입력') -ne 'yes') { Write-Host '취소했습니다.'; exit 1 }
$env:MIGRATE_DATABASE_URL = $url
npx prisma migrate deploy
exit $LASTEXITCODE
