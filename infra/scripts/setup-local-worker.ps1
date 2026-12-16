$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
Set-Location $RepoRoot

Write-Host ""
Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host " SHADOWROOT OS — Option A Local / Docker Worker Setup" -ForegroundColor Cyan
Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host ""

# 1. Ensure Docker Desktop CLI directory is on PATH for this session
$DockerCandidateDirs = @(
  (Join-Path $env:LOCALAPPDATA "Programs\DockerDesktop\resources\bin"),
  "C:\Program Files\Docker\Docker\resources\bin"
)
$DockerExe = $null
foreach ($dir in $DockerCandidateDirs) {
  $candidate = Join-Path $dir "docker.exe"
  if (Test-Path $candidate) {
    $DockerExe = $candidate
    if ($env:PATH -notlike "*$dir*") {
      $env:PATH = "$dir;$env:PATH"
    }
    break
  }
}

# 2. Configure .env.worker.local safely (hidden password entry, zero leaks)
$WorkerEnvFile = Join-Path $RepoRoot ".env.worker.local"
$NeedsPassword = $true
if (Test-Path $WorkerEnvFile) {
  if (Select-String -Quiet -Pattern '^WORKER_DATABASE_URL=' -Path $WorkerEnvFile) {
    $NeedsPassword = $false
    Write-Host "[1/4] Found existing .env.worker.local (WORKER_DATABASE_URL present)." -ForegroundColor Green
  }
}

if ($NeedsPassword) {
  Write-Host "[1/4] Configure dedicated shadowroot_worker database credential" -ForegroundColor Yellow
  Write-Host "      First, run this in Supabase SQL Editor (https://supabase.com/dashboard/project/cduawuibsrcngllaavop/sql/new):" -ForegroundColor Gray
  Write-Host "      ALTER ROLE shadowroot_worker WITH PASSWORD '<your-strong-unique-password>';" -ForegroundColor White
  Write-Host ""
  $SecurePw = Read-Host "      Enter that shadowroot_worker password now (typing is hidden)" -AsSecureString
  $PlainPw = [Net.NetworkCredential]::new('', $SecurePw).Password
  if ([string]::IsNullOrWhiteSpace($PlainPw)) {
    Remove-Variable SecurePw, PlainPw -ErrorAction SilentlyContinue
    throw "Password cannot be empty. Re-run 'npm run worker:setup' after setting the role password."
  }
  $EncodedPw = [Uri]::EscapeDataString($PlainPw)
  $Nl = [Environment]::NewLine
  $EnvContent = "WORKER_DATABASE_URL=postgresql://shadowroot_worker.cduawuibsrcngllaavop:${EncodedPw}@aws-1-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require${Nl}AI_GATEWAY_MODE=mock${Nl}AI_ALLOW_EXTERNAL_SECURITY_DATA=false${Nl}WORKER_CONCURRENCY=4${Nl}WORKER_HEALTH_HOST=127.0.0.1${Nl}WORKER_HEALTH_PORT=8081${Nl}"
  [IO.File]::WriteAllText($WorkerEnvFile, $EnvContent)
  Remove-Variable SecurePw, PlainPw, EncodedPw, EnvContent -ErrorAction SilentlyContinue
  Write-Host "      Saved .env.worker.local (gitignored)." -ForegroundColor Green
}

# 3. Run live Redis Cloud + Supabase shadowroot_worker verification
Write-Host ""
Write-Host "[2/4] Verifying live Redis Cloud BullMQ & Supabase shadowroot_worker role..." -ForegroundColor Cyan
& npm.cmd run worker:verify
if ($LASTEXITCODE -ne 0) {
  throw "Live worker verification failed. Check your shadowroot_worker password in Supabase SQL Editor and re-run."
}

# 4. Ensure Docker Desktop engine is running in interactive user session
if (-not $DockerExe) {
  Write-Host ""
  Write-Host "[3/4] Docker CLI not found; falling back to direct Node.js worker ('npm run worker:start')." -ForegroundColor Yellow
  & npm.cmd run worker:start
  exit $LASTEXITCODE
}

Write-Host ""
Write-Host "[3/4] Checking Docker Desktop Linux engine..." -ForegroundColor Cyan
& $DockerExe info *> $null
if ($LASTEXITCODE -ne 0) {
  $DesktopGui = Join-Path $env:LOCALAPPDATA "Programs\DockerDesktop\Docker Desktop.exe"
  if (-not (Test-Path $DesktopGui)) {
    $DesktopGui = "C:\Program Files\Docker\Docker\Docker Desktop.exe"
  }
  if (Test-Path $DesktopGui) {
    Write-Host "      Starting Docker Desktop..." -ForegroundColor Yellow
    Start-Process $DesktopGui
  }
  $MaxAttempts = 36
  for ($i = 1; $i -le $MaxAttempts; $i++) {
    Start-Sleep -Seconds 5
    & $DockerExe info *> $null
    if ($LASTEXITCODE -eq 0) {
      break
    }
    Write-Host "      Waiting for Docker Engine ($($i * 5)s)..." -ForegroundColor Gray
  }
  & $DockerExe info *> $null
  if ($LASTEXITCODE -ne 0) {
    throw "Docker Desktop engine did not become ready in time. Open Docker Desktop manually, wait until Engine is running, then re-run 'npm run worker:setup'."
  }
}
Write-Host "      Docker Engine is active." -ForegroundColor Green

# 5. Build and launch hardened non-root worker container
Write-Host ""
Write-Host "[4/4] Building & starting hardened shadowroot-selfhosted-worker container..." -ForegroundColor Cyan
& $DockerExe compose -f "infra/docker/docker-compose.worker.yml" up -d --build
if ($LASTEXITCODE -ne 0) {
  Write-Host ""
  Write-Host "NOTE: If Docker Hub image pull failed with 'x509: certificate signed by unknown authority':" -ForegroundColor Yellow
  Write-Host "  1. Open Docker Desktop -> Settings -> General (or Resources -> Proxies)" -ForegroundColor Yellow
  Write-Host "  2. Enable 'Use system certificates' -> Apply & Restart" -ForegroundColor Yellow
  Write-Host "  3. Or run the worker directly without Docker right now via: npm run worker:start" -ForegroundColor Cyan
  exit 1
}

Write-Host ""
Write-Host "Shadowroot OS Option A Docker Worker is LIVE!" -ForegroundColor Green
Write-Host "  Container status : npm run worker:docker:ps" -ForegroundColor Gray
Write-Host "  Follow live logs : npm run worker:docker:logs" -ForegroundColor Gray
Write-Host "  Health endpoint  : http://127.0.0.1:8081/healthz" -ForegroundColor Gray
