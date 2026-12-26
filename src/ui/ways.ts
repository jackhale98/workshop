import { openBench, setUI } from '../app/store';
import { KINDS, suggest } from '../game/design';
import type { Feature } from '../game/jobs';
import type { Upgrade, Where } from '../game/reach';
import { cardFor } from './Bench';
import { presetSection } from './Segments';

/** Where each kind of upgrade is done: the word on its button, and how to get there (with the work it's for, if it's to be designed to suit). */
export const GO: Record<Where, { label: string; to: (u: Upgrade, features: Feature[], jobId?: string) => void }> = {
  restore: { label: 'Restore', to: () => setUI({ modal: null, screen: 'lathe', latheTab: 'restore' }) },
  tooling: { label: 'Make it', to: (u) => openBench({ sec: 'ready', open: cardFor(u.id) }) },
  market: { label: 'Market', to: (u) => { presetSection('market', u.id.startsWith('mic') || ['tele-gauge', 'dti', 'dial-ind', 'thread-wires', 'carbide-rh'].includes(u.id) ? 'tools' : 'kit'); setUI({ modal: null, screen: 'market' }); } },
  project: { label: 'Gear', to: () => setUI({ modal: null, screen: 'lathe', latheTab: 'gear' }) },
  mill: { label: 'Mill', to: () => setUI({ modal: null, screen: 'mill' }) },
  // onto the drawing board, already sized for this job
  design: { label: 'Design it', to: (u, features, jobId = '') => openBench({ sec: 'own', draft: { kind: u.design!, p: suggest(u.design!, features), mat: KINDS[u.design!].mats[0], job: jobId } }) },
};
