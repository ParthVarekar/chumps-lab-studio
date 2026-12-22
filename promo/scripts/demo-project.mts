// Puts the demo recording on a timeline and runs the product's own transcription on it.
import { api, ops, PROJECTS } from './lib.mts';
const dir = `${PROJECTS}/rocket-countdown`;
const { project } = await api('/api/v2/open', { dir, reload: true });
if (!project.sequences[0].videoTracks[0].clips.length) await ops(dir, [{ op: 'place', itemId: 'i1', at: 0, video: 'V1', audio: 'A1' }, { op: 'set_sequence', seq: 'seq1', name: 'Rocket countdown' }], 'Place the recording');
const r = await api('/api/v2/transcribe', { dir });
console.log('transcribe', JSON.stringify(r).slice(0, 200));
