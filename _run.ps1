Set-Location "D:\Claude Project\OnGoing TASK\AIGateway"

# Remove temp scripts
Remove-Item -LiteralPath "_git-init.sh","_setup-git.sh","_run-tests.sh","_do-git.mjs","_cleanup.mjs","_setup.cmd","_run.ps1" -ErrorAction SilentlyContinue

# Remove old .git if exists
if (Test-Path ".git") { Remove-Item -LiteralPath ".git" -Recurse -Force }

# Init and commit
git init
git add .
git commit -m "feat: AIGateway v1.0 RC1"

Write-Host "=== Git commit complete ==="
