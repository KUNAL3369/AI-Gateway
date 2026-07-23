#!/bin/bash
cd "/d/Claude Project/OnGoing TASK/AIGateway"
rm -rf .git
git init
git add .
git commit -m "feat: AIGateway v1.0 RC1"
echo "=== Git commit complete ==="
