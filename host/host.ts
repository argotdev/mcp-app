// Simple host that directly handles postMessage communication with the App
// This bypasses AppBridge complexity for the PoC

const statusDot = document.getElementById('statusDot')!;
const statusText = document.getElementById('statusText')!;
const logContent = document.getElementById('logContent')!;
const appFrame = document.getElementById('appFrame') as HTMLIFrameElement;

function addLog(type: 'request' | 'response' | 'error' | 'info', data: unknown): void {
  const emptyLog = logContent.querySelector('.empty-log');
  if (emptyLog) emptyLog.remove();

  const entry = document.createElement('div');
  entry.className = `log-entry ${type}`;
  const time = new Date().toLocaleTimeString();
  const typeLabel = type.charAt(0).toUpperCase() + type.slice(1);
  const dataStr = typeof data === 'string' ? data : JSON.stringify(data, null, 2);

  entry.innerHTML = `
    <div class="log-time">${time}</div>
    <div class="log-type">${typeLabel}</div>
    <div class="log-data">${escapeHtml(dataStr)}</div>
  `;
  logContent.insertBefore(entry, logContent.firstChild);
  while (logContent.children.length > 50) {
    logContent.removeChild(logContent.lastChild!);
  }
}

function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function setStatus(connected: boolean, message?: string): void {
  statusDot.classList.toggle('connected', connected);
  statusText.textContent = message || (connected ? 'Connected' : 'Disconnected');
}

// Call the MCP server's HTTP API
async function callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  const response = await fetch(`http://localhost:3001/api/tools/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  return response.json();
}

// Handle messages from the iframe
async function handleMessage(event: MessageEvent): Promise<void> {
  // Only handle messages from our iframe
  if (event.source !== appFrame.contentWindow) return;

  const message = event.data;
  if (!message || typeof message !== 'object') return;

  // Handle JSON-RPC style messages from the App
  if (message.jsonrpc === '2.0') {
    addLog('request', { method: message.method, params: message.params });

    try {
      let result: unknown;

      switch (message.method) {
        case 'ui/initialize':
          // Respond to initialization - match the protocol version from the app
          result = {
            protocolVersion: message.params?.protocolVersion || '2025-11-21',
            hostCapabilities: {
              serverTools: {},
              logging: {},
            },
            hostInfo: {
              name: 'TaskViewerHost',
              version: '1.0.0',
            },
            hostContext: {},
          };
          setStatus(true, 'Connected');
          break;

        case 'tools/call':
          // Proxy tool calls to MCP server
          const toolResult = await callTool(
            message.params.name,
            message.params.arguments || {}
          );
          result = toolResult;
          break;

        case 'ping':
          result = {};
          break;

        default:
          addLog('info', `Unhandled method: ${message.method}`);
          result = {};
      }

      // Send response back to iframe
      const response = {
        jsonrpc: '2.0',
        id: message.id,
        result,
      };
      addLog('response', result);
      appFrame.contentWindow?.postMessage(response, '*');

    } catch (error) {
      const errorResponse = {
        jsonrpc: '2.0',
        id: message.id,
        error: {
          code: -32000,
          message: String(error),
        },
      };
      addLog('error', String(error));
      appFrame.contentWindow?.postMessage(errorResponse, '*');
    }
  } else if (message.method) {
    // Handle notifications (no id)
    addLog('info', { notification: message.method, params: message.params });
  }
}

// Initialize
function init(): void {
  setStatus(false, 'Waiting for app...');
  addLog('info', 'Host starting, listening for messages...');

  // Listen for messages from iframe
  window.addEventListener('message', handleMessage);

  // When iframe loads, it will send ui/initialize
  appFrame.onload = () => {
    addLog('info', 'Iframe loaded');
  };
}

init();
