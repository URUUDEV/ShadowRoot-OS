# ASCII-only wrapper forwarding to the cross-platform TypeScript setup wizard
& npx.cmd tsx "$PSScriptRoot\setup-local-worker.ts" @args
exit $LASTEXITCODE
