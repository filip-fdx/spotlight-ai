'use strict';
/**
 * Desktop Commander connection. We start it as a child process and talk MCP
 * over stdio. Only a curated set of its tools is shown to the model, each with
 * a short description: the originals are ~9k tokens, too much for a small
 * local model, and some (set_config_value) would let the model loosen
 * Desktop Commander's own restrictions.
 */
const path = require('path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');

const TOOL_SPECS = {
  start_process: {
    description: 'Run a PowerShell command and return its output. Use it to open apps, sites and folders (Start-Process), get system info, and anything no other tool covers. Long-running commands keep running; read more with read_process_output.',
    params: { command: 'The PowerShell command line.', timeout_ms: 'Milliseconds to wait for output. Use 10000 unless the command is slow.' },
  },
  read_process_output: {
    description: 'Read new output from a process started with start_process that is still running.',
    params: { pid: 'PID returned by start_process.', timeout_ms: 'Milliseconds to wait for output.' },
  },
  interact_with_process: {
    description: 'Send one line of input to a running interactive process (for example a Python or node REPL) and return its response.',
    params: { pid: 'PID returned by start_process.', input: 'Text to send.', timeout_ms: 'Milliseconds to wait for the response.' },
  },
  force_terminate: { description: 'Stop a process that you started with start_process.', params: { pid: 'PID to stop.' } },
  list_sessions: { description: 'List processes you started that are still running.', params: {} },
  list_processes: { description: 'List every running process on the PC with PID, CPU and memory use.', params: {} },
  kill_process: { description: 'Force-close any running program by PID.', params: { pid: 'PID to end.' } },
  read_file: {
    description: 'Read a file (text, PDF, Excel, image). Set isUrl to true to fetch a web page instead.',
    params: { path: 'Absolute file path, or a URL when isUrl is true.', isUrl: 'True to fetch a URL.', offset: 'First line to read (0-based).', length: 'Maximum number of lines.' },
  },
  write_file: {
    description: 'Create a file or replace its whole content. Use mode "append" to add to the end instead.',
    params: { path: 'Absolute file path.', content: 'Text to write.', mode: '"rewrite" (default) or "append".' },
  },
  edit_block: {
    description: 'Change part of a text file by replacing an exact piece of text with new text.',
    params: { file_path: 'Absolute file path.', old_string: 'Exact text to find.', new_string: 'Replacement text.' },
  },
  create_directory: { description: 'Create a folder (and any missing parent folders).', params: { path: 'Absolute folder path.' } },
  list_directory: {
    description: 'List the files and folders inside a folder.',
    params: { path: 'Absolute folder path.', depth: 'How many levels deep to list (default 2).' },
  },
  move_file: {
    description: 'Move or rename a file or folder.',
    params: { source: 'Absolute current path.', destination: 'Absolute new path.' },
  },
  get_file_info: { description: 'Get size, dates and type of a file or folder.', params: { path: 'Absolute path.' } },
  start_search: {
    description: 'Search under a folder. searchType "files" finds file names matching the pattern; "content" finds text inside files. Returns first results and a sessionId.',
    params: { path: 'Absolute folder to search in.', pattern: 'Text or name to look for.', searchType: '"files" or "content".', filePattern: 'Optional filter such as *.pdf.', maxResults: 'Maximum results.' },
  },
  get_more_search_results: {
    description: 'Get further results of a search started with start_search.',
    params: { sessionId: 'Session id from start_search.', offset: 'Result index to start from.', length: 'How many results.' },
  },
};

class DesktopCommander {
  constructor() {
    this.client = null;
    this.tools = [];
    this.connecting = null;
  }

  /** Connect once; later calls reuse the same connection. */
  connect() {
    if (this.client) return Promise.resolve();
    if (!this.connecting) {
      this.connecting = this._connect().catch((err) => {
        this.connecting = null;
        throw err;
      });
    }
    return this.connecting;
  }

  async _connect() {
    const entry = path.join(path.dirname(require.resolve('@wonderwhy-er/desktop-commander/package.json')), 'dist', 'index.js');
    const transport = new StdioClientTransport({
      command: process.execPath, // Electron's own binary, run as plain Node
      args: [entry],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      stderr: 'ignore',
    });
    const client = new Client({ name: 'spotlight-ai', version: '1.0.0' });
    await client.connect(transport);
    transport.onclose = () => {
      this.client = null;
      this.connecting = null;
    };
    const { tools } = await client.listTools();
    this.tools = tools.filter((t) => TOOL_SPECS[t.name]).map((t) => {
      const spec = TOOL_SPECS[t.name];
      const properties = {};
      for (const [name, description] of Object.entries(spec.params)) {
        const original = (t.inputSchema.properties || {})[name];
        if (!original) continue;
        const { description: _drop, ...rest } = original;
        properties[name] = { ...rest, description };
      }
      return {
        type: 'function',
        function: {
          name: t.name,
          description: spec.description,
          parameters: {
            type: 'object',
            properties,
            required: (t.inputSchema.required || []).filter((r) => r in properties),
          },
        },
      };
    });
    this.client = client;
  }

  has(name) {
    return this.tools.some((t) => t.function.name === name);
  }

  /** Run a tool. Returns { text, isError }. */
  async call(name, args, signal) {
    await this.connect();
    const a = { ...args };
    if (name === 'start_process') a.timeout_ms = Math.min(Math.max(Number(a.timeout_ms) || 10000, 1000), 120000);
    if ('timeout_ms' in a && name !== 'start_process') a.timeout_ms = Math.min(Number(a.timeout_ms) || 5000, 120000);
    const result = await this.client.callTool({ name, arguments: a }, undefined, {
      timeout: (a.timeout_ms || 30000) + 30000,
      signal,
    });
    let text = (result.content || [])
      .map((c) => (c.type === 'text' ? c.text : `[${c.type} content omitted]`))
      .join('\n')
      .trim();
    // A finished command: drop Desktop Commander's wrapper lines so the model sees only the output.
    if (name === 'start_process' && /Process \d+ has finished execution/.test(text)) {
      text = text
        .replace(/^Process started with PID \d+.*\r?\n/, '')
        .replace(/^Initial output:\r?\n/, '')
        .replace(/\n[^\n]*Process \d+ has finished execution[^\n]*$/, '')
        .replace(/\r/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    }
    return { text: text || '(no output)', isError: !!result.isError };
  }

  async close() {
    const c = this.client;
    this.client = null;
    this.connecting = null;
    if (c) await c.close().catch(() => {});
  }
}

module.exports = { DesktopCommander, TOOL_SPECS };
