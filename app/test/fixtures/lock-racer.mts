// Child process for studio-lock.test.mts: waits for a shared start time, then tries to take the project lock once.
// Prints WON (and holds the lock for HOLD_MS so the other racers see it) or LOCKED.
import { withStudioLock } from '../../server/studio';

const dir = process.argv[2];
const start = Number(process.env.RACE_AT);
const hold = Number(process.env.HOLD_MS ?? 2500);
while (Date.now() < start) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
try {
	withStudioLock(dir, () => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, hold); });
	console.log('WON');
} catch (error) {
	console.log(/locked by another edit/.test(String(error)) ? 'LOCKED' : 'ERROR ' + String(error));
}
