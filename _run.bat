@echo off
cd /d "D:\Claude Project\OnGoing TASK\AIGateway"

REM Clean temp scripts
del /f /q "_git-init.sh" 2>nul
del /f /q "_setup-git.sh" 2>nul
del /f /q "_run-tests.sh" 2>nul
del /f /q "_do-git.mjs" 2>nul
del /f /q "_cleanup.mjs" 2>nul
del /f /q "_setup.cmd" 2>nul
del /f /q "_run.ps1" 2>nul
del /f /q "_exec.mjs" 2>nul
del /f /q "_run.bat" 2>nul

REM Remove stale git
if exist ".git" rmdir /s /q ".git"

REM Init and commit
git init
git add .
git commit -m "feat: AIGateway v1.0 RC1"

echo.
echo === DONE ===
echo Git init and commit complete.
