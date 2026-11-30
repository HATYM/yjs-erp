# 로컬 개발·테스트·E2E DB와 계정을 만들고 .env 를 생성한다.
# postgres 비밀번호는 psql 이 직접 묻는다. 이 스크립트는 그 값을 읽거나 저장하지 않는다.
param([int]$Port = 5432)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root '.env'
if (Test-Path $envFile) { Write-Host '.env 파일이 이미 있습니다. 다시 만들려면 .env 를 옮긴 뒤 실행하세요.'; exit 1 }

$psql = 'C:\Program Files\PostgreSQL\17\bin\psql.exe'
if (-not (Test-Path $psql)) {
  $cmd = Get-Command psql -ErrorAction SilentlyContinue
  if (-not $cmd) { Write-Host 'psql 을 찾지 못했습니다. PostgreSQL 17 설치를 먼저 마치세요.'; exit 1 }
  $psql = $cmd.Source
}

function New-Secret {
  $bytes = New-Object byte[] 24
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($bytes); $rng.Dispose()
  return (($bytes | ForEach-Object { $_.ToString('x2') }) -join '')
}
$owner = New-Secret
$app = New-Secret

$sql = @"
\set ON_ERROR_STOP on
SET log_statement = 'none';
SET log_min_error_statement = 'panic';
SELECT 'CREATE ROLE yjs_owner LOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'yjs_owner') \gexec
SELECT 'CREATE ROLE yjs_app LOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'yjs_app') \gexec
ALTER ROLE yjs_owner NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '$owner';
ALTER ROLE yjs_app NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '$app';
"@
foreach ($db in 'yjs_erp_dev', 'yjs_erp_test', 'yjs_erp_e2e') {
  $sql += "`nSELECT 'CREATE DATABASE $db OWNER yjs_owner TEMPLATE template0 ENCODING ''UTF8'' LOCALE ''C''' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = '$db') \gexec"
}
$sql += "`n"

$tmp = [IO.Path]::GetTempFileName()
try {
  [IO.File]::WriteAllText($tmp, $sql, (New-Object Text.UTF8Encoding($false)))
  Write-Host '설치할 때 정한 postgres 비밀번호를 입력하세요 (입력해도 화면에 보이지 않습니다).'
  & $psql -X -h localhost -p $Port -U postgres -d postgres -W -f $tmp
  if ($LASTEXITCODE -ne 0) { Write-Host 'DB를 만들지 못했습니다. 위 오류와 비밀번호를 확인한 뒤 다시 실행하세요.'; exit 1 }
} finally { Remove-Item $tmp -Force }

$lines = @()
foreach ($p in @(@('', 'dev'), @('TEST_', 'test'), @('E2E_', 'e2e'))) {
  $lines += "$($p[0])DATABASE_URL=`"postgresql://yjs_app:$app@localhost:$Port/yjs_erp_$($p[1])`""
  $lines += "$($p[0])MIGRATE_DATABASE_URL=`"postgresql://yjs_owner:$owner@localhost:$Port/yjs_erp_$($p[1])`""
}
[IO.File]::WriteAllLines($envFile, [string[]]$lines, (New-Object Text.UTF8Encoding($false)))
Write-Host '완료: DB 3개, 계정 2개(yjs_owner, yjs_app), .env 를 만들었습니다.'
