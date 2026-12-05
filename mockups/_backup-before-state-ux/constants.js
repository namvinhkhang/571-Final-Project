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
