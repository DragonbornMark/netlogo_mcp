#!/usr/bin/env node

/**
 * Python Environment Setup Script for NetLogo MCP Extension
 * Based on the Stata MCP implementation, adapted for NetLogo
 */

const { spawn, exec, execSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const https = require('https');

// Get extension directory
const extensionDir = path.resolve(__dirname, '..');

// File paths
const PYTHON_PATH_FILE = path.join(extensionDir, '.python-path');
const PYTHON_PATH_BACKUP_FILE = path.join(extensionDir, '.python-path.backup');
const SETUP_IN_PROGRESS_FILE = path.join(extensionDir, '.setup-in-progress');
const SETUP_ERROR_FILE = path.join(extensionDir, '.setup-error');
const SETUP_COMPLETE_FILE = path.join(extensionDir, '.setup-complete');
const UV_PATH_FILE = path.join(extensionDir, '.uv-path');

// Platform detection
const IS_WINDOWS = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';

console.log(`Starting Python environment setup for NetLogo MCP...`);
console.log(`Platform: ${process.platform}`);
console.log(`Extension directory: ${extensionDir}`);

// Mark setup as in progress
fs.writeFileSync(SETUP_IN_PROGRESS_FILE, new Date().toISOString());

// Clean up previous error files
if (fs.existsSync(SETUP_ERROR_FILE)) {
    fs.unlinkSync(SETUP_ERROR_FILE);
}

function logError(message) {
    console.error(`ERROR: ${message}`);
    fs.writeFileSync(SETUP_ERROR_FILE, message);
}

function checkPythonVersion(pythonCmd) {
    return new Promise((resolve) => {
        exec(`"${pythonCmd}" --version`, (error, stdout, stderr) => {
            if (error) {
                resolve(null);
                return;
            }
            
            const output = stdout || stderr;
            const match = output.match(/Python (\d+)\.(\d+)\.(\d+)/);
            if (match) {
                const major = parseInt(match[1]);
                const minor = parseInt(match[2]);
                resolve({ major, minor, version: `${major}.${minor}.${match[3]}` });
            } else {
                resolve(null);
            }
        });
    });
}

async function findPython() {
    console.log('Searching for Python installation...');
    
    const pythonCommands = IS_WINDOWS 
        ? ['py', 'python', 'python3', 'python.exe']
        : ['python3', 'python', 'python3.11', 'python3.10', 'python3.9'];
    
    for (const cmd of pythonCommands) {
        console.log(`Checking: ${cmd}`);
        const version = await checkPythonVersion(cmd);
        if (version) {
            console.log(`Found Python ${version.version} at: ${cmd}`);
            if (version.major === 3 && version.minor >= 8) {
                return cmd;
            } else {
                console.log(`Python ${version.version} is too old (need 3.8+)`);
            }
        }
    }
    
    return null;
}

function downloadUV() {
    return new Promise((resolve, reject) => {
        console.log('Downloading UV package manager...');
        
        let installCmd;
        if (IS_WINDOWS) {
            installCmd = 'powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"';
        } else {
            installCmd = 'curl -LsSf https://astral.sh/uv/install.sh | sh';
        }
        
        exec(installCmd, (error, stdout, stderr) => {
            if (error) {
                console.error('Failed to download UV:', error.message);
                reject(error);
                return;
            }
            
            console.log('UV installation completed');
            console.log(stdout);
            
            // Try to find UV path
            const uvPaths = IS_WINDOWS 
                ? [
                    path.join(os.homedir(), '.cargo', 'bin', 'uv.exe'),
                    path.join(os.homedir(), '.local', 'bin', 'uv.exe')
                ]
                : [
                    path.join(os.homedir(), '.cargo', 'bin', 'uv'),
                    path.join(os.homedir(), '.local', 'bin', 'uv'),
                    '/usr/local/bin/uv'
                ];
            
            for (const uvPath of uvPaths) {
                if (fs.existsSync(uvPath)) {
                    console.log(`Found UV at: ${uvPath}`);
                    fs.writeFileSync(UV_PATH_FILE, uvPath);
                    resolve(uvPath);
                    return;
                }
            }
            
            // If not found in standard locations, assume it's in PATH
            resolve('uv');
        });
    });
}

function findUV() {
    return new Promise((resolve) => {
        // Check if UV path file exists
        if (fs.existsSync(UV_PATH_FILE)) {
            const uvPath = fs.readFileSync(UV_PATH_FILE, 'utf8').trim();
            if (fs.existsSync(uvPath)) {
                resolve(uvPath);
                return;
            }
        }
        
        // Try to find UV in PATH
        exec('uv --version', (error) => {
            if (!error) {
                resolve('uv');
                return;
            }
            
            // Try common installation paths
            const uvPaths = IS_WINDOWS 
                ? [
                    path.join(os.homedir(), '.cargo', 'bin', 'uv.exe'),
                    path.join(os.homedir(), '.local', 'bin', 'uv.exe')
                ]
                : [
                    path.join(os.homedir(), '.cargo', 'bin', 'uv'),
                    path.join(os.homedir(), '.local', 'bin', 'uv'),
                    '/usr/local/bin/uv'
                ];
            
            for (const uvPath of uvPaths) {
                if (fs.existsSync(uvPath)) {
                    console.log(`Found UV at: ${uvPath}`);
                    fs.writeFileSync(UV_PATH_FILE, uvPath);
                    resolve(uvPath);
                    return;
                }
            }
            
            resolve(null);
        });
    });
}

async function setupPythonEnvironment() {
    try {
        // Find Python
        const pythonCmd = await findPython();
        if (!pythonCmd) {
            throw new Error('Python 3.8+ not found. Please install Python from python.org');
        }
        
        console.log(`Using Python: ${pythonCmd}`);
        
        // Find or install UV
        let uvCmd = await findUV();
        if (!uvCmd) {
            console.log('UV not found, installing...');
            uvCmd = await downloadUV();
        }
        
        console.log(`Using UV: ${uvCmd}`);
        
        // Create virtual environment using UV
        console.log('Creating Python virtual environment...');
        const venvPath = path.join(extensionDir, '.venv');
        
        // Remove existing venv if it exists
        if (fs.existsSync(venvPath)) {
            console.log('Removing existing virtual environment...');
            if (IS_WINDOWS) {
                execSync(`rmdir /s /q "${venvPath}"`, { 
                    stdio: 'pipe',
                    encoding: 'utf8'
                });
            } else {
                execSync(`rm -rf "${venvPath}"`, { 
                    stdio: 'pipe',
                    encoding: 'utf8'
                });
            }
        }
        
        // Create new venv with UV
        console.log('Creating new virtual environment with UV...');
        execSync(`"${uvCmd}" venv "${venvPath}" --python "${pythonCmd}" --clear`, { 
            stdio: 'pipe',
            encoding: 'utf8',
            cwd: extensionDir 
        });
        
        // Determine Python path in venv
        const venvPythonPath = IS_WINDOWS 
            ? path.join(venvPath, 'Scripts', 'python.exe')
            : path.join(venvPath, 'bin', 'python');
        
        if (!fs.existsSync(venvPythonPath)) {
            throw new Error(`Virtual environment Python not found at: ${venvPythonPath}`);
        }
        
        console.log(`Virtual environment Python: ${venvPythonPath}`);
        
        // Install requirements using UV
        console.log('Installing Python packages...');
        const requirementsPath = path.join(extensionDir, 'src', 'requirements.txt');
        
        if (fs.existsSync(requirementsPath)) {
            execSync(`"${uvCmd}" pip install -r "${requirementsPath}"`, {
                stdio: 'pipe',
                encoding: 'utf8',
                cwd: extensionDir,
                env: { ...process.env, VIRTUAL_ENV: venvPath }
            });
        } else {
            // Install packages individually
            const packages = [
                'fastapi==0.115.12',
                'uvicorn==0.34.0', 
                'fastapi-mcp==0.3.4',
                'pydantic==2.11.1',
                'pandas==2.2.3',
                'pynetlogo==0.5.1',
                'jpype1>=1.4.0,<2.0.0'
            ];
            
            for (const pkg of packages) {
                console.log(`Installing ${pkg}...`);
                try {
                    execSync(`"${uvCmd}" pip install "${pkg}"`, {
                        stdio: 'pipe',
                        encoding: 'utf8',
                        cwd: extensionDir,
                        env: { ...process.env, VIRTUAL_ENV: venvPath }
                    });
                } catch (error) {
                    console.error(`Failed to install ${pkg}: ${error.message}`);
                    
                    // Special handling for jpype1 on newer Python versions
                    if (pkg.includes('jpype1')) {
                        console.log('Trying alternative jpype1 installation...');
                        try {
                            // Try with pip instead of uv for jpype1
                            execSync(`"${venvPythonPath}" -m pip install "jpype1>=1.4.0,<2.0.0"`, {
                                stdio: 'pipe',
                                encoding: 'utf8',
                                cwd: extensionDir
                            });
                            console.log('jpype1 installed successfully with pip');
                        } catch (pipError) {
                            console.warn(`jpype1 installation failed, but continuing with other packages. NetLogo functionality may be limited.`);
                        }
                    } else {
                        throw error; // Re-throw for other packages
                    }
                }
            }
        }
        
        // Save Python path
        fs.writeFileSync(PYTHON_PATH_FILE, venvPythonPath);
        fs.writeFileSync(PYTHON_PATH_BACKUP_FILE, venvPythonPath);
        
        // Mark setup as complete
        fs.writeFileSync(SETUP_COMPLETE_FILE, new Date().toISOString());
        
        // Clean up progress file
        if (fs.existsSync(SETUP_IN_PROGRESS_FILE)) {
            fs.unlinkSync(SETUP_IN_PROGRESS_FILE);
        }
        
        console.log('Python environment setup completed successfully!');
        console.log(`Python path: ${venvPythonPath}`);
        
        // Test the installation
        console.log('Testing NetLogo MCP server import...');
        execSync(`"${venvPythonPath}" -c "import fastapi; import pynetlogo; print('All packages imported successfully')"`, {
            stdio: 'pipe',
            encoding: 'utf8'
        });
        
        return true;
        
    } catch (error) {
        logError(`Setup failed: ${error.message}`);
        console.error('Setup failed:', error.message);
        
        // Clean up progress file
        if (fs.existsSync(SETUP_IN_PROGRESS_FILE)) {
            fs.unlinkSync(SETUP_IN_PROGRESS_FILE);
        }
        
        return false;
    }
}

// Run setup if this script is executed directly
if (require.main === module) {
    setupPythonEnvironment().then(success => {
        process.exit(success ? 0 : 1);
    }).catch(error => {
        console.error('Unexpected error:', error);
        process.exit(1);
    });
}

module.exports = {
    setupPythonEnvironment,
    findPython,
    findUV,
    downloadUV
};
