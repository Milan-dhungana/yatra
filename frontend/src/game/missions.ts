// Structured mission system across real OSM-verified Kathmandu Valley coordinates.
import type { Coordinates } from './locations';

export type MissionKind =
  | 'food'
  | 'grocery'
  | 'passenger'
  | 'hospital'
  | 'tourist'
  | 'time_trial';

export type MissionPlace = {
  id: string;
  name: string;
  coord: Coordinates;
};

// All coordinates come directly from locations.ts / verified OSM landmarks.
export const MISSION_PLACES: Record<string, MissionPlace> = {
  durbar: { id: 'durbar', name: 'Kathmandu Durbar Square', coord: [85.30843, 27.7041] },
  dharahara: { id: 'dharahara', name: 'Dharahara', coord: [85.31245, 27.70072] },
  sankata: { id: 'sankata', name: 'Sankata Temple', coord: [85.311928, 27.702054] },
  bhagwati: { id: 'bhagwati', name: 'Bhagwati Mandir', coord: [85.309458, 27.703826] },
  ganesh: { id: 'ganesh', name: 'Ganesh Temple Sundhara', coord: [85.312841, 27.702087] },
  thamel: { id: 'thamel', name: 'Thamel Chowk', coord: [85.31138, 27.71434] },
  garden: { id: 'garden', name: 'Garden of Dreams', coord: [85.31483, 27.71411] },
  patan: { id: 'patan', name: 'Patan Durbar Square', coord: [85.32506, 27.6734] },
  swayambhu: { id: 'swayambhu', name: 'Swayambhunath Stupa', coord: [85.29039, 27.71493] },
  pashupatinath: { id: 'pashupatinath', name: 'Pashupatinath Temple', coord: [85.34867, 27.71047] },
  boudhanath: { id: 'boudhanath', name: 'Boudhanath Stupa', coord: [85.362, 27.7215] },
  bhaktapur: { id: 'bhaktapur', name: 'Bhaktapur Durbar Square', coord: [85.4281, 27.67219] },
  kirtipur: { id: 'kirtipur', name: 'Kirtipur Bagh Bhairab', coord: [85.27646, 27.67944] },
};

export type MissionDef = {
  id: string;
  kind: MissionKind;
  title: string;
  item: string;
  from: string;
  to: string;
  rewardNpr: number;
  xp: number;
  timeLimitSec: number;
  description: string;
};

export const MISSION_CATALOG: readonly MissionDef[] = [
  {
    id: 'food-basantapur-dharahara',
    kind: 'food',
    title: 'Hot Momo Run',
    item: 'Steamed momos ×8',
    from: 'durbar',
    to: 'dharahara',
    rewardNpr: 350,
    xp: 80,
    timeLimitSec: 110,
    description: 'Deliver fresh buff/veg momos from Basantapur to Sundhara before they cool.',
  },
  {
    id: 'food-dharahara-sankata',
    kind: 'food',
    title: 'New Road Thukpa',
    item: 'Thukpa noodle soup',
    from: 'dharahara',
    to: 'sankata',
    rewardNpr: 300,
    xp: 70,
    timeLimitSec: 95,
    description: 'Quick alley delivery from Dharahara square to Sankata Temple.',
  },
  {
    id: 'grocery-durbar-thamel',
    kind: 'grocery',
    title: 'Asan Spice & Rice',
    item: 'Spices & Basmati sack',
    from: 'durbar',
    to: 'thamel',
    rewardNpr: 520,
    xp: 110,
    timeLimitSec: 150,
    description: 'Bring fresh groceries from old Kathmandu up to a Thamel guest house.',
  },
  {
    id: 'passenger-thamel-garden',
    kind: 'passenger',
    title: 'Garden Drop-off',
    item: 'Passenger ride',
    from: 'thamel',
    to: 'garden',
    rewardNpr: 420,
    xp: 90,
    timeLimitSec: 120,
    description: 'Drive a traveller smoothly from Thamel Chowk to Garden of Dreams.',
  },
  {
    id: 'hospital-sundhara-patan',
    kind: 'hospital',
    title: 'Urgent Medicine Run',
    item: 'Medical supply parcel',
    from: 'ganesh',
    to: 'patan',
    rewardNpr: 950,
    xp: 180,
    timeLimitSec: 210,
    description: 'Deliver critical clinic supplies across the Bagmati toward Patan.',
  },
  {
    id: 'tourist-durbar-swayambhu',
    kind: 'tourist',
    title: 'Heritage Circuit',
    item: 'Photo tour passenger',
    from: 'durbar',
    to: 'swayambhu',
    rewardNpr: 780,
    xp: 150,
    timeLimitSec: 200,
    description: 'Guide a visitor from Hanuman Dhoka up to the Swayambhunath hilltop.',
  },
  {
    id: 'food-pashupati-boudha',
    kind: 'food',
    title: 'Boudha Tingmo Order',
    item: 'Tibetan tingmo & curry',
    from: 'pashupatinath',
    to: 'boudhanath',
    rewardNpr: 680,
    xp: 130,
    timeLimitSec: 180,
    description: 'Warm monastery lunch run from Pashupatinath to the Boudha Stupa kora.',
  },
  {
    id: 'time-patan-kirtipur',
    kind: 'time_trial',
    title: 'Hilltop Time Trial',
    item: 'Express courier',
    from: 'patan',
    to: 'kirtipur',
    rewardNpr: 1250,
    xp: 220,
    timeLimitSec: 240,
    description: 'Beat the clock from Mangal Bazaar to Bagh Bhairab in Kirtipur.',
  },
  {
    id: 'tourist-boudha-bhaktapur',
    kind: 'tourist',
    title: 'Eastern Valley Tour',
    item: 'Day-trip travellers',
    from: 'boudhanath',
    to: 'bhaktapur',
    rewardNpr: 1500,
    xp: 260,
    timeLimitSec: 320,
    description: 'Scenic ride across the valley from Boudhanath to Bhaktapur Durbar Square.',
  },
];

export const MISSION_KIND_META: Record<MissionKind, { label: string; icon: string; color: string }> = {
  food: { label: 'Food Delivery', icon: '🍜', color: '#e87d3a' },
  grocery: { label: 'Grocery Run', icon: '🧺', color: '#58a363' },
  passenger: { label: 'Passenger', icon: '🚕', color: '#e8be3a' },
  hospital: { label: 'Medical Express', icon: '✚', color: '#dc4f43' },
  tourist: { label: 'Tourist Tour', icon: '📷', color: '#4c9bd6' },
  time_trial: { label: 'Time Trial', icon: '⏱', color: '#b46de8' },
};

export function getMission(id: string | number): MissionDef {
  if (typeof id === 'number') {
    return MISSION_CATALOG[Math.abs(id) % MISSION_CATALOG.length];
  }
  return MISSION_CATALOG.find((m) => m.id === id) ?? MISSION_CATALOG[0];
}
