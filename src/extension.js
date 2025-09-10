const vscode = require('vscode');
const { exec, spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const axios = require('axios');
const net = require('net');
const childProcess = require('child_process');

// Global variables
let netlogoOutputChannel;
let statusBarItem;
let mcpServerProcess;
let mcpServerRunning = false;
let globalContext;
let detectedNetLogoHome = null;
let debugMode = false;

// Configuration cache
let configCache = null;
let configCacheTime = 0;
const CONFIG_CACHE_TTL = 5000; // 5 seconds

// Platform detection (cache once)
const IS_WINDOWS = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';
const IS_LINUX = !IS_WINDOWS && !IS_MAC;

// File path constants
const FILE_PATHS = {
    PYTHON_PATH: '.python-path',
    PYTHON_PATH_BACKUP: '.python-path.backup',
    SETUP_IN_PROGRESS: '.setup-in-progress',
    SETUP_ERROR: '.setup-error',
    SETUP_COMPLETE: '.setup-complete',
    UV_PATH: '.uv-path',
    LOG_FILE: 'netlogo_mcp_server.log'
};

// Configuration getter with caching
function getConfig() {
    const now = Date.now();
    if (!configCache || (now - configCacheTime) > CONFIG_CACHE_TTL) {
        configCache = vscode.workspace.getConfiguration('netlogo-mcp');
        configCacheTime = now;
    }
    return configCache;
}

// Centralized logging utilities
const Logger = {
    info: (message) => {
        netlogoOutputChannel.appendLine(message);
        if (debugMode) console.log(`[DEBUG] ${message}`);
    },
    error: (message) => {
        netlogoOutputChannel.appendLine(message);
        console.error(`[ERROR] ${message}`);
    },
    debug: (message) => {
        if (debugMode) {
            netlogoOutputChannel.appendLine(`[DEBUG] ${message}`);
            console.log(`[DEBUG] ${message}`);
        }
    },
    mcpServer: (message) => {
        const output = message.toString().trim();
        netlogoOutputChannel.appendLine(`[MCP Server] ${output}`);
        console.log(`[MCP Server] ${output}`);
    },
    mcpServerError: (message) => {
        const output = message.toString().trim();
        netlogoOutputChannel.appendLine(`[MCP Server Error] ${output}`);
        console.error(`[MCP Server Error] ${output}`);
    }
};

// File path utilities
const FileUtils = {
    getExtensionFilePath: (filename) => {
        const extensionPath = globalContext.extensionPath || __dirname;
        return path.join(extensionPath, filename);
    },
    
    checkFileExists: (filePath) => {
        try {
            return fs.existsSync(filePath);
        } catch (error) {
            Logger.error(`Error checking file ${filePath}: ${error.message}`);
            return false;
        }
    },
    
    readFileContent: (filePath) => {
        try {
            return fs.readFileSync(filePath, 'utf8').trim();
        } catch (error) {
            Logger.error(`Error reading file ${filePath}: ${error.message}`);
            return null;
        }
    },
    
    writeFileContent: (filePath, content) => {
        try {
            fs.writeFileSync(filePath, content);
            return true;
        } catch (error) {
            Logger.error(`Error writing file ${filePath}: ${error.message}`);
            return false;
        }
    }
};

// Error handling utilities
const ErrorHandler = {
    pythonNotFound: () => {
        const pyMsg = IS_WINDOWS 
            ? "Python not found. Please install Python 3.8+ from python.org and add it to your PATH."
            : "Python not found. Please install Python 3.8+.";
        Logger.error(pyMsg);
        vscode.window.showErrorMessage(pyMsg);
    },
    
    serverStartFailed: (error) => {
        Logger.error(`Failed to start MCP server: ${error.message}`);
        if (error.code === 'ENOENT') {
            ErrorHandler.pythonNotFound();
        } else {
            vscode.window.showErrorMessage(`Failed to start MCP server: ${error.message}`);
        }
    },
    
    serverExited: (code, signal) => {
        Logger.info(`MCP server process exited with code ${code} and signal ${signal}`);
        if (code !== 0 && code !== null) {
            vscode.window.showErrorMessage(`MCP server exited with code ${code}`);
        }
        mcpServerRunning = false;
        updateStatusBar();
    }
};

// Python environment utilities
const PythonUtils = {
    getSystemPythonCommand: () => IS_WINDOWS ? 'py' : 'python3',
    
    getVenvPythonPath: () => {
        const extensionPath = globalContext.extensionPath || __dirname;
        return IS_WINDOWS 
            ? path.join(extensionPath, '.venv', 'Scripts', 'python.exe')
            : path.join(extensionPath, '.venv', 'bin', 'python');
    },
    
    getPythonCommand: () => {
        const pythonPathFile = FileUtils.getExtensionFilePath(FILE_PATHS.PYTHON_PATH);
        const backupPythonPathFile = FileUtils.getExtensionFilePath(FILE_PATHS.PYTHON_PATH_BACKUP);
        
        // Check primary Python path file
        if (FileUtils.checkFileExists(pythonPathFile)) {
            const pythonCommand = FileUtils.readFileContent(pythonPathFile);
            if (pythonCommand && FileUtils.checkFileExists(pythonCommand)) {
                Logger.debug(`Using virtual environment Python: ${pythonCommand}`);
                return pythonCommand;
            }
            Logger.debug(`Python path ${pythonCommand} does not exist`);
            
            // Try backup path
            if (FileUtils.checkFileExists(backupPythonPathFile)) {
                const backupCommand = FileUtils.readFileContent(backupPythonPathFile);
                if (backupCommand && FileUtils.checkFileExists(backupCommand)) {
                    Logger.debug(`Using backup Python path: ${backupCommand}`);
                    return backupCommand;
                }
            }
        }
        
        // Fall back to system Python
        return PythonUtils.getSystemPythonCommand();
    }
};

// Server utilities
const ServerUtils = {
    async isPortInUse(port) {
        return new Promise((resolve) => {
            const server = net.createServer();
            server.listen(port, () => {
                server.once('close', () => resolve(false));
                server.close();
            });
            server.on('error', () => resolve(true));
        });
    },
    
    async killProcessOnPort(port) {
        try {
            if (IS_WINDOWS) {
                try {
                    await exec(`FOR /F "tokens=5" %P IN ('netstat -ano ^| findstr :${port} ^| findstr LISTENING') DO taskkill /F /PID %P`);
                    Logger.info(`Killed existing server process. Waiting for port to be released...`);
                } catch (error) {
                    if (error.code === 1 && error.cmd && error.cmd.includes('findstr')) {
                        Logger.info(`No existing process found on port ${port}`);
                    } else {
                        Logger.error(`Error killing existing server: ${error.message}`);
                    }
                }
            } else {
                try {
                    await exec(`lsof -t -i:${port} | xargs -r kill -9`);
                    Logger.info(`Killed existing server process. Waiting for port to be released...`);
                } catch (error) {
                    Logger.info(`No existing process found on port ${port}`);
                }
            }
            // Wait for port to be released
            await new Promise(resolve => setTimeout(resolve, 5000));
        } catch (error) {
            Logger.error(`Error in port cleanup: ${error.message}`);
        }
    }
};

/**
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
    console.log('NetLogo MCP extension activated');
    globalContext = context;
    
    // Get debug mode from settings
    const config = getConfig();
    debugMode = config.get('debugMode') || false;

    // Create output channels
    netlogoOutputChannel = vscode.window.createOutputChannel('NetLogo');
    netlogoOutputChannel.show(true);
    Logger.info('NetLogo MCP extension activated.');
    
    // Create status bar item
    statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    statusBarItem.text = "$(symbol-class) NetLogo";
    statusBarItem.tooltip = "NetLogo MCP Integration";
    statusBarItem.command = 'netlogo-mcp.showOutput';
    statusBarItem.show();
    context.subscriptions.push(statusBarItem);

    Logger.info(`Extension path: ${context.extensionPath || __dirname}`);

    // Register commands
    context.subscriptions.push(
        vscode.commands.registerCommand('netlogo-mcp.runCommand', runCommand),
        vscode.commands.registerCommand('netlogo-mcp.runModel', runModel),
        vscode.commands.registerCommand('netlogo-mcp.loadModel', loadModel),
        vscode.commands.registerCommand('netlogo-mcp.setupModel', setupModel),
        vscode.commands.registerCommand('netlogo-mcp.showOutput', showOutput),
        vscode.commands.registerCommand('netlogo-mcp.testMcpServer', testMcpServer),
        vscode.commands.registerCommand('netlogo-mcp.detectNetLogoHome', detectAndUpdateNetLogoHome)
    );

    // Auto-detect NetLogo home
    detectNetLogoHome().then(netlogoHome => {
        if (netlogoHome) {
            const userHome = config.get('netlogoHome');
            if (!userHome) {
                config.update('netlogoHome', netlogoHome, vscode.ConfigurationTarget.Global)
                    .then(() => {
                        Logger.debug(`Automatically set NetLogo home to: ${netlogoHome}`);
                        Logger.info(`Detected NetLogo installation: ${netlogoHome}`);
                    });
            }
        }
    });

    // Register event handlers
    context.subscriptions.push(
        vscode.workspace.onDidChangeConfiguration(handleConfigurationChange),
        vscode.window.onDidChangeActiveTextEditor(checkActiveEditorIsNetLogo)
    );

    checkActiveEditorIsNetLogo(vscode.window.activeTextEditor);
    
    // Check Python dependencies
    const pythonPathFile = FileUtils.getExtensionFilePath(FILE_PATHS.PYTHON_PATH);
    if (!FileUtils.checkFileExists(pythonPathFile)) {
        Logger.info('Setting up Python dependencies during extension activation...');
        installDependencies();
    } else {
        startMcpServer();
    }
}

function deactivate() {
    if (mcpServerProcess) {
        mcpServerProcess.kill();
        mcpServerRunning = false;
    }
}

// Clear configuration cache when settings change
function handleConfigurationChange(event) {
    if (event.affectsConfiguration('netlogo-mcp')) {
        configCache = null; // Clear cache
        
        // Update debug mode setting
        const config = getConfig();
        const newDebugMode = config.get('debugMode') || false;
        const debugModeChanged = newDebugMode !== debugMode;
        debugMode = newDebugMode;
        
        if (debugModeChanged) {
            Logger.info(`Debug mode ${debugMode ? 'enabled' : 'disabled'}`);
        }
        
        if (event.affectsConfiguration('netlogo-mcp.mcpServerPort') ||
            event.affectsConfiguration('netlogo-mcp.mcpServerHost') ||
            event.affectsConfiguration('netlogo-mcp.netlogoHome') ||
            event.affectsConfiguration('netlogo-mcp.debugMode')) {
            
            if (mcpServerRunning && mcpServerProcess) {
                mcpServerProcess.kill();
                mcpServerRunning = false;
                updateStatusBar();
                startMcpServer();
            }
        }
    }
}

// Update status bar
function updateStatusBar() {
    if (mcpServerRunning) {
        statusBarItem.text = "$(symbol-class) NetLogo: Connected";
        statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
    } else {
        statusBarItem.text = "$(symbol-class) NetLogo: Disconnected";
        statusBarItem.backgroundColor = undefined;
    }
}

// Check if active editor is a NetLogo file
function checkActiveEditorIsNetLogo(editor) {
    if (!editor) return;
    
    const doc = editor.document;
    const isNetLogoFile = doc.fileName.toLowerCase().endsWith('.nlogo') || 
                         doc.fileName.toLowerCase().endsWith('.nls') || 
                         doc.languageId === 'netlogo';
    
    if (isNetLogoFile) {
        statusBarItem.show();
    } else {
        const config = getConfig();
        const alwaysShowStatusBar = config.get('alwaysShowStatusBar');
        if (!alwaysShowStatusBar) {
            statusBarItem.hide();
        }
    }
}

// Complete environment initialization
async function initializeCompleteEnvironment() {
    try {
        Logger.info('=== NetLogo MCP Complete Initialization Started ===');
        
        // Step 1: Check Python dependencies
        const pythonPathFile = FileUtils.getExtensionFilePath(FILE_PATHS.PYTHON_PATH);
        const setupCompleteFile = FileUtils.getExtensionFilePath(FILE_PATHS.SETUP_COMPLETE);
        
        let needsPythonSetup = !FileUtils.checkFileExists(pythonPathFile) || 
                              !FileUtils.checkFileExists(setupCompleteFile);
        
        if (needsPythonSetup) {
            Logger.info('Python environment not ready, starting setup...');
            vscode.window.showInformationMessage(
                'NetLogo MCP: Setting up Python environment for the first time. This may take 2-3 minutes.',
                'Show Progress'
            ).then(selection => {
                if (selection === 'Show Progress') {
                    netlogoOutputChannel.show(true);
                }
            });
            
            await installDependenciesAsync();
        } else {
            Logger.info('Python environment already configured');
        }
        
        // Step 2: Auto-detect NetLogo
        const config = getConfig();
        let netlogoHome = config.get('netlogoHome');
        
        if (!netlogoHome) {
            Logger.info('Auto-detecting NetLogo installation...');
            netlogoHome = await detectNetLogoHome();
            if (netlogoHome) {
                await config.update('netlogoHome', netlogoHome, vscode.ConfigurationTarget.Global);
                Logger.info(`NetLogo detected and configured: ${netlogoHome}`);
            } else {
                Logger.error('NetLogo not found. Please install NetLogo 6.2.2+ before using this extension.');
                vscode.window.showErrorMessage(
                    'NetLogo not found. Please install NetLogo 6.2.2+ and restart Cursor.',
                    'Download NetLogo'
                ).then(selection => {
                    if (selection === 'Download NetLogo') {
                        vscode.env.openExternal(vscode.Uri.parse('https://ccl.northwestern.edu/netlogo/download.shtml'));
                    }
                });
                return;
            }
        }
        
        // Step 3: Start MCP Server
        Logger.info('Starting NetLogo MCP Server...');
        await startMcpServer();
        
        // Step 4: Wait for server to be ready and test connection
        await waitForServerAndTest();
        
        // Step 5: Show success message
        Logger.info('=== NetLogo MCP Initialization Complete ===');
        vscode.window.showInformationMessage(
            '🎉 NetLogo MCP is ready! You can now use Cursor Agent with NetLogo.',
            'Test Connection'
        ).then(selection => {
            if (selection === 'Test Connection') {
                testMcpServer();
            }
        });
        
    } catch (error) {
        Logger.error(`Complete initialization failed: ${error.message}`);
        vscode.window.showErrorMessage(
            `NetLogo MCP initialization failed: ${error.message}. Please check the output panel for details.`,
            'Show Output'
        ).then(selection => {
            if (selection === 'Show Output') {
                netlogoOutputChannel.show(true);
            }
        });
    }
}

// Wait for server to be ready and test connection
async function waitForServerAndTest() {
    const config = getConfig();
    const host = config.get('mcpServerHost') || 'localhost';
    const port = config.get('mcpServerPort') || 4001;
    
    Logger.info('Waiting for MCP server to be ready...');
    
    // Wait up to 30 seconds for server to be ready
    for (let i = 0; i < 60; i++) {
        try {
            const response = await axios.get(`http://${host}:${port}/health`, { timeout: 1000 });
            if (response.status === 200 && response.data.netlogo_available) {
                Logger.info('MCP server is ready and NetLogo is available!');
                return true;
            }
        } catch (error) {
            // Server not ready yet, continue waiting
        }
        
        await new Promise(resolve => setTimeout(resolve, 500));
    }
    
    throw new Error('MCP server failed to start within 30 seconds');
}

// Async version of dependency installation
function installDependenciesAsync() {
    return new Promise((resolve, reject) => {
        const checkPythonScriptPath = FileUtils.getExtensionFilePath('src/check-python.js');
        Logger.info('Setting up Python environment...');
        
        try {
            const installProcess = childProcess.fork(checkPythonScriptPath, [], {
                stdio: 'pipe',
                shell: true
            });
            
            installProcess.stdout?.on('data', (data) => {
                Logger.info(`[Python Setup] ${data.toString().trim()}`);
            });
            
            installProcess.stderr?.on('data', (data) => {
                Logger.error(`[Python Setup Error] ${data.toString().trim()}`);
            });
            
            installProcess.on('exit', (code) => {
                if (code === 0) {
                    Logger.info('Python environment setup completed successfully');
                    resolve();
                } else {
                    Logger.error(`Python environment setup failed with exit code: ${code}`);
                    reject(new Error(`Python setup failed with exit code: ${code}`));
                }
            });
            
            installProcess.on('error', (error) => {
                Logger.error(`Error setting up Python environment: ${error.message}`);
                reject(error);
            });
        } catch (error) {
            Logger.error(`Error running Python setup script: ${error.message}`);
            reject(error);
        }
    });
}

// Install Python dependencies
function installDependencies() {
    const checkPythonScriptPath = FileUtils.getExtensionFilePath('src/check-python.js');
    Logger.info('Setting up Python environment...');
    
    try {
        const installProcess = childProcess.fork(checkPythonScriptPath, [], {
            stdio: 'pipe',
            shell: true
        });
        
        installProcess.stdout?.on('data', (data) => {
            Logger.info(`[Python Setup] ${data.toString().trim()}`);
        });
        
        installProcess.stderr?.on('data', (data) => {
            Logger.error(`[Python Setup Error] ${data.toString().trim()}`);
        });
        
        installProcess.on('exit', (code) => {
            if (code === 0) {
                Logger.info('Python environment setup successfully');
                vscode.window.showInformationMessage('NetLogo MCP server Python environment setup successfully.');
                
                if (mcpServerProcess) {
                    mcpServerProcess.kill();
                    mcpServerProcess = null;
                    mcpServerRunning = false;
                    updateStatusBar();
                }
                
                setTimeout(() => {
                    Logger.info('Starting MCP server with configured Python environment...');
                    startMcpServer();
                }, 3000);
            } else {
                Logger.error(`Failed to set up Python environment. Exit code: ${code}`);
                vscode.window.showErrorMessage('Failed to set up Python environment for NetLogo MCP server. Please check the output panel for details.');
            }
        });
        
        installProcess.on('error', (error) => {
            Logger.error(`Error setting up Python environment: ${error.message}`);
            vscode.window.showErrorMessage(`Error setting up Python environment: ${error.message}`);
        });
    } catch (error) {
        Logger.error(`Error running Python setup script: ${error.message}`);
        vscode.window.showErrorMessage(`Error setting up Python environment: ${error.message}`);
    }
}

async function startMcpServer() {
    const config = getConfig();
    const host = config.get('mcpServerHost') || 'localhost';
    const port = config.get('mcpServerPort') || 4001;
    const forcePort = config.get('forcePort') || false;
    
    // Get NetLogo home and JVM memory
    let netlogoHome = config.get('netlogoHome');
    const jvmMemory = config.get('jvmMemory') || '1024m';
    const enableGui = config.get('enableGui') !== false; // Default to true
    
    Logger.info(`Using JVM memory: ${jvmMemory}`);
    Logger.info(`NetLogo GUI mode: ${enableGui ? 'enabled' : 'disabled'}`);
    
    if (!netlogoHome) {
        netlogoHome = await detectNetLogoHome();
        if (netlogoHome) {
            await config.update('netlogoHome', netlogoHome, vscode.ConfigurationTarget.Global);
        } else {
            const result = await vscode.window.showErrorMessage(
                'NetLogo home not set. The extension needs to know where NetLogo is installed.',
                'Detect Automatically', 'Set Manually'
            );
            
            if (result === 'Detect Automatically') {
                await detectAndUpdateNetLogoHome();
                netlogoHome = config.get('netlogoHome');
            } else if (result === 'Set Manually') {
                vscode.commands.executeCommand('workbench.action.openSettings', 'netlogo-mcp.netlogoHome');
            }
            
            if (!netlogoHome) {
                vscode.window.showErrorMessage('NetLogo home is required for the extension to work.');
                return;
            }
        }
    }
    
    Logger.info(`Using NetLogo home: ${netlogoHome}`);

    // Check server health
    let serverHealthy = false;
    let netlogoInitialized = false;
    
    try {
        const healthResponse = await axios.get(`http://${host}:${port}/health`, { timeout: 1000 });
        if (healthResponse.status === 200) {
            serverHealthy = true;
            if (healthResponse.data && healthResponse.data.netlogo_available === true) {
                netlogoInitialized = true;
                Logger.debug(`Server reports NetLogo as available`);
            } else {
                Logger.info(`Server reports NetLogo as unavailable`);
            }
        }
    } catch (error) {
        serverHealthy = false;
        Logger.debug(`Server health check failed: ${error.message}`);
    }
    
    if (serverHealthy && netlogoInitialized) {
        Logger.info(`MCP server already running on ${host}:${port} with NetLogo initialized`);
        mcpServerRunning = true;
        updateStatusBar();
        return;
    }
    
    if (serverHealthy && !netlogoInitialized) {
        Logger.info(`Server is running but NetLogo is not properly initialized. Forcing restart...`);
        await ServerUtils.killProcessOnPort(port);
    }

    try {
        const extensionPath = globalContext.extensionPath || __dirname;
        Logger.info(`Extension path: ${extensionPath}`);
        
        // Find server script
        const possibleServerPaths = [
            FileUtils.getExtensionFilePath('src/netlogo_mcp_server.py'),
            FileUtils.getExtensionFilePath('netlogo_mcp_server.py')
        ];
        
        let mcpServerPath = null;
        for (const p of possibleServerPaths) {
            if (FileUtils.checkFileExists(p)) {
                mcpServerPath = p;
                break;
            }
        }

        if (!mcpServerPath) {
            const error = 'MCP server script not found. Please check your installation.';
            Logger.error(`Error: ${error}`);
            vscode.window.showErrorMessage(error);
            return;
        }

        Logger.info(`Server script found at: ${mcpServerPath}`);
            
        // Check setup status
        const setupInProgressFile = FileUtils.getExtensionFilePath(FILE_PATHS.SETUP_IN_PROGRESS);
        const setupErrorFile = FileUtils.getExtensionFilePath(FILE_PATHS.SETUP_ERROR);
        
        if (FileUtils.checkFileExists(setupInProgressFile)) {
            const setupStartTime = FileUtils.readFileContent(setupInProgressFile);
            const setupStartDate = new Date(setupStartTime);
            const currentTime = new Date();
            const minutesSinceStart = (currentTime - setupStartDate) / (1000 * 60);
            
            if (minutesSinceStart < 10) {
                Logger.info(`Python dependency setup is in progress (started ${Math.round(minutesSinceStart)} minutes ago)`);
                vscode.window.showInformationMessage('NetLogo MCP extension is still setting up Python dependencies. Please wait a moment and try again.');
                return;
            } else {
                Logger.info('Python dependency setup seems to be stuck. Attempting to restart setup.');
                fs.unlinkSync(setupInProgressFile);
            }
        }

        if (FileUtils.checkFileExists(setupErrorFile)) {
            const errorDetails = FileUtils.readFileContent(setupErrorFile);
            if (errorDetails) {
                Logger.info(`Previous Python dependency setup failed: ${errorDetails}`);
            } else {
                Logger.info('Previous Python dependency setup failed. Details not available.');
            }
        }

        const pythonCommand = PythonUtils.getPythonCommand();
        
        // Determine log file path
        const logsDir = FileUtils.getExtensionFilePath('logs');
        if (!FileUtils.checkFileExists(logsDir)) {
            try {
                require('fs').mkdirSync(logsDir, { recursive: true });
                Logger.info(`Created logs directory: ${logsDir}`);
            } catch (error) {
                Logger.error(`Failed to create logs directory: ${error.message}`);
            }
        }
        const logFile = path.join(logsDir, FILE_PATHS.LOG_FILE);
        
        // Get log level based on debug mode setting
        const logLevel = debugMode ? 'DEBUG' : 'INFO';
        
        // Prepare command
        let args = [];
        let cmdString;
        
        if (IS_WINDOWS) {
            const scriptDir = path.dirname(mcpServerPath);
            cmdString = `"${pythonCommand}" -m netlogo_mcp_server --port ${port}`;
            
            if (forcePort) cmdString += ' --force-port';
            if (netlogoHome) cmdString += ` --netlogo-home "${netlogoHome}"`;
            if (!enableGui) cmdString += ' --no-gui';
            cmdString += ` --log-file "${logFile}" --jvm-memory ${jvmMemory} --log-level ${logLevel}`;
            
            Logger.info(`Starting server with command: ${cmdString}`);
            
            // Set up environment with JAVA_HOME for NetLogo
            const env = { ...process.env };
            if (netlogoHome) {
                const javaHome = path.join(netlogoHome, 'runtime');
                if (FileUtils.checkFileExists(javaHome)) {
                    env.JAVA_HOME = javaHome;
                    Logger.info(`Setting JAVA_HOME to: ${javaHome}`);
                }
            }
            
            const options = { 
                cwd: scriptDir, 
                windowsHide: true,
                env: env
            };
            mcpServerProcess = childProcess.exec(cmdString, options);
        } else {
            args.push(mcpServerPath, '--port', port.toString());
            if (forcePort) args.push('--force-port');
            if (netlogoHome) args.push('--netlogo-home', netlogoHome);
            if (!enableGui) args.push('--no-gui');
            args.push('--log-file', logFile, '--jvm-memory', jvmMemory, '--log-level', logLevel);
            
            cmdString = `${pythonCommand} ${args.join(' ')}`;
            Logger.info(`Starting server with command: ${cmdString}`);
            
            // Set up environment with JAVA_HOME for NetLogo
            const env = { ...process.env };
            if (netlogoHome) {
                const javaHome = path.join(netlogoHome, 'runtime');
                if (FileUtils.checkFileExists(javaHome)) {
                    env.JAVA_HOME = javaHome;
                    Logger.info(`Setting JAVA_HOME to: ${javaHome}`);
                }
            }
            
            const options = {
                cwd: path.dirname(mcpServerPath),
                detached: true,
                shell: false,
                stdio: 'pipe',
                windowsHide: true,
                env: env
            };
            
            mcpServerProcess = spawn(pythonCommand, args, options);
        }

        // Set up process handlers
        if (mcpServerProcess.stdout) {
            mcpServerProcess.stdout.on('data', Logger.mcpServer);
        }
        
        if (mcpServerProcess.stderr) {
            mcpServerProcess.stderr.on('data', Logger.mcpServerError);
        }

        mcpServerProcess.on('error', ErrorHandler.serverStartFailed);
        mcpServerProcess.on('exit', ErrorHandler.serverExited);

        // Wait for server to start
        let serverRunning = false;
        const maxAttempts = 30;
        const checkInterval = 500;
        
        for (let i = 0; i < maxAttempts; i++) {
            await new Promise(resolve => setTimeout(resolve, checkInterval));
            
            if (await isServerRunning(host, port)) {
                serverRunning = true;
                break;
            }
        }
        
        if (serverRunning) {
            mcpServerRunning = true;
            Logger.info(`MCP server started successfully on ${host}:${port}`);
            autoUpdateGlobalMcpConfig();
        } else {
            Logger.info(`MCP server failed to start within 15 seconds`);
            vscode.window.showErrorMessage('Failed to start MCP server. Check the NetLogo output panel for details.');
        }
        
        updateStatusBar();
    } catch (error) {
        Logger.error(`Error starting MCP server: ${error.message}`);
        vscode.window.showErrorMessage(`Error starting MCP server: ${error.message}`);
    }
}

async function isServerRunning(host, port) {
    return new Promise(async (resolve) => {
        const maxAttempts = 30;
        let attempts = 0;
        
        async function checkServer() {
            try {
                const healthResponse = await axios.get(`http://${host}:${port}/health`, { timeout: 1000 });
                
                if (healthResponse.status === 200) {
                    if (healthResponse.data && healthResponse.data.netlogo_available === true) {
                        Logger.debug(`NetLogo is properly initialized`);
                        resolve(true);
                        return;
                    } else {
                        Logger.debug(`Server responded but NetLogo is not available`);
                    }
                }
            } catch (error) {
                Logger.debug(`Server health check failed: ${error.message}`);
            }
            
            attempts++;
            if (attempts < maxAttempts) {
                setTimeout(checkServer, 500);
            } else {
                resolve(false);
            }
        }
        
        checkServer();
    });
}

async function runCommand() {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
        vscode.window.showErrorMessage('No active editor');
        return;
    }
    
    const selection = editor.selection;
    let text;
    
    if (selection.isEmpty) {
        const line = editor.document.lineAt(selection.active.line);
        text = line.text;
    } else {
        text = editor.document.getText(selection);
    }
    
    if (!text.trim()) {
        vscode.window.showErrorMessage('No text selected or current line is empty');
        return;
    }
    
    await executeNetLogoCommand(text);
}

async function runModel() {
    const steps = await vscode.window.showInputBox({
        prompt: 'How many steps to run?',
        value: '1',
        validateInput: (value) => {
            const num = parseInt(value);
            if (isNaN(num) || num < 1) {
                return 'Please enter a valid positive number';
            }
            return null;
        }
    });
    
    if (steps) {
        await executeNetLogoTool('netlogo_go', { steps: parseInt(steps) });
    }
}

async function loadModel() {
    const modelFiles = await vscode.window.showOpenDialog({
        canSelectFiles: true,
        canSelectFolders: false,
        canSelectMany: false,
        filters: {
            'NetLogo Models': ['nlogo']
        }
    });
    
    if (modelFiles && modelFiles.length > 0) {
        const modelPath = modelFiles[0].fsPath;
        await executeNetLogoTool('netlogo_load_model', { model_path: modelPath });
    }
}

async function setupModel() {
    await executeNetLogoTool('netlogo_setup', {});
}

async function executeNetLogoCommand(command) {
    await executeNetLogoTool('netlogo_command', { command: command });
}

async function executeNetLogoTool(toolName, parameters) {
    const config = getConfig();
    const host = config.get('mcpServerHost') || 'localhost';
    const port = config.get('mcpServerPort') || 4001;
    
    if (!await isServerRunning(host, port)) {
        await startMcpServer();
        if (!await isServerRunning(host, port)) {
            vscode.window.showErrorMessage('Failed to connect to MCP server');
            return;
        }
    }
    
    netlogoOutputChannel.show(true);
    Logger.debug(`Executing NetLogo tool: ${toolName}`);

    try {
        const requestBody = {
            tool: toolName,
            parameters: parameters
        };
        
        const response = await axios.post(
            `http://${host}:${port}/v1/tools`,
            requestBody,
            {
                headers: { 'Content-Type': 'application/json' },
                timeout: 30000
            }
        );
        
        if (response.status === 200) {
            const result = response.data;
            
            if (result.status === 'success') {
                const outputContent = result.result || 'Tool executed successfully (no output)';
                netlogoOutputChannel.clear();
                netlogoOutputChannel.appendLine(outputContent);
                netlogoOutputChannel.show(true);
                return outputContent;
            } else {
                const errorMessage = result.message || 'Unknown error';
                netlogoOutputChannel.appendLine(`Error: ${errorMessage}`);
                netlogoOutputChannel.show(true);
                vscode.window.showErrorMessage(`NetLogo error: ${errorMessage}`);
                return null;
            }
        } else {
            const errorMessage = `HTTP error: ${response.status}`;
            netlogoOutputChannel.appendLine(errorMessage);
            netlogoOutputChannel.show(true);
            vscode.window.showErrorMessage(errorMessage);
            return null;
        }
    } catch (error) {
        Logger.debug(`Error executing NetLogo tool: ${error.message}`);
        const errorMessage = `Error executing NetLogo tool: ${error.message}`;
        netlogoOutputChannel.appendLine(errorMessage);
        netlogoOutputChannel.show(true);
        vscode.window.showErrorMessage(errorMessage);
        return null;
    }
}

async function testMcpServer() {
    const config = getConfig();
    const host = config.get('mcpServerHost') || 'localhost';
    const port = config.get('mcpServerPort') || 4001;
    
    try {
        const testResponse = await axios.post(
            `http://${host}:${port}/v1/tools`,
            {
                tool: "netlogo_get_status",
                parameters: {}
            },
            { headers: { 'Content-Type': 'application/json' } }
        );
        
        if (testResponse.status === 200) {
            vscode.window.showInformationMessage(`MCP server is running properly`);
            
            let result = "No result returned";
            if (testResponse.data && typeof testResponse.data === 'object') {
                result = testResponse.data.result || "No result in response data";
            } else if (testResponse.data) {
                result = String(testResponse.data);
            }
            
            netlogoOutputChannel.appendLine('Test Command Result:');
            netlogoOutputChannel.appendLine(result);
            netlogoOutputChannel.show();
            return true;
        } else {
            vscode.window.showErrorMessage(`MCP server returned status: ${testResponse.status}`);
            return false;
        }
    } catch (error) {
        vscode.window.showErrorMessage(`Failed to connect to MCP server: ${error.message}`);
        
        const startServer = await vscode.window.showErrorMessage(
            'MCP server is not running. Do you want to start it?',
            'Yes', 'No'
        );
        
        if (startServer === 'Yes') {
            await startMcpServer();
        }
        
        return false;
    }
}

function autoUpdateGlobalMcpConfig() {
    const config = getConfig();
    const host = config.get('mcpServerHost') || 'localhost';
    const port = config.get('mcpServerPort') || 4001;
    
    try {
        const homeDir = os.homedir();
        const mcpConfigDir = path.join(homeDir, '.cursor');
        const mcpConfigPath = path.join(mcpConfigDir, 'mcp.json');
        
        Logger.info(`Checking MCP configuration at ${mcpConfigPath}`);
        
        if (!FileUtils.checkFileExists(mcpConfigDir)) {
            fs.mkdirSync(mcpConfigDir, { recursive: true });
            Logger.info(`Created directory: ${mcpConfigDir}`);
        }
        
        let mcpConfig = { mcpServers: {} };
        let configChanged = false;
        
        if (FileUtils.checkFileExists(mcpConfigPath)) {
            try {
                const configContent = FileUtils.readFileContent(mcpConfigPath);
                mcpConfig = JSON.parse(configContent);
                mcpConfig.mcpServers = mcpConfig.mcpServers || {};
                
                const currentConfig = mcpConfig.mcpServers["netlogo-mcp"];
                const correctUrl = `http://${host}:${port}/mcp`;
                
                if (!currentConfig || currentConfig.url !== correctUrl || currentConfig.transport !== "sse") {
                    Logger.info(`Updating netlogo-mcp configuration to ${correctUrl}`);
                    mcpConfig.mcpServers["netlogo-mcp"] = {
                        url: correctUrl,
                        transport: "sse"
                    };
                    configChanged = true;
                } else {
                    Logger.info(`netlogo-mcp configuration is already correct`);
                }
            } catch (error) {
                Logger.info(`Error reading MCP config: ${error.message}`);
                mcpConfig = { mcpServers: {} };
                mcpConfig.mcpServers["netlogo-mcp"] = {
                    url: `http://${host}:${port}/mcp`,
                    transport: "sse"
                };
                configChanged = true;
            }
        } else {
            Logger.info(`Creating new MCP configuration`);
            mcpConfig.mcpServers["netlogo-mcp"] = {
                url: `http://${host}:${port}/mcp`,
                transport: "sse"
            };
            configChanged = true;
        }
        
        if (configChanged) {
            FileUtils.writeFileContent(mcpConfigPath, JSON.stringify(mcpConfig, null, 2));
            Logger.info(`Updated MCP configuration at ${mcpConfigPath}`);
        }
        
        return true;
    } catch (error) {
        Logger.info(`Error updating MCP config: ${error.message}`);
        Logger.debug(`Error updating MCP config: ${error.message}`);
        return false;
    }
}

async function detectNetLogoHome() {
    if (detectedNetLogoHome) return detectedNetLogoHome;
    
    let possiblePaths = [];
    
    if (IS_WINDOWS) {
        const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
        const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
        possiblePaths = [
            path.join(programFiles, 'NetLogo 6.4.0'),
            path.join(programFiles, 'NetLogo 6.3.0'),
            path.join(programFiles, 'NetLogo 6.2.2'),
            path.join(programFilesX86, 'NetLogo 6.4.0'),
            path.join(programFilesX86, 'NetLogo 6.3.0'),
            path.join(programFilesX86, 'NetLogo 6.2.2')
        ];
    } else if (IS_MAC) {
        possiblePaths = [
            '/Applications/NetLogo 6.4.0',
            '/Applications/NetLogo 6.3.0',
            '/Applications/NetLogo 6.2.2',
            '/Applications/NetLogo'
        ];
    } else if (IS_LINUX) {
        possiblePaths = [
            '/opt/netlogo',
            '/usr/local/netlogo',
            os.homedir() + '/netlogo',
            '/usr/share/netlogo'
        ];
    }
    
    for (const p of possiblePaths) {
        if (FileUtils.checkFileExists(p)) {
            Logger.debug(`Found NetLogo at: ${p}`);
            detectedNetLogoHome = p;
            return p;
        }
    }
    
    return null;
}

async function detectAndUpdateNetLogoHome() {
    const netlogoHome = await detectNetLogoHome();
    
    if (netlogoHome) {
        const config = getConfig();
        await config.update('netlogoHome', netlogoHome, vscode.ConfigurationTarget.Global);
        vscode.window.showInformationMessage(`NetLogo home detected and set to: ${netlogoHome}`);
        return netlogoHome;
    } else {
        vscode.window.showErrorMessage('Could not detect NetLogo installation path. Please set it manually in settings.');
        vscode.commands.executeCommand('workbench.action.openSettings', 'netlogo-mcp.netlogoHome');
        return null;
    }
}

function showOutput(content) {
    if (content) netlogoOutputChannel.append(content);
    netlogoOutputChannel.show(true);
}

module.exports = {
    activate,
    deactivate
};
