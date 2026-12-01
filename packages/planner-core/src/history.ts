/** Undo/redo by snapshots. Pure: every function returns a new History. */
export interface History<T> {
  past: T[];
  present: T;
  future: T[];
}

export const MAX_UNDO = 100;

export const createHistory = <T>(present: T): History<T> => ({ past: [], present, future: [] });

/** Record a new state (clears redo). Same object as now = no step. */
export function push<T>(h: History<T>, next: T): History<T> {
  if (next === h.present) return h;
  return { past: [...h.past, h.present].slice(-MAX_UNDO), present: next, future: [] };
}

/** Change the present without making an undo step (e.g. while dragging). */
export const replace = <T>(h: History<T>, next: T): History<T> => ({ ...h, present: next });

export function undo<T>(h: History<T>): History<T> {
  const prev = h.past[h.past.length - 1];
  if (prev === undefined) return h;
  return { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future] };
}

export function redo<T>(h: History<T>): History<T> {
  const [next, ...rest] = h.future;
  if (next === undefined) return h;
  return { past: [...h.past, h.present].slice(-MAX_UNDO), present: next, future: rest };
}

export const canUndo = (h: History<unknown>) => h.past.length > 0;
export const canRedo = (h: History<unknown>) => h.future.length > 0;
