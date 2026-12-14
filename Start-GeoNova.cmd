@echo off
setlocal
cd /d "%~dp0"
docker info >nul 2>&1
if errorlevel 1 (
 echo Please start Docker Desktop with Linux containers.
 goto fail
)
if not exist .env (
 py -3 setup.py || python setup.py || goto fail
)
docker compose config --quiet || goto fail
docker compose build api geo-worker || goto fail
docker compose up -d || goto fail
echo Waiting for GeoNova to start...
for /L %%i in (1,1,90) do (
 curl.exe -fsS http://localhost:3000/api/health >nul 2>&1 && goto ready
 timeout /t 3 /nobreak >nul
)
:fail
echo Startup incomplete. Check the messages above and docker compose logs.
pause
exit /b 1
:ready
echo Read SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD from your private .env file.
start "" http://localhost:3000
pause
