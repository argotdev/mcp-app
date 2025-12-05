import { App, PostMessageTransport } from '@modelcontextprotocol/ext-apps';

interface Task {
  id: string;
  title: string;
  completed: boolean;
  createdAt: string;
}

// Initialize the MCP App with proper constructor signature
const app = new App(
  { name: 'TaskViewer', version: '1.0.0' },
  {} // capabilities
);

// DOM elements
const taskListEl = document.getElementById('taskList')!;
const searchInput = document.getElementById('searchInput') as HTMLInputElement;
const filterSelect = document.getElementById('filterSelect') as HTMLSelectElement;
const addForm = document.getElementById('addForm') as HTMLFormElement;
const newTaskInput = document.getElementById('newTaskInput') as HTMLInputElement;
const addBtn = document.getElementById('addBtn') as HTMLButtonElement;
const statsEl = document.getElementById('stats')!;

let allTasks: Task[] = [];

// Render tasks to DOM
function renderTasks(tasks: Task[]): void {
  if (tasks.length === 0) {
    taskListEl.innerHTML = '<div class="empty-state">No tasks found</div>';
    return;
  }

  taskListEl.innerHTML = tasks
    .map(
      (task) => `
    <div class="task-item" data-id="${task.id}">
      <div class="task-checkbox ${task.completed ? 'completed' : ''}" data-action="toggle"></div>
      <span class="task-title ${task.completed ? 'completed' : ''}">${escapeHtml(task.title)}</span>
      <button class="task-delete" data-action="delete" title="Delete task">×</button>
    </div>
  `
    )
    .join('');
}

// Update stats display
function updateStats(tasks: Task[]): void {
  const total = tasks.length;
  const completed = tasks.filter((t) => t.completed).length;
  const pending = total - completed;
  statsEl.textContent = `${total} tasks · ${completed} completed · ${pending} pending`;
}

// Escape HTML to prevent XSS
function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Load and display tasks
async function loadTasks(): Promise<void> {
  try {
    const result = await app.callServerTool({ name: 'list-tasks', arguments: {} });
    const content = result.content[0];
    if (content.type === 'text') {
      allTasks = JSON.parse(content.text);
      applyFilters();
    }
  } catch (error) {
    console.error('Failed to load tasks:', error);
    taskListEl.innerHTML = '<div class="empty-state">Failed to load tasks</div>';
  }
}

// Apply search and filter
async function applyFilters(): Promise<void> {
  const search = searchInput.value.trim();
  const status = filterSelect.value;

  if (!search && status === 'all') {
    renderTasks(allTasks);
    updateStats(allTasks);
    return;
  }

  try {
    const result = await app.callServerTool({ name: 'filter-tasks', arguments: { status, search } });
    const content = result.content[0];
    if (content.type === 'text') {
      const filteredTasks = JSON.parse(content.text);
      renderTasks(filteredTasks);
      updateStats(filteredTasks);
    }
  } catch (error) {
    console.error('Failed to filter tasks:', error);
  }
}

// Add new task
async function addTask(title: string): Promise<void> {
  if (!title.trim()) return;

  addBtn.disabled = true;
  try {
    await app.callServerTool({ name: 'add-task', arguments: { title: title.trim() } });
    newTaskInput.value = '';
    await loadTasks();
  } catch (error) {
    console.error('Failed to add task:', error);
  } finally {
    addBtn.disabled = false;
  }
}

// Toggle task completion
async function toggleTask(id: string): Promise<void> {
  try {
    await app.callServerTool({ name: 'toggle-task', arguments: { id } });
    await loadTasks();
  } catch (error) {
    console.error('Failed to toggle task:', error);
  }
}

// Delete task
async function deleteTask(id: string): Promise<void> {
  try {
    await app.callServerTool({ name: 'delete-task', arguments: { id } });
    await loadTasks();
  } catch (error) {
    console.error('Failed to delete task:', error);
  }
}

// Event listeners
searchInput.addEventListener('input', () => {
  applyFilters();
});

filterSelect.addEventListener('change', () => {
  applyFilters();
});

addForm.addEventListener('submit', (e) => {
  e.preventDefault();
  addTask(newTaskInput.value);
});

taskListEl.addEventListener('click', (e) => {
  const target = e.target as HTMLElement;
  const action = target.dataset.action;
  const taskItem = target.closest('.task-item') as HTMLElement;

  if (!taskItem) return;

  const taskId = taskItem.dataset.id!;

  if (action === 'toggle') {
    toggleTask(taskId);
  } else if (action === 'delete') {
    deleteTask(taskId);
  }
});

// Connect to host
const transport = new PostMessageTransport(window.parent);
app.connect(transport).then(() => {
  console.log('MCP App connected');
  loadTasks();
}).catch((error) => {
  console.error('Failed to connect:', error);
  taskListEl.innerHTML = '<div class="empty-state">Failed to connect to host</div>';
});
