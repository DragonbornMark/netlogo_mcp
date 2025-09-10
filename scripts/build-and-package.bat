@echo off
echo Building NetLogo MCP Extension...

REM Clean previous builds
if exist "*.vsix" del "*.vsix"

REM Install dependencies (if needed)
if not exist "node_modules" (
    echo Installing npm dependencies...
    call npm install
)

REM Create VSIX package
echo Creating VSIX package...
call vsce package --allow-star-activation

REM Check if package was created
if exist "netlogo-mcp-0.1.0.vsix" (
    echo.
    echo ========================================
    echo SUCCESS: NetLogo MCP Extension packaged!
    echo ========================================
    echo.
    echo Package: netlogo-mcp-0.1.0.vsix
    echo Size: 
    dir "netlogo-mcp-0.1.0.vsix" | findstr "netlogo-mcp"
    echo.
    echo To install in Cursor:
    echo   cursor --install-extension netlogo-mcp-0.1.0.vsix
    echo.
) else (
    echo.
    echo ERROR: Failed to create VSIX package
    echo Check the output above for errors
    echo.
    pause
    exit /b 1
)

pause



