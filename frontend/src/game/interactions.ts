// Reusable data-driven cultural interaction components for Kathmandu streets.
// Avoids duplicating NPC/stall/temple logic inside BasantapurWorld.tsx.

export type InteractionKind =
  | 'tea'
  | 'food_momo'
  | 'food_panipuri'
  | 'temple'
  | 'prayer_wheel'
  | 'butter_lamp'
  | 'bench'
  | 'viewpoint'
  | 'mount'
  | 'npc';

export type InteractionPrompt = {
  id?: string;
  label: string;
  kind: InteractionKind;
  costNpr?: number;
  xpGain?: number;
};

export type StreetNpcDef = {
  id: string;
  name: string;
  role: string;
  offsetX: number;
  offsetZ: number;
  lines: string[];
};

export const DURBAR_NPCS: readonly StreetNpcDef[] = [
  {
    id: 'asha',
    name: 'Asha',
    role: 'Kirāna shopkeeper',
    offsetX: -3.4,
    offsetZ: -11.4,
    lines: [
      'Namaste! 🙏 I sell tea, rice, and a little bit of every story in Asan.',
      'The old lanes are busy today. Take the wider road if you are riding to Pashupatinath.',
      'Have a safe journey, and keep your helmet on!',
    ],
  },
  {
    id: 'maya',
    name: 'Maya',
    role: 'Vegetable vendor',
    offsetX: -15.2,
    offsetZ: -6.6,
    lines: [
      'Namaste! Fresh vegetables from Bhaktapur today, brother or sister!',
      'Durbar Square is peaceful early in the morning, before the crowds arrive.',
      'Thank you—stop by for hot chiya when the sun drops low.',
    ],
  },
  {
    id: 'laxmi',
    name: 'Laxmi',
    role: 'Market visitor',
    offsetX: 12.8,
    offsetZ: -6.7,
    lines: [
      'Namaste! 🙏 Are you exploring the valley by bike or car?',
      'Stop by the prayer wheels and light a butter lamp for a safe ride.',
      'Enjoy Kathmandu!',
    ],
  },
];

export const DURBAR_CULTURAL_SPOTS: ReadonlyArray<{
  id: string;
  kind: InteractionKind;
  label: string;
  offsetX: number;
  offsetZ: number;
  radius: number;
  costNpr: number;
  xpGain: number;
  toast: string;
}> = [
  {
    id: 'momo-stall',
    kind: 'food_momo',
    label: 'Eat steamed momo · NPR 120',
    offsetX: -6.8,
    offsetZ: -9.5,
    radius: 4.5,
    costNpr: 120,
    xpGain: 20,
    toast: 'Hot plate of buff/veg momo with achar! (+20 XP)',
  },
  {
    id: 'panipuri-cart',
    kind: 'food_panipuri',
    label: 'Buy pani puri & chatpate · NPR 60',
    offsetX: 7.4,
    offsetZ: -8.2,
    radius: 4.5,
    costNpr: 60,
    xpGain: 15,
    toast: 'Spicy pani puri & crunchy chatpate! (+15 XP)',
  },
  {
    id: 'prayer-wheels',
    kind: 'prayer_wheel',
    label: 'Turn prayer wheels',
    offsetX: -11.5,
    offsetZ: 2.5,
    radius: 5.5,
    costNpr: 0,
    xpGain: 20,
    toast: 'Om Mani Padme Hum · Prayer wheels turning (+20 XP)',
  },
  {
    id: 'butter-lamps',
    kind: 'butter_lamp',
    label: 'Light butter lamp · NPR 20',
    offsetX: 4.2,
    offsetZ: -14.8,
    radius: 5.5,
    costNpr: 20,
    xpGain: 25,
    toast: 'You lit a warm brass butter lamp (+25 XP)',
  },
  {
    id: 'pati-bench',
    kind: 'bench',
    label: 'Sit on pati steps',
    offsetX: 9.8,
    offsetZ: 1.8,
    radius: 4.2,
    costNpr: 0,
    xpGain: 10,
    toast: 'Resting on the carved Newari pati steps (+10 XP)',
  },
];
