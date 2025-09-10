#!/usr/bin/env node

/**
 * Script to start the NetLogo MCP server.
 * Based on Stata MCP implementation, adapted for NetLogo.
 */

const { spawn, exec, execSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const net = require('net');

// Default options
const options = {
    host: 'localhost',
    port: 4001,
    logLevel: 'INFO',
    netlogoHome: null,
    forcePort: false,
    logFile: null,
    jvmMemory: '1024m',
};

// Parse command line arguments
process.argv.slice(2).forEach((arg, i, argv) => {
    if (arg === '--port' && argv[i + 1]) {
        options.port = parseInt(argv[i + 1], 10);
    } else if (arg === '--host' && argv[i + 1]) {
        options.host = argv[i + 1];
    } else if (arg === '--log-level' && argv[i + 1]) {
        options.logLevel = argv[i + 1];
    } else if (arg === '--netlogo-home' && argv[i + 1]) {
        options.netlogoHome = argv[i + 1];
    } else if (arg === '--log-file' && argv[i + 1]) {
        options.logFile = argv[i + 1];
    } else if (arg === '--jvm-memory' && argv[i + 1]) {
        options.jvmMemory = argv[i + 1];
    } else if (arg === '--force-port') {
        options.forcePort = true;
    } else if (arg === '--help') {
        console.log(`
Usage: node start-server.js [options]

Options:
  --port PORT           Port to run the server on (default: 4001)
  --host HOST           Host to bind to (default: localhost)
  --netlogo-home PATH   Path to NetLogo installation
  --jvm-memory MEMORY   JVM memory allocation (default: 1024m)
  --log-level LEVEL     Log level (DEBUG, INFO, WARNING, ERROR)
  --log-file FILE       Log file path
  --force-port          Force the specified port, killing any process using it
  --help                Show this help message
        `);
        process.exit(0);
    }
});

// Get extension directory and server script path
const extensionDir = path.resolve(__dirname, '..');
const serverScript = path.join(extensionDir, 'src', 'netlogo_mcp_server.py');

// Check if port is in use
async function isPortInUse(port) {
    return new Promise((resolve) => {
        const server = net.createServer();
        server.once('error', () => resolve(true));
        server.once('listening', () => {
            server.close();
            resolve(false);
        });
        server.listen(port);
    });
}

// Function to check if a port is available
async function isPortAvailable(port) {
    return new Promise((resolve) => {
        const server = net.createServer();
        server.once('error', err => {
            console.log(`Port ${port} is not available: ${err.message}`);
            resolve(false);
        });
        server.once('listening', () => {
            server.close();
            resolve(true);
        });
        server.listen(port);
    });
}

// Main function to start the server
async function startServer() {
    console.log(`Operating system: ${process.platform}`);
    
    try {
        // Get extension directory
        const extensionDir = path.resolve(__dirname, '..');
        const pythonPathFile = path.join(extensionDir, '.python-path');
        const setupCompleteFile = path.join(extensionDir, '.setup-complete');
        const serverScriptPath = path.join(extensionDir, 'src', 'netlogo_mcp_server.py');
        
        // Use the port from options
        const port = options.port;
        const host = options.host;
        
        // Only attempt to free the port if force-port is enabled
        if (options.forcePort && await isPortInUse(port)) {
            console.log(`Port ${port} is in use. Attempting to free it...`);
            // Try platform-specific kill commands
            if (process.platform === 'win32') {
                try {
                    execSync(`FOR /F "tokens=5" %P IN ('netstat -ano ^| findstr :${port} ^| findstr LISTENING') DO taskkill /F /PID %P`);
                    console.log(`Killed process on port ${port} (Windows)`);
                } catch (error) {
                    console.log(`Could not kill process using Windows method: ${error.message}`);
                }
            } else {
                try {
                    execSync(`lsof -ti:${port} | xargs kill -9`);
                    console.log(`Killed process on port ${port} (Unix)`);
                } catch (error) {
                    console.log(`Could not kill process using Unix method: ${error.message}`);
                }
            }
            
            // Wait a moment for the port to be released
            await new Promise(resolve => setTimeout(resolve, 3000));
            
            // Verify the port is now available
            if (await isPortInUse(port)) {
                console.warn(`Warning: Port ${port} is still in use after kill attempt.`);
            } else {
                console.log(`Successfully freed port ${port}`);
            }
        }
        
        // Check for Python path file
        let pythonPath;
        if (fs.existsSync(pythonPathFile)) {
            pythonPath = fs.readFileSync(pythonPathFile, 'utf8').trim();
            console.log(`Using Python from path file: ${pythonPath}`);
        } else if (fs.existsSync(setupCompleteFile)) {
            // Try to find the Python in virtual environment
            const venvPath = path.join(extensionDir, '.venv');
            if (process.platform === 'win32') {
                pythonPath = path.join(venvPath, 'Scripts', 'python.exe');
            } else {
                pythonPath = path.join(venvPath, 'bin', 'python');
            }
            console.log(`Python path file not found, using venv Python: ${pythonPath}`);
        } else {
            // Try system Python
            pythonPath = process.platform === 'win32' ? 'py' : 'python3';
            console.log(`No Python environment found, using system Python: ${pythonPath}`);
        }
        
        // Check if Python exists
        try {
            if (pythonPath !== 'py' && pythonPath !== 'python3') {
                // For explicit paths, check if the file exists
                if (!fs.existsSync(pythonPath)) {
                    throw new Error(`Python path does not exist: ${pythonPath}`);
                }
            }
            
            // Clean NetLogo home path
            if (options.netlogoHome) {
                // Remove any quotes that might cause issues
                options.netlogoHome = options.netlogoHome.replace(/^["']|["']$/g, '');
                console.log(`Using NetLogo home: ${options.netlogoHome}`);
            }
            
            let serverProcess;
            
            if (process.platform === 'win32') {
                // For Windows, use the Python module approach
                const scriptDir = path.dirname(serverScriptPath);
                
                // Build command using Python module execution
                let cmdString = `"${pythonPath}" -m netlogo_mcp_server`;
                
                // Add arguments
                cmdString += ` --port ${port} --host ${host}`;
                
                // Add NetLogo home if provided
                if (options.netlogoHome) {
                    cmdString += ` --netlogo-home "${options.netlogoHome}"`;
                }
                
                // Add log file if specified
                if (options.logFile) {
                    cmdString += ` --log-file "${options.logFile}"`;
                }
                
                // Add JVM memory setting
                cmdString += ` --jvm-memory ${options.jvmMemory}`;
                
                // Add log level
                cmdString += ` --log-level ${options.logLevel}`;
                
                console.log(`Windows command string: ${cmdString}`);
                
                // Use exec with the correct working directory
                serverProcess = exec(cmdString, {
                    stdio: 'inherit',
                    cwd: scriptDir
                });
            } else {
                // Unix/macOS - use normal array arguments with spawn
                const cmd = pythonPath;
                const args = [
                    serverScriptPath,
                    '--port', port.toString(),
                    '--host', host,
                    '--log-level', options.logLevel,
                    '--jvm-memory', options.jvmMemory
                ];
                
                // Add NetLogo home if provided
                if (options.netlogoHome) {
                    args.push('--netlogo-home');
                    args.push(options.netlogoHome);
                }
                
                // Add log file if specified
                if (options.logFile) {
                    args.push('--log-file');
                    args.push(options.logFile);
                }
                
                console.log(`Unix command: ${cmd} ${args.join(' ')}`);
                
                // Use spawn without shell for Unix
                serverProcess = spawn(cmd, args, {
                    stdio: 'inherit',
                    shell: false
                });
            }
            
            serverProcess.on('error', (err) => {
                console.error(`Failed to start server: ${err.message}`);
                process.exit(1);
            });
            
            serverProcess.on('close', (code) => {
                if (code !== 0 && code !== null) {
                    console.error(`Server exited with code ${code}`);
                    process.exit(code);
                }
            });
            
            // Keep the process running
            process.on('SIGINT', () => {
                console.log('Shutting down server...');
                serverProcess.kill();
                process.exit(0);
            });
            
        } catch (error) {
            console.error(`Error starting server: ${error.message}`);
            process.exit(1);
        }
    } catch (error) {
        console.error(`Unexpected error: ${error.message}`);
        process.exit(1);
    }
}

// Start the server
startServer().catch(err => {
    console.error(`Unhandled error: ${err.message}`);
    process.exit(1);
});



