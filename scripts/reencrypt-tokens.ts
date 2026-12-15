// Re-encrypts saved connection tokens with the current TOKEN_ENCRYPTION_KEY.
// After it succeeds, keys listed in TOKEN_ENCRYPTION_PREVIOUS_KEYS are no longer needed.
import { pool, transaction } from '../server/db';
import { reencryptConnections } from '../server/token-rotation';
try {
  const result = await transaction(reencryptConnections);
  console.log(`Token re-encryption complete: ${result.reencrypted} of ${result.total} connection/app record(s) updated; all are on the current key.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Token re-encryption failed.');
  process.exitCode = 1;
} finally { await pool().end(); }
