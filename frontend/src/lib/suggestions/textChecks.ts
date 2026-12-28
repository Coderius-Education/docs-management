import type { CheckRequest, CheckResponse } from './text.worker';

type Listener = (response: CheckResponse) => void;

let worker: Worker | null | undefined;
let lastId = 0;
const listeners = new Map<number, Listener>();

function connect(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./text.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<CheckResponse>) => listeners.get(data.id)?.(data);
    worker.onerror = () => {
      for (const [id, listener] of listeners) listener({ id, type: 'failed' });
    };
  } catch {
    worker = null;
  }
  return worker;
}

/**
 * Checks style and spelling. The worker stays, so the dictionaries load once
 * per visit. Returns a function that stops listening.
 */
export function checkText(request: Omit<CheckRequest, 'id'>, listener: Listener): () => void {
  const id = ++lastId;
  const target = connect();
  if (!target) {
    listener({ id, type: 'failed' });
    return () => {};
  }
  listeners.set(id, listener);
  target.postMessage({ id, ...request } satisfies CheckRequest);
  return () => listeners.delete(id);
}
