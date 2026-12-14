import type { BotCollection, BotSpecies } from '../engine/types.ts';
import { orbkin } from './orbkin.ts';
import { toadling } from './toadling.ts';
import { brassbit } from './brassbit.ts';
import { starjar } from './starjar.ts';
import { inkling } from './inkling.ts';
import { geodite } from './geodite.ts';
import { acornel } from './acornel.ts';
import { lanternet } from './lanternet.ts';
import { espressling } from './espressling.ts';
import { bonsaibot } from './bonsaibot.ts';
import { lampy } from './lampy.ts';
import { cloudbeat } from './cloudbeat.ts';
import { matchapot } from './matchapot.ts';
import { keycapling } from './keycapling.ts';
import { tapeling } from './tapeling.ts';
import { sandkin } from './sandkin.ts';

export const BOTS: BotSpecies[] = [
  orbkin,
  toadling,
  brassbit,
  starjar,
  inkling,
  geodite,
  acornel,
  lanternet,
  espressling,
  bonsaibot,
  lampy,
  cloudbeat,
  matchapot,
  keycapling,
  tapeling,
  sandkin,
];

export const COLLECTIONS: { id: BotCollection; label: string; subtitle: string }[] = [
  {
    id: 'figurines',
    label: 'Bot Figurines',
    subtitle: '8 original handcrafted upright mini-spirits (#001–#008)',
  },
  {
    id: 'desk',
    label: 'Cozy Desk',
    subtitle: '8 studio & desk object companions (#009–#016)',
  },
];

export function getBotById(id: string): BotSpecies {
  return BOTS.find((b) => b.id === id) ?? BOTS[0];
}
