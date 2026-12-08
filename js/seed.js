// The people who use the app, and the starting list.

export const PEOPLE = [
  { name: 'Amma', color: '#C2410C', emoji: '👩🏽', tamil: 'அம்மா' },
  { name: 'Appa', color: '#1D4ED8', emoji: '👨🏽', tamil: 'அப்பா' },
  { name: 'Jan',  color: '#7C3AED', emoji: '🧑🏽', tamil: '' },
];

export const CATEGORIES = [
  { id: 'grains',    name: 'Rice, Flours & Grains',     icon: '🌾', color: '#B7791F' },
  { id: 'pulses',    name: 'Lentils & Pulses',          icon: '🥣', color: '#C05621' },
  { id: 'nuts',      name: 'Nuts & Dry Fruits',         icon: '🥜', color: '#8B5E3C' },
  { id: 'spices',    name: 'Spices & Essentials',       icon: '🌶️', color: '#C53030' },
  { id: 'household', name: 'Household & Personal Care', icon: '🧴', color: '#2B6CB0' },
  { id: 'fresh',     name: 'Vegetables & Fruits',       icon: '🥬', color: '#2F855A' },
  { id: 'other',     name: 'Other',                     icon: '🛒', color: '#4A5568' },
];

// [name, second name (Tamil), quantity, category, note]
const RAW = [
  ['Old Ponni Raw Rice', 'பழைய பொன்னி பச்சரிசி', '10 kg', 'grains'],
  ['Basmati Rice', 'பாஸ்மதி அரிசி', '1 kg', 'grains'],
  ['Seeraga Samba Rice', 'சீரக சம்பா அரிசி', '1 kg', 'grains'],
  ['Rava / Sooji', 'ரவை', '½ kg', 'grains'],
  ['Samba Rava', 'சம்பா ரவை', '½ kg', 'grains'],
  ['Red Rice Puttu Flour', 'சிவப்பு அரிசி புட்டு மாவு', '½ kg', 'grains'],
  ['Ragi Semiya Puttu', 'ராகி சேமியா புட்டு', '1 packet', 'grains'],
  ['Semiya', 'சேமியா', '1 packet', 'grains'],
  ['Maggi', 'மேகி', '1 packet', 'grains'],

  ['Urad Dal', 'உளுத்தம் பருப்பு', '2 kg', 'pulses'],
  ['Whole Black Urad Dal', 'கருப்பு உளுந்து (முழு)', '1 kg', 'pulses'],
  ['Green Gram (Whole Moong)', 'பச்சைப் பயறு', '1 kg', 'pulses'],
  ['Chana Dal', 'கடலைப் பருப்பு', '½ kg', 'pulses'],
  ['Roasted Gram', 'பொட்டுக்கடலை', '½ kg', 'pulses'],
  ['Dry Peanuts', 'நிலக்கடலை', '½ kg', 'pulses'],
  ['Field Beans (Mochai)', 'மொச்சை', '¼ kg', 'pulses'],
  ['Dried Peas', 'காய்ந்த பட்டாணி', '¼ kg', 'pulses'],

  ['Lion Dates', 'லயன் பேரீச்சம்பழம்', '½ kg', 'nuts'],
  ['Cashew Nuts', 'முந்திரி', '100 g', 'nuts'],
  ['Raisins', 'உலர் திராட்சை', '100 g', 'nuts'],
  ['Almonds', 'பாதாம்', '100 g', 'nuts'],

  ['Rock Salt', 'கல் உப்பு', '2 packets', 'spices'],
  ['Country Garlic', 'நாட்டுப் பூண்டு', '½ kg', 'spices'],
  ['Long Turmeric', 'விரலி மஞ்சள்', '½ kg', 'spices'],
  ['Dry Round Red Chilli', 'குண்டு மிளகாய்', '¼ kg', 'spices'],
  ['Tamarind', 'புளி', '¼ kg', 'spices'],
  ['Mustard Seeds', 'கடுகு', '100 g', 'spices'],
  ['Cumin Seeds', 'சீரகம்', '100 g', 'spices'],
  ['Fenugreek Seeds', 'வெந்தயம்', '100 g', 'spices'],
  ['Sesame Seeds', 'எள்', '50 g', 'spices'],
  ['Cardamom', 'ஏலக்காய்', '20 g', 'spices'],
  ['Poppy Seeds', 'கசகசா', '₹20', 'spices'],
  ['Cinnamon', 'பட்டை', '1 packet', 'spices', '₹10 packet'],

  ['Vim Bar Soap', 'விம் பார்', '3', 'household', 'Small size'],
  ['Harpic Blue Toilet Cleaner', 'ஹார்பிக்', '½ L', 'household'],
  ['Phenyl', 'பினாயில்', '1 bottle', 'household'],
  ['Himalaya Soap', 'ஹிமாலயா சோப்', '2', 'household'],
  ['Stayfree Secure Napkins', 'ஸ்டேஃப்ரீ நாப்கின்', '1 pack', 'household'],
];

export function seedItems() {
  return RAW.map(([name, alt, qty, cat, note], i) => ({
    name, alt, qty, cat, note: note || '', order: (i + 1) * 10,
  }));
}

export const QTY_CHIPS = ['½ kg', '1 kg', '2 kg', '¼ kg', '100 g', '250 g', '1 packet', '1 L', '2'];
