#!/bin/bash

echo "Building NetLogo MCP Extension..."

# Clean previous builds
rm -f *.vsix

# Install dependencies (if needed)
if [ ! -d "node_modules" ]; then
    echo "Installing npm dependencies..."
    npm install
fi

# Create VSIX package
echo "Creating VSIX package..."
vsce package --allow-star-activation

# Check if package was created
if [ -f "netlogo-mcp-0.1.0.vsix" ]; then
    echo ""
    echo "========================================"
    echo "SUCCESS: NetLogo MCP Extension packaged!"
    echo "========================================"
    echo ""
    echo "Package: netlogo-mcp-0.1.0.vsix"
    echo "Size: $(ls -lh netlogo-mcp-0.1.0.vsix | awk '{print $5}')"
    echo ""
    echo "To install in Cursor:"
    echo "  cursor --install-extension netlogo-mcp-0.1.0.vsix"
    echo ""
else
    echo ""
    echo "ERROR: Failed to create VSIX package"
    echo "Check the output above for errors"
    echo ""
    exit 1
fi



