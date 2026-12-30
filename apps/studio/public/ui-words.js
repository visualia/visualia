// Every word on the workbench (/ui), and the models it shows. When a list is chosen, its words
// move to each app's text.json. Sizes: visualia-pool worker/src/models.js and public/text.json.

export const words = {
  heads: { work: 'Work', model: 'Model', download: 'Download', memory: 'Memory', graphics: 'Graphics memory', where: 'Runs', energy: 'Energy', state: 'State' },
  states: {
    ready: 'Ready', get: 'Not downloaded', wait: 'Not downloaded', busy: 'Downloading', failed: 'Download stopped', use: 'Working now',
    memory: 'Needs {need} GB of memory', graphics: 'Needs {need} GB of graphics memory', disk: 'Needs {need} GB of free disk space', ollama: 'Needs a newer Ollama',
    online: '{n} online', alone: '1 online', none: 'None online', paid: 'Ready',
  },
  why: {
    memory: 'This computer has {have} GB.',
    graphics: 'This computer has {have} GB.',
    disk: 'This computer has {have} GB.',
    ollama: 'Update it, then check again.',
    failed: 'The connection was lost.',
  },
  actions: { get: 'Get', stop: 'Stop', remove: 'Remove' },
  work: { 'work-stop': 'Stop', 'work-stopping': 'Stopping', 'work-stopped': 'Stopped', 'work-late': 'Longer than usual', 'work-percent': '{percent}%', 'work-seconds': '{s} s' },
  where: { app: 'In the Pool app', browser: 'In a web browser', both: 'In the Pool app or a web browser', paid: 'At a paid service' },
};

export const app = [
  { id: 'qwen35', work: 'Chat', name: 'Qwen 3.5 9B', line: 'For chat and small changes to web pages.', gb: 7.6, need: 16 },
  { id: 'gemma', work: 'Chat', name: 'Gemma 4 26B', line: 'Makes web pages. The largest model here.', gb: 16.1, need: 32 },
  { id: 'clef', work: 'Decide', name: 'Clef-flash', line: 'Answers yes or no, or picks from a list, and says how sure it is.', gb: 7, need: 16 },
  { id: 'general', work: 'Make a picture larger', name: 'Real-ESRGAN general', line: 'Four times larger, quickly.', gb: 0.005, need: 8 },
  { id: 'plus', work: 'Make a picture larger', name: 'Real-ESRGAN x4plus', line: 'Four times larger, with more detail. Slower.', gb: 0.067, need: 8 },
  { id: 'birefnet', work: 'Remove the background', name: 'BiRefNet-lite', line: 'Keeps the main thing in the picture.', gb: 0.224, need: 16 },
  { id: 'chillout', work: 'Make a picture', name: 'ChilloutMix', line: 'Pictures up to 512 pixels wide. A community model from 2023.', gb: 2.1, need: 16 },
];

export const tab = [
  { id: 't15', work: 'Chat', name: 'Qwen 2.5 1.5B', line: 'Runs on most computers. Short answers.', gb: 0.87, vram: 1.6 },
  { id: 't4', work: 'Chat', name: 'Qwen 3 4B', line: 'Better answers, also in Estonian.', gb: 2.3, vram: 3.4 },
  { id: 't9', work: 'Chat', name: 'Qwen 3.5 9B', line: 'The best answers in a tab, but slower.', gb: 5, vram: 6.4 },
];

export const tabExtras = [
  { id: 'x1', work: 'Make a picture larger', name: 'Real-ESRGAN general', line: 'Four times larger.', gb: 0.005 },
  { id: 'x2', work: 'Depth map', name: 'Depth Anything V2 small', line: 'Near parts light, far parts dark.', gb: 0.027 },
];

export const task = [
  { id: 'k1', work: 'Chat', name: 'Qwen 3.5 9B', line: 'For chat and small changes to web pages.', where: 'both', pool: 2, energy: '0.051 Wh' },
  { id: 'k2', work: 'Chat', name: 'Gemma 4 26B', line: 'Makes web pages.', where: 'app', pool: 1 },
  { id: 'k3', work: 'Chat', name: 'Qwen 3 4B', line: 'For short work.', where: 'browser', pool: 0 },
  { id: 'k4', work: 'Chat', name: 'DeepSeek V4.1 Flash', line: '', where: 'paid' },
  { id: 'k5', work: 'Chat', name: 'Gemini 3.8 Flash', line: 'The answer comes all at once.', where: 'paid' },
  { id: 'k6', work: 'Chat', name: 'Claude Sonnet 5.5', line: 'The answer comes all at once.', where: 'paid' },
];

// Every state a row can be in, fixed, on a computer with 16 GB of memory and 12 GB of free disk.
export const cases = [
  ['Downloaded, can be used', { name: 'Qwen 3.5 9B', gb: 7.6, need: 16, fix: 'ready' }],
  ['Can be downloaded', { name: 'Clef-flash', gb: 7, need: 16, fix: 'get' }],
  ['Downloading', { name: 'Clef-flash', gb: 7, need: 16, fix: 'busy', percent: 42 }],
  ['Waits for another download', { name: 'BiRefNet-lite', gb: 0.224, need: 16, fix: 'wait' }],
  ['The download failed', { name: 'Clef-flash', gb: 7, need: 16, fix: 'failed' }],
  ['Doing work, cannot be removed', { name: 'Qwen 3.5 9B', gb: 7.6, need: 16, fix: 'use' }],
  ['The computer is too small', { name: 'Gemma 4 26B', gb: 16.1, need: 32, fix: 'memory' }],
  ['The disk is too full', { name: 'Clef-flash', gb: 7, need: 16, fix: 'disk' }],
  ['Another program is too old', { name: 'Clef-flash', gb: 7, need: 16, fix: 'ollama' }],
  ['A long name and no size', { name: 'Nemotron Labs Cascade 3 30B A3B Instruct', need: 16, fix: 'get' }],
];

// [what it shows, the button, its state]
export const work = [
  ['Can be pressed', { label: 'Make larger' }, { state: 'idle' }],
  ['Something is missing first', { label: 'Make larger' }, { state: 'off', note: 'Choose a picture first' }],
  ['Running, progress known', { label: 'Get' }, { state: 'running', percent: 8 }],
  ['The same, later', { label: 'Get' }, { state: 'running', percent: 88 }],
  ['Running, progress not known', { label: 'Make larger' }, { state: 'running', seconds: 6, usual: 8 }],
  ['Takes longer than usual', { label: 'Make larger' }, { state: 'running', seconds: 124, usual: 8 }],
  ['Running, cannot be stopped', { label: 'Make larger' }, { state: 'running', seconds: 6, usual: 8, fixed: true }],
  ['Stop was pressed', { label: 'Make larger' }, { state: 'stopping', seconds: 6, usual: 8 }],
  ['Stopped', { label: 'Make larger' }, { state: 'stopped' }],
  ['Did not work', { label: 'Make larger' }, { state: 'failed', note: 'The computer left the pool. Try again.' }],
  ['No computer could take it', { label: 'Make larger' }, { state: 'failed', note: 'No computer in the pool is free. Try again soon.' }],
  ['Done', { label: 'Make larger' }, { state: 'done', note: 'Done in 9 s' }],
];

// [part, what it is for, rule, example]
export const roles = [
  ['Work', 'What the person wants done.', 'A verb, the same words as on Task. Said once for a group, never again in the row.', 'Make a picture larger'],
  ['Runs', 'What does the work.', 'In the Pool app, in a web browser, or both: the two ways a computer can be in the pool. At a paid service: no computer in the pool. Never “tab”, and never only “in the pool”.', 'In the Pool app or a web browser'],
  ['Name', 'Which model it is.', 'The maker’s own name and size, spelled the same everywhere, without brackets. Never a name we made up.', 'Real-ESRGAN x4plus'],
  ['Line', 'Why pick this one and not the one beside it.', 'One sentence, at most 70 characters. Leave it out if there is nothing to add. Never the work, a size or a state.', 'Four times larger, with more detail. Slower.'],
  ['Download', 'What it takes from the internet and the disk.', 'A number and a unit in its own column, never in a button.', '67 MB'],
  ['Memory', 'How big the computer must be.', 'The memory the whole computer needs. In a browser tab it is graphics memory, and the heading says so.', '16 GB'],
  ['State', 'Can I use it now?', 'A few words, always in the same place. If it can’t be used, say exactly what it needs. Never only a fade.', 'Needs 32 GB of memory'],
  ['Reason', 'What this computer has, or what would help.', 'Only when it can’t be used, under the state. Say only what the row doesn’t say yet.', 'This computer has 16 GB.'],
  ['Action', 'The one thing to do next.', 'One verb. Get is a button and fills while it downloads. Stop and Remove are links. No action, no button.', 'Get'],
];
