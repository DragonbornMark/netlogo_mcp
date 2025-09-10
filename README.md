# NetLogo MCP Extension

[![Version](https://img.shields.io/badge/version-0.1.0-blue.svg)](https://github.com/DragonbornMark/netlogo_mcp)
[![License](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

A powerful VS Code and Cursor extension that integrates NetLogo with AI assistants through the Model Context Protocol (MCP). This extension enables seamless interaction between your NetLogo models and AI tools, providing intelligent code assistance, model analysis, and automated workflow support.

## ✨ Features

- **🚀 One-Click NetLogo Integration**: Automatically detects and configures NetLogo installations
- **🤖 AI-Powered Assistance**: Full MCP support for Cursor, Claude Desktop, and other AI tools
- **⚡ Fast Model Execution**: Run NetLogo commands and models directly from your editor
- **📊 Real-time Results**: View model outputs and data in integrated panels
- **🔧 Automatic Setup**: Handles all Python dependencies and environment configuration
- **🌐 Cross-Platform**: Works on Windows, macOS, and Linux
- **📈 Data Analysis**: Export and analyze model data with built-in tools

## 🎯 Requirements

- **NetLogo 6.2.2 or higher** installed on your machine
- **UV package manager** (automatically installed if needed)
- **VS Code 1.75.0+** or **Cursor IDE**

## 📦 Installation

> **Note:** Initial installation requires setting up dependencies which may take up to 2 minutes to complete. Please be patient during this one-time setup process. All subsequent runs will start instantly.

### VS Code Installation

#### Option 1: From .vsix file (Recommended)

**Yes, users can install the extension using ONLY the .vsix file!** No additional setup is required.

1. Download the extension package `netlogo-mcp-0.1.0.vsix` from the [releases page](https://github.com/DragonbornMark/netlogo_mcp/releases)
2. Install using one of these methods:

**Method A: Command Line**
```bash
code --install-extension path/to/netlogo-mcp-0.1.0.vsix
```

**Method B: VS Code GUI**
1. Open VS Code
2. Go to Extensions view (Ctrl+Shift+X)
3. Click on "..." menu in the top-right corner
4. Select "Install from VSIX..."
5. Navigate to and select the downloaded .vsix file
6. Click "Install"

The extension will automatically:
- Set up the Python virtual environment
- Install all required dependencies (fastapi, pynetlogo, etc.)
- Configure NetLogo integration
- No additional manual setup required!

### Cursor Installation

**Complete installation with just the .vsix file - no additional setup needed!**

1. Download the extension package `netlogo-mcp-0.1.0.vsix` from the [releases page](https://github.com/DragonbornMark/netlogo_mcp/releases)
2. Install using one of these methods:

**Method A: Command Line**
```bash
cursor --install-extension path/to/netlogo-mcp-0.1.0.vsix
```

**Method B: Cursor GUI**
1. Open Cursor
2. Go to Extensions view (Ctrl+Shift+X)
3. Click on the "..." menu in the top-right corner
4. Select "Install from VSIX"
5. Navigate to and select the downloaded .vsix file
6. Click "Install"

The extension handles everything automatically - Python environment, dependencies, and NetLogo configuration!

## ⚙️ Extension Settings

Customize the extension behavior through VS Code settings:

- `netlogo-mcp.netlogoHome`: Path to NetLogo installation directory
- `netlogo-mcp.mcpServerHost`: Host for MCP server (default: localhost)
- `netlogo-mcp.mcpServerPort`: Port for the MCP server (default: 4001)
- `netlogo-mcp.autoStartServer`: Automatically start MCP server when extension activates (default: true)
- `netlogo-mcp.debugMode`: Show detailed debug information in output panel (default: false)
- `netlogo-mcp.forcePort`: Force the MCP server to use the specified port even if it's already in use (default: false)
- `netlogo-mcp.jvmMemory`: JVM memory allocation for NetLogo (e.g., '1024m', '2g') (default: 1024m)
- `netlogo-mcp.defaultTimeout`: Default timeout in seconds for NetLogo operations (default: 300)
- `netlogo-mcp.alwaysShowStatusBar`: Always show the NetLogo status bar item (default: true)
- `netlogo-mcp.autoConfigureMcp`: Automatically configure Cursor MCP integration (default: true)

## 🚀 Usage

### Basic Operations

1. **Open a NetLogo Model**
   - Open any `.nlogo` file in VS Code/Cursor
   - The extension will automatically activate

2. **Run Commands**
   - **Run Selection**: Select NetLogo code and press `Ctrl+Shift+Enter` (or `Cmd+Shift+Enter` on Mac)
   - **Run Model**: Press `Ctrl+Shift+R` (or `Cmd+Shift+R` on Mac) to run the model for specified steps
   - **Load Model**: Use the command palette to load a different model
   - **Setup Model**: Initialize the model with the setup procedure

3. **View Results**
   - Check the NetLogo output panel for command results
   - Monitor model status in the status bar

### Available Commands

- `NetLogo: Run Command` - Execute selected NetLogo code
- `NetLogo: Run Model` - Run the model for a specified number of steps
- `NetLogo: Load Model` - Load a NetLogo model file
- `NetLogo: Setup Model` - Run the setup procedure
- `NetLogo: Show Output` - Display the output panel
- `NetLogo: Test MCP Server Connection` - Verify server connectivity

## 🤖 AI Integration

### Cursor MCP Configuration

The extension automatically configures Cursor MCP integration. To verify it's working:

1. Open Cursor
2. Press `Ctrl+Shift+P` (or `Cmd+Shift+P` on Mac) to open the Command Palette
3. Type "NetLogo: Test MCP Server Connection" and press Enter
4. You should see a success message if the server is properly connected

### Manual Cursor Configuration

If you need to manually configure Cursor MCP:

1. Create or edit the MCP configuration file:
   - **macOS/Linux**: `~/.cursor/mcp.json`
   - **Windows**: `%USERPROFILE%\.cursor\mcp.json`

2. Add the NetLogo MCP server configuration:
```json
{
  "mcpServers": {
    "netlogo-mcp": {
      "url": "http://localhost:4001/mcp",
      "transport": "sse"
    }
  }
}
```

3. Save the file and restart Cursor

### Claude Desktop Integration

You can use this extension with Claude Desktop through mcp-proxy:

1. Make sure the NetLogo MCP extension is running
2. Install mcp-proxy: `pip install mcp-proxy`
3. Configure Claude Desktop by editing the MCP config file:

**Windows** (`%APPDATA%\Claude Desktop\claude_desktop_config.json`):
```json
{
  "mcpServers": {
    "netlogo-mcp": {
      "command": "mcp-proxy",
      "args": ["http://127.0.0.1:4001/mcp"]
    }
  }
}
```

**macOS** (`~/Library/Application Support/Claude Desktop/claude_desktop_config.json`):
```json
{
  "mcpServers": {
    "netlogo-mcp": {
      "command": "/path/to/mcp-proxy",
      "args": ["http://127.0.0.1:4001/mcp"]
    }
  }
}
```

## 🔧 How It Works

The extension creates a local MCP server that connects your editor to NetLogo, enabling:

- **Command Execution**: Run NetLogo commands and see results instantly
- **Model Management**: Load, setup, and run NetLogo models
- **Context Awareness**: AI assistants understand your NetLogo models and data
- **Enhanced Productivity**: Get intelligent code suggestions and model analysis

## 🛠️ Python Environment Management

This extension uses [uv](https://github.com/astral-sh/uv), a fast Python package installer built in Rust, to manage Python dependencies. Key features:

- Automatic Python setup and dependency management
- Creates isolated environments that won't conflict with your system
- Works across Windows, macOS, and Linux
- 10-100x faster than traditional pip installations

**If you encounter any UV-related errors during installation:**
1. Install UV manually:
   ```bash
   # Windows (PowerShell as Administrator)
   powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
   
   # macOS/Linux
   curl -LsSf https://astral.sh/uv/install.sh | sh
   ```
2. Follow the [Troubleshooting](#troubleshooting) steps to reinstall the extension

## 🐛 Troubleshooting

### Common Installation Issues

If you encounter issues with the extension, follow these steps to perform a clean reinstallation:

#### Windows
1. Close all VS Code/Cursor windows
2. Open Task Manager (Ctrl+Shift+Esc) and end any Python or uvicorn processes
3. Remove the extension folder:
   - Press Win+R, type `%USERPROFILE%\.vscode\extensions` and press Enter
   - Delete the folder `netlogomcp.netlogo-mcp-0.1.0`
   - For Cursor: The path is `%USERPROFILE%\.cursor\extensions`
4. Install UV manually if needed:
   ```powershell
   powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
   ```
5. Restart your computer (recommended)
6. Install the latest version of the extension

#### macOS/Linux
1. Close all VS Code/Cursor windows
2. Kill any running Python processes: `ps aux | grep python` then `kill -9 <PID>`
3. Remove the extension folder:
   ```bash
   # For VS Code:
   rm -rf ~/.vscode/extensions/netlogomcp.netlogo-mcp-0.1.0
   # For Cursor:
   rm -rf ~/.cursor/extensions/netlogomcp.netlogo-mcp-0.1.0
   ```
4. Install UV manually if needed:
   ```bash
   curl -LsSf https://astral.sh/uv/install.sh | sh
   ```
5. Restart your terminal or computer (recommended)
6. Install the latest version of the extension

### Additional Troubleshooting Tips

- **NetLogo not found**: Make sure NetLogo 6.2.2+ is installed and the path is correctly configured
- **Python errors**: Ensure Python 3.8+ is installed and accessible
- **Port conflicts**: Try changing the `netlogo-mcp.mcpServerPort` setting
- **Permission errors**: Run VS Code/Cursor as Administrator (Windows) or check folder permissions (macOS/Linux)

When opening an issue, please provide:
- Complete error message from the Output panel (View → Output → NetLogo)
- Your operating system and version
- VS Code/Cursor version
- Python version (`python --version`)
- NetLogo version and installation path
- Steps to reproduce the issue

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 🤝 Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## 📞 Support

- [GitHub Issues](https://github.com/DragonbornMark/netlogo_mcp/issues)
- [Documentation](https://github.com/DragonbornMark/netlogo_mcp/wiki)

---

**Happy Modeling with NetLogo and AI! 🚀**