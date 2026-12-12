import os from 'node:os';
import path from 'node:path';

/**
 * One preview server per machine, discovered through a single state file in
 * the user's home. Projects do not get their own directories: `preview --live`
 * from any project finds and reuses the same instance, and sessions are named
 * per document so two agents do not overwrite each other.
 *
 * Tests and sandboxes can redirect the state with DENSE_EXPLAIN_STATE_DIR.
 */
export function liveStateRoot() {
  return process.env.DENSE_EXPLAIN_STATE_DIR
    ? path.resolve(process.env.DENSE_EXPLAIN_STATE_DIR)
    : path.join(os.homedir(), '.dense-explain');
}

export function liveStateFile() {
  return path.join(liveStateRoot(), 'server.json');
}
