// The worker threads load this file too; only the first thread starts the program.
import { isMainThread } from 'node:worker_threads';
if (isMainThread) await Module({ arguments: process.argv.slice(2) });
