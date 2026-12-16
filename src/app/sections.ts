import { t } from './i18n';

/** The parts of a shop a shopping list is grouped by, in the order you usually walk through one. */
export const SECTIONS = ['produce', 'bakery', 'dairy', 'meat', 'pantry', 'drinks', 'frozen', 'household', 'care', 'other'] as const;
export type Section = (typeof SECTIONS)[number];

const NAMES: Record<Section, string> = {
  produce: 'Fruit and vegetables',
  bakery: 'Bakery',
  dairy: 'Dairy and eggs',
  meat: 'Meat and fish',
  pantry: 'Pantry',
  drinks: 'Drinks',
  frozen: 'Frozen',
  household: 'Household',
  care: 'Personal care',
  other: 'Other',
};

export function sectionName(section: string): string {
  return t(NAMES[section as Section] ?? NAMES.other);
}

/**
 * Words (or beginnings of words) that put an item in a section, in English and Croatian.
 * Checked top to bottom, so the more specific sections come first ("dish soap" is household,
 * plain "soap" is personal care).
 */
const WORDS: [Section, string][] = [
  ['household', 'dish detergent toilet paper towel sponge bag foil cleaner bleach bulb batter softener trash deterdžent toaletn papir ručnik spužv vreć folij sredstv žarulj baterij omekšivač smeć'],
  ['care', 'shampoo toothpaste toothbrush deodorant razor tissue diaper soap lotion šampon zubn dezodorans britvic maramic pelen sapun gel'],
  ['frozen', 'frozen ice pizza smrznut sladoled pizz'],
  ['bakery', 'bread roll bun baguette croissant pastry cake kruh peciv kifl burek žemlj kolač'],
  ['dairy', 'milk cheese yogurt yoghurt butter cream egg mlijek sir jogurt maslac vrhnj jaj kajmak'],
  ['meat', 'chicken beef pork ham sausage bacon fish salmon tuna meat salami mince steak piletin junetin svinjetin šunk kobas slanin rib losos tun mes salam ćevap pršut'],
  ['produce', 'apple banana tomato potato onion garlic lettuce salad carrot pepper cucumber lemon orange fruit vegetable grape strawberr avocado mushroom herb jabuk banan rajčic paradajz krumpir luk češnjak salat mrkv paprik krastav limun naranč voć povrć grožđ jagod gljiv šampinjon'],
  ['pantry', 'pasta rice flour sugar salt oil sauce cereal bean coffee tea honey jam spice ketchup mayo mustard vinegar chocolate biscuit chips snack nut tjestenin riž brašn šećer sol ulj umak žitaric grah kav čaj med džem pekmez začin kečap majonez senf ocat čokolad keks čips oraš'],
  ['drinks', 'water juice beer wine cola soda drink vod sok piv vin kol pić'],
];

const MATCHERS: [Section, RegExp][] = WORDS.map(([section, words]) => [
  section,
  // A keyword has to start a word: "oil" must not match "toilet".
  new RegExp(`(^|[^\\p{L}])(${words.split(' ').join('|')})`, 'iu'),
]);

/** Best guess for where in the shop something is, from its name. */
export function guessSection(text: string): Section {
  return MATCHERS.find(([, pattern]) => pattern.test(text))?.[0] ?? 'other';
}
