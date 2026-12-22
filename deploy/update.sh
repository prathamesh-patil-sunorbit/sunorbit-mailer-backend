#!/usr/bin/env bash
# Run on the server after pulling new code: installs, builds and restarts both programs.
# Expects the two repos side by side: <folder>/backend and <folder>/frontend.
set -euo pipefail
cd "$(dirname "$0")/../.."

echo "Backend: installing"
(cd backend && npm ci --omit=dev)

echo "Frontend: installing and building"
(cd frontend && npm ci && npm run build)

echo "Restarting"
pm2 startOrReload backend/deploy/ecosystem.config.cjs --update-env
pm2 save
echo "Done. Check: curl -s http://127.0.0.1:4000/health"
