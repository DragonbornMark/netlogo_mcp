#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
NetLogo MCP Server - Exposes NetLogo functionality to AI models via MCP protocol
Using fastapi-mcp for clean implementation
"""

import os
import tempfile
import json
import sys
import time
import argparse
import logging
import platform
import signal
import importlib.util
import subprocess
import traceback
import socket
from typing import Dict, Any, Optional, List, Union
import warnings
import re

# Check if running as a module (using -m flag)
is_running_as_module = __name__ == "__main__" and not sys.argv[0].endswith('netlogo_mcp_server.py')
if is_running_as_module:
    print(f"Running as a module, using modified command-line handling")

try:
    from fastapi import FastAPI, Request, Response
    from fastapi_mcp import FastApiMCP
    from pydantic import BaseModel, Field
except ImportError as e:
    print(f"ERROR: Required Python packages not found: {str(e)}")
    print("Please install the required packages:")
    print("pip install fastapi uvicorn fastapi-mcp pydantic")
    sys.exit(1)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s',
    stream=sys.stdout
)

# Create console handler for debugging
console_handler = logging.StreamHandler(sys.stdout)
console_handler.setLevel(logging.WARNING)
formatter = logging.Formatter('%(levelname)s: %(message)s')
console_handler.setFormatter(formatter)
logging.getLogger().addHandler(console_handler)

# Silence uvicorn access logs but allow warnings
logging.getLogger("uvicorn.access").setLevel(logging.WARNING)
logging.getLogger("uvicorn.error").setLevel(logging.WARNING)

# Server info
SERVER_NAME = "NetLogo MCP Server"
SERVER_VERSION = "1.0.0"

# Global variables for NetLogo
netlogo_available = False
netlogo = None
NETLOGO_HOME = None
netlogo_initialized = False

# Try to import required packages
try:
    import pandas as pd
    has_pandas = True
    logging.info("pandas module loaded successfully")
except ImportError:
    has_pandas = False
    logging.warning("pandas not available, data transfer functionality will be limited")

try:
    import pynetlogo
    has_pynetlogo = True
    logging.info("pynetlogo module loaded successfully")
except ImportError as e:
    has_pynetlogo = False
    logging.warning(f"pynetlogo not available - NetLogo functionality will be limited: {str(e)}")
    print(f"WARNING: pynetlogo not available - NetLogo functionality will be limited: {str(e)}")

def detect_netlogo_home():
    """Auto-detect NetLogo installation path"""
    global NETLOGO_HOME
    
    if NETLOGO_HOME:
        return NETLOGO_HOME
    
    possible_paths = []
    
    if platform.system() == "Windows":
        # Windows paths
        program_files = os.environ.get('PROGRAMFILES', 'C:\\Program Files')
        program_files_x86 = os.environ.get('PROGRAMFILES(X86)', 'C:\\Program Files (x86)')
        
        possible_paths = [
            os.path.join(program_files, 'NetLogo 6.4.0'),
            os.path.join(program_files, 'NetLogo 6.3.0'),
            os.path.join(program_files, 'NetLogo 6.2.2'),
            os.path.join(program_files_x86, 'NetLogo 6.4.0'),
            os.path.join(program_files_x86, 'NetLogo 6.3.0'),
            os.path.join(program_files_x86, 'NetLogo 6.2.2'),
        ]
    elif platform.system() == "Darwin":  # macOS
        possible_paths = [
            '/Applications/NetLogo 6.4.0',
            '/Applications/NetLogo 6.3.0',
            '/Applications/NetLogo 6.2.2',
            '/Applications/NetLogo'
        ]
    else:  # Linux
        possible_paths = [
            '/opt/netlogo',
            '/usr/local/netlogo',
            os.path.expanduser('~/netlogo'),
            '/usr/share/netlogo'
        ]
    
    for path in possible_paths:
        if os.path.exists(path):
            # Verify it's actually NetLogo by checking for key files
            if platform.system() == "Windows":
                netlogo_jar = os.path.join(path, 'app', 'netlogo-6.4.0.jar')
                if not os.path.exists(netlogo_jar):
                    netlogo_jar = os.path.join(path, 'app', 'netlogo-6.3.0.jar')
                if not os.path.exists(netlogo_jar):
                    netlogo_jar = os.path.join(path, 'app', 'netlogo-6.2.2.jar')
            else:
                netlogo_jar = os.path.join(path, 'netlogo-6.4.0.jar')
                if not os.path.exists(netlogo_jar):
                    netlogo_jar = os.path.join(path, 'netlogo-6.3.0.jar')
                if not os.path.exists(netlogo_jar):
                    netlogo_jar = os.path.join(path, 'netlogo-6.2.2.jar')
            
            if os.path.exists(netlogo_jar):
                NETLOGO_HOME = path
                logging.info(f"Auto-detected NetLogo at: {path}")
                return path
    
    logging.warning("Could not auto-detect NetLogo installation")
    return None

def initialize_netlogo(netlogo_home=None, jvm_memory="1024m", gui_mode=True):
    """Initialize NetLogo connection"""
    global netlogo_available, netlogo, NETLOGO_HOME, netlogo_initialized
    
    if netlogo_initialized and netlogo is not None:
        logging.debug("NetLogo already initialized")
        return True
    
    if not has_pynetlogo:
        logging.error("pynetlogo package not available")
        return False
    
    # Set NetLogo home
    if netlogo_home:
        NETLOGO_HOME = netlogo_home
    else:
        NETLOGO_HOME = detect_netlogo_home()
    
    if not NETLOGO_HOME:
        logging.error("NetLogo installation not found")
        return False
    
    try:
        logging.info(f"Initializing NetLogo from: {NETLOGO_HOME}")
        logging.info(f"Using JVM memory: {jvm_memory}")
        
        # Set environment variables to force English locale
        import os
        os.environ['LC_ALL'] = 'en_US.UTF-8'
        os.environ['LANG'] = 'en_US.UTF-8'
        
        # Initialize pynetlogo with GUI mode and English locale
        logging.info(f"Initializing NetLogo with GUI mode: {gui_mode}")
        netlogo = pynetlogo.NetLogoLink(
            gui=gui_mode, 
            netlogo_home=NETLOGO_HOME,
            jvmargs=['-Duser.language=en', '-Duser.country=US', '-Duser.region=US']
        )
        
        netlogo_available = True
        netlogo_initialized = True
        
        logging.info("NetLogo initialized successfully")
        return True
        
    except Exception as e:
        error_msg = f"Failed to initialize NetLogo: {str(e)}"
        logging.error(error_msg)
        print(f"ERROR: {error_msg}")
        netlogo_available = False
        netlogo_initialized = False
        return False

def ensure_netlogo_initialized():
    """Ensure NetLogo is initialized before operations"""
    if not netlogo_initialized or not netlogo_available or netlogo is None:
        logging.warning("NetLogo not initialized, attempting to initialize...")
        if not initialize_netlogo(NETLOGO_HOME):
            raise Exception("NetLogo is not available. Please check installation and configuration.")
    return True

# Parameter models for the MCP tools
class LoadModelParams(BaseModel):
    model_path: str = Field(..., description="Path to the NetLogo model file (.nlogo)")

class ExecuteCommandParams(BaseModel):
    command: str = Field(..., description="NetLogo command to execute")

class ExecuteCommandsParams(BaseModel):
    commands: List[str] = Field(..., description="List of NetLogo commands to execute")

class ReportParams(BaseModel):
    reporter: str = Field(..., description="NetLogo reporter expression to evaluate")

class ReportMultipleParams(BaseModel):
    reporters: List[str] = Field(..., description="List of NetLogo reporter expressions")

class RepeatReportParams(BaseModel):
    reporter: str = Field(..., description="Reporter expression to evaluate repeatedly")
    repetitions: int = Field(..., description="Number of repetitions")
    go_command: str = Field("go", description="Command to execute between reports")

class SetGlobalParams(BaseModel):
    variable: str = Field(..., description="Global variable name")
    value: Union[str, int, float, bool] = Field(..., description="Variable value")

class SetGlobalsParams(BaseModel):
    parameters: Dict[str, Union[str, int, float, bool]] = Field(..., description="Dictionary of variable names and values")

class GetPatchDataParams(BaseModel):
    attributes: List[str] = Field(..., description="List of patch attributes to retrieve")

class SetPatchDataParams(BaseModel):
    attribute: str = Field(..., description="Patch attribute to set")
    data: Dict = Field(..., description="Patch data as dictionary")

class GetTurtleDataParams(BaseModel):
    attributes: List[str] = Field(..., description="List of turtle attributes to retrieve")
    breed: Optional[str] = Field(None, description="Specific turtle breed (optional)")

class RepeatCommandParams(BaseModel):
    command: str = Field(..., description="Command to repeat")
    repetitions: int = Field(..., description="Number of repetitions")

class RunModelParams(BaseModel):
    steps: int = Field(1, description="Number of steps to run")

# Legacy VS Code Extension Support
class ToolRequest(BaseModel):
    tool: str
    parameters: Dict[str, Any]

class ToolResponse(BaseModel):
    status: str
    result: Optional[str] = None
    message: Optional[str] = None

# Create the FastAPI app
app = FastAPI(
    title=SERVER_NAME,
    version=SERVER_VERSION,
    description="NetLogo MCP Server - Exposes NetLogo functionality to AI models via MCP protocol"
)

# NetLogo MCP Tools Implementation

@app.post("/load_model", operation_id="netlogo_load_model")
async def load_model(params: LoadModelParams) -> Dict[str, Any]:
    """Load a NetLogo model file"""
    try:
        ensure_netlogo_initialized()
        
        if not os.path.exists(params.model_path):
            return {"status": "error", "message": f"Model file not found: {params.model_path}"}
        
        if not params.model_path.endswith('.nlogo'):
            return {"status": "error", "message": "File must be a NetLogo model (.nlogo)"}
        
        netlogo.load_model(params.model_path)
        
        return {
            "status": "success",
            "message": f"Model loaded successfully: {params.model_path}",
            "model_path": params.model_path
        }
        
    except Exception as e:
        error_msg = f"Error loading model: {str(e)}"
        logging.error(error_msg)
        return {"status": "error", "message": error_msg}

@app.post("/command", operation_id="netlogo_command")
async def execute_command(params: ExecuteCommandParams) -> Dict[str, Any]:
    """Execute a NetLogo command"""
    try:
        ensure_netlogo_initialized()
        
        netlogo.command(params.command)
        
        return {
            "status": "success",
            "message": f"Command executed: {params.command}"
        }
        
    except Exception as e:
        error_msg = f"Error executing command '{params.command}': {str(e)}"
        logging.error(error_msg)
        return {"status": "error", "message": error_msg}

@app.post("/commands", operation_id="netlogo_commands")
async def execute_commands(params: ExecuteCommandsParams) -> Dict[str, Any]:
    """Execute multiple NetLogo commands"""
    try:
        ensure_netlogo_initialized()
        
        results = []
        for i, command in enumerate(params.commands):
            try:
                netlogo.command(command)
                results.append(f"Command {i+1} executed: {command}")
            except Exception as e:
                error_msg = f"Error in command {i+1} '{command}': {str(e)}"
                results.append(error_msg)
                logging.error(error_msg)
        
        return {
            "status": "success",
            "message": "Commands executed",
            "results": results
        }
        
    except Exception as e:
        error_msg = f"Error executing commands: {str(e)}"
        logging.error(error_msg)
        return {"status": "error", "message": error_msg}

@app.post("/report", operation_id="netlogo_report")
async def get_report(params: ReportParams) -> Dict[str, Any]:
    """Get a NetLogo reporter value"""
    try:
        ensure_netlogo_initialized()
        
        result = netlogo.report(params.reporter)
        
        return {
            "status": "success",
            "reporter": params.reporter,
            "value": result
        }
        
    except Exception as e:
        error_msg = f"Error getting report '{params.reporter}': {str(e)}"
        logging.error(error_msg)
        return {"status": "error", "message": error_msg}

@app.post("/report_multiple", operation_id="netlogo_report_multiple")
async def get_multiple_reports(params: ReportMultipleParams) -> Dict[str, Any]:
    """Get multiple NetLogo reporter values"""
    try:
        ensure_netlogo_initialized()
        
        results = {}
        for reporter in params.reporters:
            try:
                results[reporter] = netlogo.report(reporter)
            except Exception as e:
                results[reporter] = f"Error: {str(e)}"
                logging.error(f"Error getting report '{reporter}': {str(e)}")
        
        return {
            "status": "success",
            "results": results
        }
        
    except Exception as e:
        error_msg = f"Error getting reports: {str(e)}"
        logging.error(error_msg)
        return {"status": "error", "message": error_msg}

@app.post("/repeat_report", operation_id="netlogo_repeat_report")
async def repeat_report(params: RepeatReportParams) -> Dict[str, Any]:
    """Repeatedly get a reporter value"""
    try:
        ensure_netlogo_initialized()
        
        results = []
        for i in range(params.repetitions):
            if i > 0:  # Execute go command between reports (except first)
                netlogo.command(params.go_command)
            
            value = netlogo.report(params.reporter)
            results.append({
                "step": i,
                "value": value
            })
        
        # Convert to DataFrame if pandas is available
        if has_pandas:
            df = pd.DataFrame(results)
            return {
                "status": "success",
                "data": df.to_dict('records'),
                "summary": {
                    "repetitions": params.repetitions,
                    "reporter": params.reporter
                }
            }
        else:
            return {
                "status": "success",
                "data": results,
                "summary": {
                    "repetitions": params.repetitions,
                    "reporter": params.reporter
                }
            }
        
    except Exception as e:
        error_msg = f"Error in repeat report: {str(e)}"
        logging.error(error_msg)
        return {"status": "error", "message": error_msg}

@app.post("/set_global", operation_id="netlogo_set_global")
async def set_global_variable(params: SetGlobalParams) -> Dict[str, Any]:
    """Set a global variable"""
    try:
        ensure_netlogo_initialized()
        
        # Format the command based on value type
        if isinstance(params.value, str):
            command = f'set {params.variable} "{params.value}"'
        else:
            command = f'set {params.variable} {params.value}'
        
        netlogo.command(command)
        
        return {
            "status": "success",
            "message": f"Set {params.variable} = {params.value}"
        }
        
    except Exception as e:
        error_msg = f"Error setting global variable: {str(e)}"
        logging.error(error_msg)
        return {"status": "error", "message": error_msg}

@app.post("/set_globals", operation_id="netlogo_set_globals")
async def set_global_variables(params: SetGlobalsParams) -> Dict[str, Any]:
    """Set multiple global variables"""
    try:
        ensure_netlogo_initialized()
        
        results = []
        for variable, value in params.parameters.items():
            try:
                if isinstance(value, str):
                    command = f'set {variable} "{value}"'
                else:
                    command = f'set {variable} {value}'
                
                netlogo.command(command)
                results.append(f"Set {variable} = {value}")
            except Exception as e:
                error_msg = f"Error setting {variable}: {str(e)}"
                results.append(error_msg)
                logging.error(error_msg)
        
        return {
            "status": "success",
            "message": "Global variables set",
            "results": results
        }
        
    except Exception as e:
        error_msg = f"Error setting global variables: {str(e)}"
        logging.error(error_msg)
        return {"status": "error", "message": error_msg}

@app.post("/get_patch_data", operation_id="netlogo_get_patch_data")
async def get_patch_data(params: GetPatchDataParams) -> Dict[str, Any]:
    """Get patch data"""
    try:
        ensure_netlogo_initialized()
        
        if not has_pandas:
            return {"status": "error", "message": "pandas not available for patch data operations"}
        
        # Use pynetlogo's patch_report method
        data = {}
        for attribute in params.attributes:
            try:
                patch_data = netlogo.patch_report(attribute)
                data[attribute] = patch_data
            except Exception as e:
                logging.error(f"Error getting patch attribute '{attribute}': {str(e)}")
                data[attribute] = None
        
        # Convert to DataFrame
        df = pd.DataFrame(data)
        
        return {
            "status": "success",
            "data": df.to_dict('records'),
            "attributes": params.attributes,
            "shape": df.shape
        }
        
    except Exception as e:
        error_msg = f"Error getting patch data: {str(e)}"
        logging.error(error_msg)
        return {"status": "error", "message": error_msg}

@app.post("/setup", operation_id="netlogo_setup")
async def setup_model() -> Dict[str, Any]:
    """Setup the NetLogo model"""
    try:
        ensure_netlogo_initialized()
        
        netlogo.command("setup")
        
        return {
            "status": "success",
            "message": "Model setup completed"
        }
        
    except Exception as e:
        error_msg = f"Error setting up model: {str(e)}"
        logging.error(error_msg)
        return {"status": "error", "message": error_msg}

@app.post("/go", operation_id="netlogo_go")
async def run_model(params: RunModelParams) -> Dict[str, Any]:
    """Run the NetLogo model"""
    try:
        ensure_netlogo_initialized()
        
        if params.steps == 1:
            netlogo.command("go")
        else:
            netlogo.repeat_command("go", params.steps)
        
        # Get current tick
        try:
            current_tick = netlogo.report("ticks")
        except:
            current_tick = "unknown"
        
        return {
            "status": "success",
            "message": f"Model ran for {params.steps} step(s)",
            "steps": params.steps,
            "current_tick": current_tick
        }
        
    except Exception as e:
        error_msg = f"Error running model: {str(e)}"
        logging.error(error_msg)
        return {"status": "error", "message": error_msg}

@app.post("/reset", operation_id="netlogo_reset")
async def reset_model() -> Dict[str, Any]:
    """Reset the NetLogo model"""
    try:
        ensure_netlogo_initialized()
        
        netlogo.command("clear-all")
        
        return {
            "status": "success",
            "message": "Model reset completed"
        }
        
    except Exception as e:
        error_msg = f"Error resetting model: {str(e)}"
        logging.error(error_msg)
        return {"status": "error", "message": error_msg}

@app.get("/status", operation_id="netlogo_get_status")
async def get_model_status() -> Dict[str, Any]:
    """Get NetLogo model status"""
    try:
        if not netlogo_initialized or not netlogo_available:
            return {
                "status": "success",
                "netlogo_initialized": False,
                "message": "NetLogo not initialized"
            }
        
        # Get basic status information
        try:
            ticks = netlogo.report("ticks")
        except:
            ticks = "unknown"
        
        try:
            turtle_count = netlogo.report("count turtles")
        except:
            turtle_count = "unknown"
        
        try:
            patch_count = netlogo.report("count patches")
        except:
            patch_count = "unknown"
        
        return {
            "status": "success",
            "netlogo_initialized": True,
            "netlogo_home": NETLOGO_HOME,
            "ticks": ticks,
            "turtle_count": turtle_count,
            "patch_count": patch_count
        }
        
    except Exception as e:
        error_msg = f"Error getting model status: {str(e)}"
        logging.error(error_msg)
        return {"status": "error", "message": error_msg}

@app.post("/close", operation_id="netlogo_close")
async def close_netlogo() -> Dict[str, Any]:
    """Close NetLogo connection"""
    try:
        global netlogo_available, netlogo, netlogo_initialized
        
        if netlogo is not None:
            netlogo.kill_workspace()
            netlogo = None
        
        netlogo_available = False
        netlogo_initialized = False
        
        return {
            "status": "success",
            "message": "NetLogo connection closed"
        }
        
    except Exception as e:
        error_msg = f"Error closing NetLogo: {str(e)}"
        logging.error(error_msg)
        return {"status": "error", "message": error_msg}

# Legacy VS Code Extension Support
@app.post("/v1/tools")
async def call_tool(request: ToolRequest) -> ToolResponse:
    """Handle legacy tool requests"""
    try:
        tool_name = request.tool
        params = request.parameters
        
        logging.info(f"Legacy tool request: {tool_name}")
        
        # Map tool names to endpoints
        if tool_name == "netlogo_load_model":
            result = await load_model(LoadModelParams(**params))
        elif tool_name == "netlogo_command":
            result = await execute_command(ExecuteCommandParams(**params))
        elif tool_name == "netlogo_report":
            result = await get_report(ReportParams(**params))
        elif tool_name == "netlogo_setup":
            result = await setup_model()
        elif tool_name == "netlogo_go":
            result = await run_model(RunModelParams(**params))
        elif tool_name == "netlogo_get_status":
            result = await get_model_status()
        else:
            return ToolResponse(
                status="error",
                message=f"Unknown tool: {tool_name}"
            )
        
        return ToolResponse(
            status=result.get("status", "success"),
            result=json.dumps(result, indent=2) if result.get("status") == "success" else None,
            message=result.get("message", "")
        )
        
    except Exception as e:
        logging.error(f"Error handling tool request: {str(e)}")
        return ToolResponse(
            status="error",
            message=f"Server error: {str(e)}"
        )

@app.get("/health")
async def health_check():
    """Health check endpoint"""
    return {
        "status": "ok",
        "service": SERVER_NAME,
        "version": SERVER_VERSION,
        "netlogo_available": netlogo_available,
        "netlogo_initialized": netlogo_initialized,
        "netlogo_home": NETLOGO_HOME
    }

def main():
    """Main function to set up and run the server"""
    try:
        parser = argparse.ArgumentParser(description='NetLogo MCP Server')
        parser.add_argument('--netlogo-home', type=str, help='Path to NetLogo installation')
        parser.add_argument('--port', type=int, default=4001, help='Port to run MCP server on')
        parser.add_argument('--host', type=str, default='localhost', help='Host to bind the server to')
        parser.add_argument('--log-level', type=str, choices=['DEBUG', 'INFO', 'WARNING', 'ERROR'], 
                          default='INFO', help='Logging level')
        parser.add_argument('--jvm-memory', type=str, default='1024m', help='JVM memory allocation')
        parser.add_argument('--force-port', action='store_true', help='Force port usage')
        parser.add_argument('--log-file', type=str, help='Log file path')
        parser.add_argument('--gui', action='store_true', default=True, help='Enable NetLogo GUI (default: True)')
        parser.add_argument('--no-gui', action='store_true', help='Disable NetLogo GUI (headless mode)')
        
        # Handle module execution
        if is_running_as_module:
            args_to_parse = sys.argv[1:]
        else:
            args_to_parse = sys.argv[1:]
        
        args = parser.parse_args(args_to_parse)
        
        # Configure logging
        log_level = getattr(logging, args.log_level)
        logging.getLogger().setLevel(log_level)
        
        if args.log_file:
            file_handler = logging.FileHandler(args.log_file)
            file_handler.setFormatter(logging.Formatter('%(asctime)s - %(name)s - %(levelname)s - %(message)s'))
            logging.getLogger().addHandler(file_handler)
        
        # Set NetLogo home
        global NETLOGO_HOME
        if args.netlogo_home:
            NETLOGO_HOME = args.netlogo_home
        
        # Determine GUI mode
        gui_mode = True  # Default to GUI mode
        if args.no_gui:
            gui_mode = False
            logging.info("NetLogo will run in headless mode (no GUI)")
        else:
            logging.info("NetLogo will run with GUI enabled")
        
        # Initialize NetLogo (non-blocking)
        try:
            if initialize_netlogo(NETLOGO_HOME, args.jvm_memory, gui_mode):
                logging.info("NetLogo initialized successfully")
            else:
                logging.warning("NetLogo initialization failed - server will start without NetLogo functionality")
        except Exception as e:
            logging.warning(f"NetLogo initialization error: {e} - server will start without NetLogo functionality")
            global netlogo_available
            netlogo_available = False
        
        # Create and mount MCP server
        mcp = FastApiMCP(
            app,
            name=SERVER_NAME,
            description="NetLogo MCP Server - Exposes NetLogo functionality to AI models via MCP protocol"
        )
        mcp.mount()
        
        # Start server
        logging.info(f"Starting NetLogo MCP Server on {args.host}:{args.port}")
        print(f"INITIALIZATION SUCCESS: NetLogo MCP Server starting on {args.host}:{args.port}")
        print(f"NetLogo available: {netlogo_available}")
        print(f"NetLogo home: {NETLOGO_HOME}")
        print(f"MCP endpoint: http://{args.host}:{args.port}/mcp")
        print(f"Health check: http://{args.host}:{args.port}/health")
        
        if netlogo_available:
            print("Ready for Cursor Agent integration!")
        else:
            print("WARNING: NetLogo not available - some functionality may be limited")
        
        import uvicorn
        uvicorn.run(
            app,
            host=args.host,
            port=args.port,
            log_level="warning",
            access_log=False
        )
        
    except Exception as e:
        logging.error(f"Error in main function: {str(e)}")
        traceback.print_exc()
        sys.exit(1)

if __name__ == "__main__":
    main()
