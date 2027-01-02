export type Coordinates = [longitude: number, latitude: number];
export type CityId = 'pokhara' | 'kathmandu';

export type Destination = {
  id: string;
  city: CityId;
  name: string;
  subtitle: string;
  coordinates: Coordinates;
  routeable: boolean;
  source: string;
};

export type City = {
  id: CityId;
  name: string;
  region: string;
  tagline: string;
  start: Coordinates;
  startDestinationId?: string;
};

export const CITIES: City[] = [
  { id: 'pokhara', name: 'Pokhara', region: 'Gandaki Province', tagline: 'Pokhara, on two wheels.', start: [83.95729, 28.21314], startDestinationId: 'lakeside' },
  { id: 'kathmandu', name: 'Kathmandu', region: 'Kathmandu Valley', tagline: 'Kathmandu, on a Bullet.', start: [85.308247, 27.703916] },
];

// Coordinates follow GeoJSON order: longitude, latitude. Landmark references are
// retained here so individual points can be reviewed and corrected independently.
export const LOCATIONS: Destination[] = [
  { id: 'lakeside', city: 'pokhara', name: 'Lakeside', subtitle: 'Starting point', coordinates: [83.95729, 28.21314], routeable: true, source: 'Lakeside Road coordinates, Pokhara Lakeside guide' },
  { id: 'davis-falls', city: 'pokhara', name: 'Davis Falls', subtitle: 'Patale Chhango', coordinates: [83.96413, 28.19196], routeable: true, source: 'Pokhara Lakeside destination guide coordinates' },
  { id: 'peace-pagoda', city: 'pokhara', name: 'World Peace Pagoda', subtitle: 'Shanti Stupa', coordinates: [83.944924, 28.200884], routeable: true, source: 'Asian Development Bank, Pokhara road project coordinates' },
  { id: 'gupteshwor', city: 'pokhara', name: 'Gupteshwor Mahadev Cave', subtitle: 'Chhorepatan', coordinates: [83.957847, 28.189552], routeable: true, source: 'OpenStreetMap / Wikidata coordinates' },
  { id: 'mountain-museum', city: 'pokhara', name: 'International Mountain Museum', subtitle: 'Rato Pairo', coordinates: [83.9828, 28.19], routeable: true, source: 'Pokhara Metropolitan City official location listing' },
  { id: 'sarangkot', city: 'pokhara', name: 'Sarangkot Viewpoint', subtitle: 'Annapurna panorama', coordinates: [83.9575, 28.2437], routeable: true, source: 'OpenStreetMap feature via Mapcarta' },
  { id: 'tal-barahi', city: 'pokhara', name: 'Tal Barahi Temple', subtitle: 'Island temple · boat access', coordinates: [83.953611, 28.207377], routeable: false, source: 'Asian Development Bank, Pokhara road project coordinates' },
  { id: 'phewa-lake', city: 'pokhara', name: 'Phewa Lake', subtitle: 'Phewa Tal · shoreline and boating', coordinates: [83.94512, 28.21692], routeable: false, source: 'OpenStreetMap feature via Mapcarta' },
  { id: 'begnas-lake', city: 'pokhara', name: 'Begnas Lake', subtitle: 'Begnas Tal · eastern Pokhara Valley', coordinates: [84.10241, 28.17776], routeable: true, source: 'OpenStreetMap feature via Mapcarta' },
  { id: 'kathmandu-durbar', city: 'kathmandu', name: 'Kathmandu Durbar Square', subtitle: 'Basantapur · Hanuman Dhoka', coordinates: [85.30843, 27.7041], routeable: true, source: 'OpenStreetMap via Mapcarta: https://mapcarta.com/29167320' },
  { id: 'swayambhu', city: 'kathmandu', name: 'Swayambhunath Stupa', subtitle: 'Swayambhu · hilltop heritage complex', coordinates: [85.29039, 27.71493], routeable: true, source: 'OpenStreetMap way 201223707: https://www.openstreetmap.org/way/201223707' },
  { id: 'boudhanath', city: 'kathmandu', name: 'Boudhanath Stupa', subtitle: 'Boudha · Kathmandu Valley', coordinates: [85.3620, 27.7215], routeable: true, source: 'OpenStreetMap coordinates via Rihla' },
  { id: 'pashupatinath', city: 'kathmandu', name: 'Pashupatinath Temple', subtitle: 'Bagmati river heritage area', coordinates: [85.34867, 27.71047], routeable: true, source: 'OpenStreetMap feature via Mapcarta: https://mapcarta.com/W913170315' },
  { id: 'patan-durbar', city: 'kathmandu', name: 'Patan Durbar Square', subtitle: 'Lalitpur · Mangal Bazaar', coordinates: [85.32506, 27.6734], routeable: true, source: 'OpenStreetMap feature via Mapcarta: https://mapcarta.com/N2230569085' },
  { id: 'bhaktapur-durbar', city: 'kathmandu', name: 'Bhaktapur Durbar Square', subtitle: 'Bhaktapur old city', coordinates: [85.4281, 27.67219], routeable: true, source: 'OpenStreetMap feature via Mapcarta: https://mapcarta.com/W1192827651' },
  { id: 'dharahara', city: 'kathmandu', name: 'Dharahara', subtitle: 'Sundhara · central Kathmandu', coordinates: [85.31245, 27.70072], routeable: true, source: 'OpenStreetMap way 1363556903: https://www.openstreetmap.org/way/1363556903' },
  { id: 'thamel', city: 'kathmandu', name: 'Thamel', subtitle: 'Thamel Chowk · traveller quarter', coordinates: [85.31138, 27.71434], routeable: true, source: 'OpenStreetMap via Mapcarta (Thamel Chowk)' },
  { id: 'garden-of-dreams', city: 'kathmandu', name: 'Garden of Dreams', subtitle: 'Swapna Bagaicha · Kaiser Mahal', coordinates: [85.31483, 27.71411], routeable: true, source: 'OpenStreetMap way 85650618' },
  { id: 'kirtipur', city: 'kathmandu', name: 'Kirtipur', subtitle: 'Bagh Bhairab Temple · hilltop town', coordinates: [85.27646, 27.67944], routeable: true, source: 'OpenStreetMap way 317754743' },
];

export function getCity(id: CityId) {
  return CITIES.find((city) => city.id === id) ?? CITIES[0];
}

export function getCityLocations(cityId: CityId) {
  const city = getCity(cityId);
  return LOCATIONS.filter((place) => place.city === cityId && place.id !== city.startDestinationId);
}

export function getLocation(id: string) {
  return LOCATIONS.find((place) => place.id === id) ?? LOCATIONS[1];
}

