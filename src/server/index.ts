import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { RESOURCE_URI_META_KEY } from '@modelcontextprotocol/ext-apps';
import express from 'express';
import { readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_FILE = join(__dirname, '../../data/tasks.json');
const UI_RESOURCE_URI = 'mcp://task-viewer/ui';

interface Task {
  id: string;
  title: string;
  completed: boolean;
  createdAt: string;
}

interface TaskData {
  tasks: Task[];
}

function loadTasks(): Task[] {
  try {
    const data = readFileSync(DATA_FILE, 'utf-8');
    return (JSON.parse(data) as TaskData).tasks;
  } catch {
    return [];
  }
}

function saveTasks(tasks: Task[]): void {
  writeFileSync(DATA_FILE, JSON.stringify({ tasks }, null, 2));
}

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).substr(2);
}

const server = new McpServer({
  name: 'task-viewer',
  version: '1.0.0',
});

// Register the UI resource
server.resource(
  'task-viewer-ui',
  UI_RESOURCE_URI,
  { mimeType: 'text/html' },
  async () => ({
    contents: [
      {
        uri: UI_RESOURCE_URI,
        mimeType: 'text/html',
        text: `<!DOCTYPE html>
<html>
<head>
  <title>Task Viewer</title>
</head>
<body>
  <div id="app">Loading...</div>
  <script type="module" src="http://localhost:3002/app.ts"></script>
</body>
</html>`,
      },
    ],
  })
);

// Tool: list-tasks
server.tool(
  'list-tasks',
  'List all tasks',
  {},
  async () => {
    const tasks = loadTasks();
    return {
      content: [{ type: 'text', text: JSON.stringify(tasks) }],
      _meta: { [RESOURCE_URI_META_KEY]: UI_RESOURCE_URI },
    };
  }
);

// Tool: add-task
server.tool(
  'add-task',
  'Add a new task',
  {
    title: { type: 'string', description: 'Task title' },
  },
  async ({ title }: { title: string }) => {
    const tasks = loadTasks();
    const newTask: Task = {
      id: generateId(),
      title,
      completed: false,
      createdAt: new Date().toISOString(),
    };
    tasks.push(newTask);
    saveTasks(tasks);
    return {
      content: [{ type: 'text', text: JSON.stringify(newTask) }],
      _meta: { [RESOURCE_URI_META_KEY]: UI_RESOURCE_URI },
    };
  }
);

// Tool: toggle-task
server.tool(
  'toggle-task',
  'Toggle task completion status',
  {
    id: { type: 'string', description: 'Task ID' },
  },
  async ({ id }: { id: string }) => {
    const tasks = loadTasks();
    const task = tasks.find((t) => t.id === id);
    if (!task) {
      return {
        content: [{ type: 'text', text: JSON.stringify({ error: 'Task not found' }) }],
        isError: true,
      };
    }
    task.completed = !task.completed;
    saveTasks(tasks);
    return {
      content: [{ type: 'text', text: JSON.stringify(task) }],
      _meta: { [RESOURCE_URI_META_KEY]: UI_RESOURCE_URI },
    };
  }
);

// Tool: filter-tasks
server.tool(
  'filter-tasks',
  'Filter tasks by status or search term',
  {
    status: {
      type: 'string',
      description: 'Filter by status: all, completed, pending',
      enum: ['all', 'completed', 'pending'],
    },
    search: {
      type: 'string',
      description: 'Search term to filter by title',
    },
  },
  async ({ status = 'all', search = '' }: { status?: string; search?: string }) => {
    let tasks = loadTasks();

    if (status === 'completed') {
      tasks = tasks.filter((t) => t.completed);
    } else if (status === 'pending') {
      tasks = tasks.filter((t) => !t.completed);
    }

    if (search) {
      const searchLower = search.toLowerCase();
      tasks = tasks.filter((t) => t.title.toLowerCase().includes(searchLower));
    }

    return {
      content: [{ type: 'text', text: JSON.stringify(tasks) }],
      _meta: { [RESOURCE_URI_META_KEY]: UI_RESOURCE_URI },
    };
  }
);

// Tool: delete-task
server.tool(
  'delete-task',
  'Delete a task',
  {
    id: { type: 'string', description: 'Task ID' },
  },
  async ({ id }: { id: string }) => {
    const tasks = loadTasks();
    const index = tasks.findIndex((t) => t.id === id);
    if (index === -1) {
      return {
        content: [{ type: 'text', text: JSON.stringify({ error: 'Task not found' }) }],
        isError: true,
      };
    }
    const deleted = tasks.splice(index, 1)[0];
    saveTasks(tasks);
    return {
      content: [{ type: 'text', text: JSON.stringify(deleted) }],
      _meta: { [RESOURCE_URI_META_KEY]: UI_RESOURCE_URI },
    };
  }
);

// Express server with SSE transport
const app = express();
app.use(express.json());

// CORS for local development
app.use((_req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  next();
});

const transports = new Map<string, SSEServerTransport>();

app.get('/mcp', async (req, res) => {
  const transport = new SSEServerTransport('/mcp/message', res);
  const sessionId = generateId();
  transports.set(sessionId, transport);

  res.on('close', () => {
    transports.delete(sessionId);
  });

  await server.connect(transport);
});

app.post('/mcp/message', async (req, res) => {
  // Handle incoming messages - the transport handles this automatically
  res.status(200).send('OK');
});

// Handle OPTIONS for CORS preflight
app.options('/api/tools/:toolName', (req, res) => {
  res.status(200).end();
});

// HTTP API for tool calls (used by browser-based host)
app.post('/api/tools/:toolName', async (req, res) => {
  const { toolName } = req.params;
  const args = req.body || {};

  try {
    let result;
    switch (toolName) {
      case 'list-tasks': {
        const tasks = loadTasks();
        result = { content: [{ type: 'text', text: JSON.stringify(tasks) }] };
        break;
      }
      case 'add-task': {
        const tasks = loadTasks();
        const newTask: Task = {
          id: generateId(),
          title: args.title,
          completed: false,
          createdAt: new Date().toISOString(),
        };
        tasks.push(newTask);
        saveTasks(tasks);
        result = { content: [{ type: 'text', text: JSON.stringify(newTask) }] };
        break;
      }
      case 'toggle-task': {
        const tasks = loadTasks();
        const task = tasks.find((t) => t.id === args.id);
        if (!task) {
          result = { content: [{ type: 'text', text: JSON.stringify({ error: 'Task not found' }) }], isError: true };
        } else {
          task.completed = !task.completed;
          saveTasks(tasks);
          result = { content: [{ type: 'text', text: JSON.stringify(task) }] };
        }
        break;
      }
      case 'filter-tasks': {
        let tasks = loadTasks();
        const status = args.status || 'all';
        const search = args.search || '';

        if (status === 'completed') {
          tasks = tasks.filter((t) => t.completed);
        } else if (status === 'pending') {
          tasks = tasks.filter((t) => !t.completed);
        }

        if (search) {
          const searchLower = search.toLowerCase();
          tasks = tasks.filter((t) => t.title.toLowerCase().includes(searchLower));
        }

        result = { content: [{ type: 'text', text: JSON.stringify(tasks) }] };
        break;
      }
      case 'delete-task': {
        const tasks = loadTasks();
        const index = tasks.findIndex((t) => t.id === args.id);
        if (index === -1) {
          result = { content: [{ type: 'text', text: JSON.stringify({ error: 'Task not found' }) }], isError: true };
        } else {
          const deleted = tasks.splice(index, 1)[0];
          saveTasks(tasks);
          result = { content: [{ type: 'text', text: JSON.stringify(deleted) }] };
        }
        break;
      }
      default:
        res.status(404).json({ error: `Unknown tool: ${toolName}` });
        return;
    }
    res.json(result);
  } catch (error) {
    console.error(`Error in tool ${toolName}:`, error);
    res.status(500).json({ error: String(error) });
  }
});

const PORT = 3001;
app.listen(PORT, () => {
  console.log(`MCP Server running at http://localhost:${PORT}/mcp`);
  console.log('Available tools: list-tasks, add-task, toggle-task, filter-tasks, delete-task');
});
