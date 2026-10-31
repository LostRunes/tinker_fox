// Node (tests) entry for the sketch and network workers: registers tsx so the TypeScript worker
// named in workerData.entry can load.
import { workerData } from 'node:worker_threads';
import { register } from 'tsx/esm/api';

register();
await import(new URL(workerData.entry, import.meta.url).href);
