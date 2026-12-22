import { randomUUID } from 'node:crypto';

// One id for a whole planning run, from the moment the request is opened to
// Save (docs/pa5-contracts.md, E2). The run id becomes the plan id, in agent
// and in manual mode, so criterion 4's times and criterion 3's log lines are
// read with the same id.

export const RUN_MODES = Object.freeze(['agent', 'manual']);

export function createRunRegistry({ runs = new Map(), drafts, events, newId = randomUUID, now = () => Date.now() }) {
  return Object.freeze({
    open(userId, mode, requestRef = null) {
      const run = { id: newId(), userId, mode, requestRef, openedAt: new Date(now()).toISOString() };
      runs.set(run.id, run);
      events.emit('run.opened', { id: run.id, mode, requestRef });
      return structuredClone(run);
    },
    // True when this user opened the run in this mode and no plan uses its id
    // yet. A request that failed may be sent again with the same run id.
    usable(runId, userId, mode) {
      const run = typeof runId === 'string' ? runs.get(runId) : null;
      return Boolean(run && run.userId === userId && run.mode === mode && !drafts.has(runId));
    },
    get(runId) { const run = runs.get(runId); return run ? structuredClone(run) : null; }
  });
}
