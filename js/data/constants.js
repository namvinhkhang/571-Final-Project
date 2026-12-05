// Shared lookup tables and classification rules.
// Plain ES module with no Node-only imports, so it runs both in the browser and in Node.

export const STATES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California',
  CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia',
  FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana',
  ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota',
  MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada',
  NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon',
  PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota',
  TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia',
  WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
  PR: 'Puerto Rico',
};

/** 50 states + DC — the set "Nationwide" expands to (territories excluded). */
export const US_STATE_CODES = Object.keys(STATES).filter((c) => c !== 'PR');

export const NAME_TO_CODE = Object.fromEntries(
  Object.entries(STATES).map(([code, name]) => [name.toLowerCase(), code]),
);

/** FIPS codes used by the us-atlas TopoJSON, for joining the map. */
export const STATE_FIPS = {
  AL: '01', AK: '02', AZ: '04', AR: '05', CA: '06', CO: '08', CT: '09', DE: '10',
  DC: '11', FL: '12', GA: '13', HI: '15', ID: '16', IL: '17', IN: '18', IA: '19',
  KS: '20', KY: '21', LA: '22', ME: '23', MD: '24', MA: '25', MI: '26', MN: '27',
  MS: '28', MO: '29', MT: '30', NE: '31', NV: '32', NH: '33', NJ: '34', NM: '35',
  NY: '36', NC: '37', ND: '38', OH: '39', OK: '40', OR: '41', PA: '42', RI: '44',
  SC: '45', SD: '46', TN: '47', TX: '48', UT: '49', VT: '50', VA: '51', WA: '53',
  WV: '54', WI: '55', WY: '56', PR: '72',
};

/** Two-letter codes that are also common words ("IN", "OR", "ME", Spanish "LA"/"DE").
 *  In ALL-CAPS text these only count as states in list context (next to a comma or "and"). */
export const AMBIGUOUS_CODES = new Set(['IN', 'OR', 'ME', 'OK', 'HI', 'DE', 'LA', 'CO', 'ID', 'MS', 'AS']);

export const NATIONWIDE_RE =
  /\b(nation[\s-]?wide|all\s+50\s+states|all\s+states|throughout\s+the\s+(united\s+states|u\.?s\.?a?\.?|us|country)|across\s+the\s+(united\s+states|u\.?s\.?|country)|entire\s+(united\s+states|u\.?s\.?))\b/i;

export const INTERNATIONAL_RE =
  /\b(canada|mexico|world\s?wide|international(ly)?|export(ed)?|foreign|overseas|guam|virgin islands|japan|china|korea|taiwan|hong kong|singapore|australia|new zealand|united kingdom|europe|caribbean|bahamas|bermuda|philippines|israel|germany|france|netherlands|dominican republic|guatemala|honduras|panama|colombia|chile|brazil|saudi arabia|united arab emirates|dubai|kuwait|qatar)\b/i;

/** "No foreign accounts", "not exported", ... — negated mentions to strip before the international test. */
export const NEGATED_INTERNATIONAL_RE =
  /\b(no|not|none|nor|without)\s+(\w+\s+){0,3}?(foreign|international|export\w*|overseas|government)(\s+(or|nor|and)\s+(foreign|international|government|military))*/gi;


export const CLASS_LABEL = { 1: 'Class I', 2: 'Class II', 3: 'Class III' };

export const ALLERGEN_WORDS =
  /\b(milk|dairy|whey|casein|eggs?|peanuts?|tree\s?nuts?|almonds?|walnuts?|pecans?|cashews?|pistachios?|hazelnuts?|macadamias?|brazil nuts?|pine nuts?|shea nuts?|coconut|soy|soya|soybeans?|wheat|gluten|fish|anchov\w*|shellfish|shrimp|crab|lobster|crustacean\w*|sesame)\b/i;

/** Wording FDA uses for allergen problems: "undeclared", "failed to declare", "contains statement", ... */
export const ALLERGEN_TRIGGER =
  /undeclared|not declared|undisclosed|allergen|not listed|may contain|fail\w* to (declare|list)|does not (declare|list)|did not (declare|list|reveal)|omitted|cross[-\s]?contact|contains statement|not (identified|mentioned) on|missing from the label/i;

/** Ordered cause rules — the first match wins. Entries only need a .test(text) method. Pathogens come before allergens,
 *  which come before generic labeling problems. */
export const CAUSE_RULES = [
  ['Listeria', /listeria/i],
  ['Salmonella', /salmonell/i],
  ['E. coli', /\be\.?\s?coli\b|\bstec\b|o157|shiga/i],
  ['Botulism', /botulin|c\.\s?botulinum|clostridium/i],
  ['Other pathogen', /cyclospora|hepatitis|norovirus|vibrio|cronobacter|staphylococc|bacillus cereus|campylobacter|shigella|yersinia|pathogen/i],
  ['Undeclared allergen', { test: (s) => /\ballergen/i.test(s) || (ALLERGEN_TRIGGER.test(s) && ALLERGEN_WORDS.test(s)) }],
  ['Chemical / toxin', /\blead\b|arsenic|cadmium|mercury|pesticide|aflatoxin|histamine|scombro|toxin|toxic|chemical|ethylene oxide|cleaning|sanitizer|patulin|elevated levels|\bppm\b|\bppb\b|residue|antibiotic|chloramphenicol|thiabendazole|cyclamate|sulfur dioxide|oleander|poison|melamine|benzene|ammonia/i],
  ['Foreign material', /foreign\s+(material|object|matter|body)|\bmetal\b|glass|plastic|rubber|wood|stone|rock|bone fragment|insect|rodent|filth|fingertip|polyethylene|resin|fragment|pieces? of|\bhair\b/i],
  ['Inspection / import violation', /without (the )?benefit of (federal )?inspection|import violation|ineligible|not presented for (re)?inspection|without inspection|not inspected|unregistered|not registered/i],
  ['Unapproved substance', /unapproved|not approved|sildenafil|tadalafil|dmaa|\bdrug\b|undeclared (color|dye)|fd&c|yellow\s?(#|no\.?)\s?5|red\s?(#|no\.?)\s?40|banned/i],
  ['Mold / spoilage', /\bmold|\byeast\b|spoil|decompos|ferment|swollen|bloat|off[-\s]odor|rancid/i],
  ['Processing / temperature', /under[-\s]?process|temperature|seal|container|cgmp|\bgmp\b|insanitary|unsanitary|sanitation|pasteuri|low[-\s]acid|acidified|\bph\b|water activity|process(ing)? (deviation|failure|defect)|without (a |an )?(fda|approved)|records|production logs/i],
  ['Labeling / undeclared ingredient', /label|misbrand|undeclared|net weight|nutrition|sulfite|incorrect|wrong|mix[-\s]?up|packag|not declared|fail\w* to declare/i],
  ['Microbial (general)', /bacteri|microb|coliform|contaminat/i],
];

/** Major US allergens (FALCPA + sesame). Each label maps to the patterns that flag it. */
export const ALLERGEN_RULES = [
  ['Milk', /\bmilk\b|\bdairy\b|whey|casein|lactose|\bbutter\b|\bcheese\b/i],
  ['Egg', /\beggs?\b/i],
  ['Peanut', /peanut/i],
  ['Tree nut', /tree\s?nut|almond|walnut|pecan|cashew|pistachio|hazelnut|macadamia|brazil nut|pine nut|coconut/i],
  ['Soy', /\bsoy|soya|soybean/i],
  ['Wheat', /\bwheat\b|\bgluten\b/i],
  ['Fish', /\bfish\b|anchov|tuna|salmon|\bcod\b|pollock|tilapia/i],
  ['Shellfish', /shellfish|shrimp|crab|lobster|crustacean|crawfish|prawn/i],
  ['Sesame', /sesame|tahini/i],
];

/** Ordered product-category rules, matched against the start of the product
 *  description (which is usually the product name). */
export const CATEGORY_RULES = [
  ['Supplements', /supplement|capsule|tablet|softgel|vitamin|protein powder|probiotic|herbal|kratom|melatonin|berberine|superfood|super food|collagen|\d\s?mg\b/i],
  ['Leafy greens', /lettuce|romaine|spinach|\bkale\b|arugula|salad|leafy|greens|cabbage|chard|coleslaw/i],
  ['Infant formula & baby food', /infant|formula|baby food|toddler/i],
  ['Dairy', /cheese|\bmilk\b|yogurt|yoghurt|ice cream|frozen dessert|(?<!(peanut|nut|apple|almond|cashew|seed|sunflower|cocoa|shea|soy)\s?)butter(?!nut|\s?cookie)|\bcream\b|dairy|queso|gelato|kefir|sorbet|frozen (treat|novelty)|ice pops?|popsicle/i],
  ['Eggs', /\beggs?\b/i],
  ['Seafood', /seafood|\bfish\b|salmon|tuna|shrimp|crab|oyster|clam|scallop|\bcod\b|lobster|mussel|sardine|anchov|tilapia|pollock|caviar|\broe\b|croaker|hairtail|mackerel|herring|catfish|squid|octopus|\beel\b/i],
  ['Meat & poultry', /\bbeef\b|\bpork\b|chicken|turkey|sausage|\bmeat\b|jerky|\bham\b|bacon|salami|pepperoni|lamb|veal|hot dog|meatball|chorizo|prosciutto|mortadella/i],
  ['Bakery & grains', /bread|cake|cookie|muffin|bakery|pastry|pastries|flour|cereal|granola|cracker|pasta|noodle|\brice\b|bagel|tortilla|\bpie\b|donut|doughnut|croissant|biscuit|brownie|\boats?\b|oatmeal|wheat|\brolls?\b|waffle|pancake|batter|dough|knots|quinoa|\bbuns?\b|baked/i],
  ['Snacks & candy', /chips?\b|candy|chocolate|snack|\bbars?\b|pretzel|popcorn|\bgum\b|confection|gumm|cracker|trail mix|toffee/i],
  ['Nuts & seeds', /peanut|almond|cashew|pistachio|walnut|pecan|hazelnut|nut butter|\bnuts?\b|seeds?\b|sesame|tahini|macadamia|chia|sunflower|flax|kernels?\b/i],
  ['Produce', /fruit|apple|berr(y|ies)|cantaloupe|melon|onion|tomato|cucumber|sprout|mushroom|avocado|peach|mango|vegetable|celery|carrot|papaya|grape|cherr|pear|plum|squash|zucchini|broccoli|cilantro|parsley|basil|herb|pepper(s)?\b(?! ?(powder|flake|ground))|potato|corn|bean|pea\b|peas\b|citrus|lemon|lime|orange|olives?\b|kimch|pickle|dried fruit|raisin|\bdates\b|\bfigs?\b|coconut|leaves\b/i],
  ['Spices & sauces', /spice|seasoning|sauce|dressing|salsa|condiment|cumin|paprika|cinnamon|garlic powder|oregano|ketchup|mustard|mayonnaise|vinegar|black pepper|chili powder|curry|marinade|\boil\b|syrup|honey|sugar|\bsalt\b|jam|jelly|spread/i],
  ['Beverages', /juice|\bwater\b|drink|beverage|\btea\b|coffee|soda|kombucha|smoothie|lemonade|energy shot|cider/i],
  ['Prepared foods', /sandwich|\bwrap\b|meal|soup|entree|entrée|frozen|\bdip\b|hummus|burrito|pizza|dumpling|sushi|kit\b|deli|ready[-\s]to[-\s]eat|tamale|empanada|lasagna|stew/i],
];

/** Ingredient terms used to infer approximate firm↔firm links (task T7).
 *  Two firms that recall for the same pathogen/allergen with a shared
 *  ingredient term inside a short time window are linked as "approximate". */
export const INGREDIENT_TERMS = [
  'peanut butter', 'peanut paste', 'peanut', 'almond', 'cashew', 'pistachio', 'walnut', 'pecan', 'hazelnut',
  'sesame', 'tahini', 'sunflower', 'flour', 'milk powder', 'dry milk', 'whey', 'cheese', 'cream cheese',
  'egg', 'spinach', 'romaine', 'lettuce', 'kale', 'cabbage', 'onion', 'cucumber', 'cantaloupe', 'melon',
  'tomato', 'pepper', 'jalapeno', 'cilantro', 'sprout', 'mushroom', 'enoki', 'celery', 'carrot', 'peach',
  'mango', 'papaya', 'berries', 'strawberr', 'blueberr', 'raspberr', 'apple', 'avocado', 'corn', 'pea protein',
  'spice', 'cumin', 'paprika', 'cinnamon', 'black pepper', 'garlic', 'chocolate', 'cocoa', 'coconut',
  'soy', 'wheat', 'oat', 'rice', 'quinoa', 'chia', 'flax', 'hemp', 'tuna', 'salmon', 'shrimp', 'oyster',
  'crab', 'smoked fish', 'chicken', 'beef', 'pork', 'turkey', 'sauce', 'dressing', 'pasta',
];

/** CDC NORS etiology text → a pathogen group that lines up with CAUSE_RULES. */
export const NORS_PATHOGEN_RULES = [
  ['Listeria', /listeria/i],
  ['Salmonella', /salmonell/i],
  ['E. coli', /escherichia|e\.?\s?coli|stec|shiga/i],
  ['Botulism', /botulin|clostridium botulinum/i],
  ['Norovirus', /norovirus/i],
  ['Campylobacter', /campylobacter/i],
  ['Clostridium perfringens', /perfringens/i],
  ['Other pathogen', /.+/],
];

// ---------------------------------------------------------------- geography helpers (state picker)

/** US Census Bureau regions. */
export const REGIONS = {
  Northeast: ['CT', 'ME', 'MA', 'NH', 'RI', 'VT', 'NJ', 'NY', 'PA'],
  Midwest: ['IL', 'IN', 'MI', 'OH', 'WI', 'IA', 'KS', 'MN', 'MO', 'NE', 'ND', 'SD'],
  South: ['DE', 'DC', 'FL', 'GA', 'MD', 'NC', 'SC', 'VA', 'WV', 'AL', 'KY', 'MS', 'TN', 'AR', 'LA', 'OK', 'TX'],
  West: ['AZ', 'CO', 'ID', 'MT', 'NV', 'NM', 'UT', 'WY', 'AK', 'CA', 'HI', 'OR', 'WA'],
};

// Land borders (plus DC). Listed once per pair where convenient; NEIGHBORS below makes it symmetric.
const BORDERS = {
  AL: 'FL GA MS TN', AZ: 'CA CO NM NV UT', AR: 'LA MO MS OK TN TX', CA: 'NV OR', CO: 'KS NE NM OK UT WY',
  CT: 'MA NY RI', DE: 'MD NJ PA', DC: 'MD VA', FL: 'GA', GA: 'NC SC TN', ID: 'MT NV OR UT WA WY',
  IL: 'IA IN KY MO WI', IN: 'KY MI OH', IA: 'MN MO NE SD WI', KS: 'MO NE OK', KY: 'MO OH TN VA WV',
  LA: 'MS TX', ME: 'NH', MD: 'PA VA WV', MA: 'NH NY RI VT', MI: 'OH WI', MN: 'ND SD WI', MS: 'TN',
  MO: 'NE OK TN', MT: 'ND SD WY', NE: 'SD WY', NV: 'OR UT', NH: 'VT', NJ: 'NY PA', NM: 'OK TX',
  NY: 'PA VT', NC: 'SC TN VA', ND: 'SD', OH: 'PA WV', OK: 'TX', OR: 'WA', PA: 'WV', SD: 'WY',
  TN: 'VA', UT: 'WY', VA: 'WV',
};
/** Bordering states, symmetric: NEIGHBORS.OH → ['IN', 'KY', 'MI', 'PA', 'WV']. */
export const NEIGHBORS = (() => {
  const out = Object.fromEntries(Object.keys(STATES).map((c) => [c, new Set()]));
  for (const [a, list] of Object.entries(BORDERS)) {
    for (const b of list.split(' ')) { out[a].add(b); out[b].add(a); }
  }
  return Object.fromEntries(Object.entries(out).map(([c, s]) => [c, [...s].sort()]));
})();

// First three ZIP digits → state, as [from, to, code] ranges. Military (AA/AE/AP) and
// territories other than Puerto Rico are left out. Approximate at a few edges, which is
// fine here because the recall data only resolves to states anyway.
const ZIP3_RANGES = [
  [5, 5, 'NY'], [6, 7, 'PR'], [9, 9, 'PR'], [10, 27, 'MA'], [28, 29, 'RI'], [30, 38, 'NH'], [39, 49, 'ME'],
  [50, 54, 'VT'], [55, 55, 'MA'], [56, 59, 'VT'], [60, 69, 'CT'], [70, 89, 'NJ'], [100, 149, 'NY'],
  [150, 196, 'PA'], [197, 199, 'DE'], [200, 200, 'DC'], [201, 201, 'VA'], [202, 205, 'DC'], [206, 219, 'MD'],
  [220, 246, 'VA'], [247, 268, 'WV'], [270, 289, 'NC'], [290, 299, 'SC'], [300, 319, 'GA'], [320, 339, 'FL'],
  [341, 342, 'FL'], [344, 344, 'FL'], [346, 347, 'FL'], [349, 349, 'FL'], [350, 369, 'AL'], [370, 385, 'TN'],
  [386, 397, 'MS'], [398, 399, 'GA'], [400, 427, 'KY'], [430, 459, 'OH'], [460, 479, 'IN'], [480, 499, 'MI'],
  [500, 528, 'IA'], [530, 549, 'WI'], [550, 567, 'MN'], [569, 569, 'DC'], [570, 577, 'SD'], [580, 588, 'ND'],
  [590, 599, 'MT'], [600, 629, 'IL'], [630, 658, 'MO'], [660, 679, 'KS'], [680, 693, 'NE'], [700, 714, 'LA'],
  [716, 729, 'AR'], [730, 732, 'OK'], [733, 733, 'TX'], [734, 749, 'OK'], [750, 799, 'TX'], [800, 816, 'CO'],
  [820, 831, 'WY'], [832, 838, 'ID'], [840, 847, 'UT'], [850, 865, 'AZ'], [870, 884, 'NM'], [885, 885, 'TX'],
  [889, 898, 'NV'], [900, 961, 'CA'], [967, 968, 'HI'], [970, 979, 'OR'], [980, 994, 'WA'], [995, 999, 'AK'],
];
/** '43210' → 'OH'; null when the ZIP isn't recognized. */
export function zipToState(zip) {
  const m = String(zip ?? '').trim().match(/^(\d{3})\d{2}(?:-?\d{4})?$/);
  if (!m) return null;
  const p = Number(m[1]);
  return ZIP3_RANGES.find(([a, b]) => p >= a && p <= b)?.[2] ?? null;
}
