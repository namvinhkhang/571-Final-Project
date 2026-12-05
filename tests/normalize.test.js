import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  parseDate, daysBetween, parseClassification, normalizeStatus, parseDistribution, normalizeFirmKey,
  classifyCause, extractAllergens, classifyCategory, extractIngredients, extractSupplier,
  normalizeFdaRecord, normalizeFsisRecord, normalizeNorsRecord, fsisText, dedupeById,
  compactRecord, hydrateRecord,
} from '../js/data/normalize.js';
import { US_STATE_CODES } from '../js/data/constants.js';
import { FDA_RAW, FSIS_RAW, FSIS_RAW_EMPTY_STATES, NORS_RAW, rec } from './fixtures.js';

describe('dates', () => {
  test('parses openFDA, ISO and US formats', () => {
    assert.equal(parseDate('20160808'), '2016-08-08');
    assert.equal(parseDate('2016-08-08'), '2016-08-08');
    assert.equal(parseDate('8/8/2016'), '2016-08-08');
  });
  test('rejects empty and impossible dates', () => {
    assert.equal(parseDate(''), null);
    assert.equal(parseDate(null), null);
    assert.equal(parseDate('20200231'), null);
    assert.equal(parseDate('not a date'), null);
  });
  test('daysBetween', () => {
    assert.equal(daysBetween('2024-01-01', '2024-03-01'), 60);
    assert.equal(daysBetween(null, '2024-03-01'), null);
  });
});

describe('classification & status', () => {
  test('Class I/II/III → 1/2/3', () => {
    assert.equal(parseClassification('Class I'), 1);
    assert.equal(parseClassification('Class II'), 2);
    assert.equal(parseClassification('Class III'), 3);
    assert.equal(parseClassification('class iii'), 3);
    assert.equal(parseClassification('Public Health Alert'), null);
    assert.equal(parseClassification(''), null);
  });
  test('status normalization', () => {
    assert.equal(normalizeStatus('Ongoing'), 'Ongoing');
    assert.equal(normalizeStatus('Completed'), 'Completed');
    assert.equal(normalizeStatus('Terminated'), 'Terminated');
    assert.equal(normalizeStatus('Pending'), 'Pending');
    assert.equal(normalizeStatus(''), 'Unknown');
  });
});

describe('parseDistribution (real distribution_pattern strings)', () => {
  const states = (t) => parseDistribution(t).states;

  test('comma list with "and"', () => {
    assert.deepEqual(states('FL, MI, MS, and OH.'), ['FL', 'MI', 'MS', 'OH']);
  });
  test('full state names, longest match first', () => {
    assert.deepEqual(states('Distributed in West Virginia and Virginia'), ['VA', 'WV']);
    assert.deepEqual(states('Product was distributed to retail stores in New York, New Jersey and Connecticut'), ['CT', 'NJ', 'NY']);
    assert.deepEqual(states('Arkansas and Kansas'), ['AR', 'KS']);
  });
  test('nationwide expands to 50 states + DC', () => {
    const d = parseDistribution('Nationwide');
    assert.equal(d.nationwide, true);
    assert.equal(d.states.length, US_STATE_CODES.length);
    assert.equal(parseDistribution('National distribution under various brand names including all 50 U.S. States').nationwide, true);
  });
  test('bare "US" / "United States" / domestic counts as nationwide', () => {
    assert.equal(parseDistribution('US').nationwide, true);
    assert.equal(parseDistribution('United States').nationwide, true);
    assert.equal(parseDistribution('Domestic distribution only.').nationwide, true);
    assert.equal(parseDistribution('US and Canada').international, true);
  });
  test('the pronoun "us" is not the United States', () => {
    assert.equal(parseDistribution('Please contact us for the consignee list').nationwide, false);
  });
  test('ALL-CAPS text: "IN" is a word unless it sits in a list', () => {
    assert.deepEqual(states('DISTRIBUTED IN CA, NV AND AZ'), ['AZ', 'CA', 'NV']);
    assert.deepEqual(states('DISTRIBUTED TO OH, IN AND MI'), ['IN', 'MI', 'OH']);
  });
  test('mixed-case text: uppercase IN/OR are states', () => {
    assert.deepEqual(states('Shipped to IN and OR distributors'), ['IN', 'OR']);
  });
  test('DC and Puerto Rico', () => {
    assert.deepEqual(states('Washington, D.C. and MD'), ['DC', 'MD']);
    assert.deepEqual(states('P.R. consignees only.'), ['PR']);
  });
  test('international flags, including negations and New Mexico', () => {
    assert.equal(parseDistribution('CA and Canada').international, true);
    assert.equal(parseDistribution('New Mexico and Texas').international, false);
    assert.equal(parseDistribution('Mid Atlantic Region. No foreign accounts').international, false);
    assert.equal(parseDistribution('US Consignees only. No foreign nor government consignees.').international, false);
  });
  test('unparseable text yields no states', () => {
    assert.deepEqual(states("The product was sold to consumers through the firm's website."), []);
    assert.deepEqual(states(''), []);
    assert.deepEqual(states(null), []);
  });
});

describe('firm keys', () => {
  test('merges common spelling variants', () => {
    const a = normalizeFirmKey('ACME Foods, Inc.');
    assert.equal(a, 'acme foods');
    assert.equal(normalizeFirmKey('Acme Foods Inc'), a);
    assert.equal(normalizeFirmKey('Acme Foods LLC'), a);
    assert.equal(normalizeFirmKey('The Acme Foods Co.'), a);
  });
  test('keeps distinct firms distinct', () => {
    assert.notEqual(normalizeFirmKey('Acme Foods'), normalizeFirmKey('Acme Farms'));
  });
});

describe('cause classifier', () => {
  const cases = [
    ['Product may be contaminated with Listeria monocytogenes', 'Listeria'],
    ['Potential Salmonella contamination', 'Salmonella'],
    ['E. coli O157:H7', 'E. coli'],
    ['Undeclared peanut', 'Undeclared allergen'],
    ['Contains statement does not declare Almond', 'Undeclared allergen'],
    ['Failure to declare milk.', 'Undeclared allergen'],
    ['Potential peanut protein cross-contact.', 'Undeclared allergen'],
    ['Foreign material: pieces of hard plastic', 'Foreign material'],
    ['Fuji apples are recalled because Thiabendazole was detected at 6.9 ppm.', 'Chemical / toxin'],
    ['Produced Without Benefit of Inspection', 'Inspection / import violation'],
    ['Product was under-processed', 'Processing / temperature'],
    ['Misbranded: incorrect net weight', 'Labeling / undeclared ingredient'],
    ['Product sterility was potentially compromised.', 'Other'],
  ];
  for (const [reason, expected] of cases) {
    test(`"${reason.slice(0, 50)}" → ${expected}`, () => assert.equal(classifyCause(reason), expected));
  }
  test('a pathogen outranks a labeling mention', () => {
    assert.equal(classifyCause('Labeling error; product also tested positive for Listeria'), 'Listeria');
  });
});

describe('allergens / category / ingredients / supplier', () => {
  test('extracts allergens only from allergen-type reasons', () => {
    assert.deepEqual(extractAllergens('Undeclared milk and soy'), ['Milk', 'Soy']);
    assert.deepEqual(extractAllergens('Undeclared walnuts and sesame'), ['Tree nut', 'Sesame']);
    assert.deepEqual(extractAllergens('Salmonella in milk powder'), []);
  });
  test('egg does not match eggplant', () => {
    assert.deepEqual(extractAllergens('Undeclared eggplant puree'), []);
  });
  test('category from the product name', () => {
    assert.equal(classifyCategory('Organic Baby Spinach, 5 oz clamshell'), 'Leafy greens');
    assert.equal(classifyCategory('Cheddar Cheese, sharp, 8 oz'), 'Dairy');
    assert.equal(classifyCategory('Vitamin D3 dietary supplement capsules'), 'Supplements');
    assert.equal(classifyCategory('Peanut Butter Cookies, 12 ct'), 'Bakery & grains');
    assert.equal(classifyCategory('Frozen Raw Shrimp 2 lb'), 'Seafood');
    assert.equal(classifyCategory('Brass Langri Cookware Sticker label'), 'Other');
  });
  test('ingredient terms keep the most specific match', () => {
    assert.deepEqual(extractIngredients('Recalled peanut paste from supplier'), ['peanut paste']);
    assert.ok(extractIngredients('cucumbers linked to Salmonella').includes('cucumber'));
  });
  test('"salmon" is not found inside "Salmonella", nor "egg" inside "eggplant"', () => {
    assert.deepEqual(extractIngredients('Potential Salmonella contamination'), []);
    assert.deepEqual(extractIngredients('Grilled eggplant'), []);
    assert.deepEqual(extractIngredients('Smoked salmon, Listeria'), ['salmon']);
  });
  test('supplier extraction', () => {
    assert.equal(extractSupplier('The sesame seeds were supplied by Valley Farms, which notified the firm.'), 'Valley Farms');
    assert.equal(extractSupplier('Undeclared milk'), null);
  });
});

describe('record normalizers', () => {
  test('openFDA record → unified record', () => {
    const r = normalizeFdaRecord(FDA_RAW);
    assert.equal(r.id, 'F-0276-2017');
    assert.equal(r.source, 'FDA');
    assert.equal(r.eventId, 'FDA-75272');
    assert.equal(r.classification, 2);
    assert.equal(r.status, 'Terminated');
    assert.equal(r.firmKey, 'pharmatech');
    assert.deepEqual(r.states, ['FL', 'MI', 'MS', 'OH']);
    assert.equal(r.category, 'Supplements');
    assert.equal(r.initiationDate, '2016-08-08');
    assert.equal(r.reportDate, '2016-11-02');
    assert.equal(r.terminationDate, '2024-09-23');
    assert.equal(r.durationDays, daysBetween('2016-08-08', '2024-09-23'));
    assert.equal(r.voluntary, true);
  });

  test('FSIS record: arrays, HTML entities, public health alert', () => {
    const r = normalizeFsisRecord(FSIS_RAW);
    assert.equal(r.source, 'FSIS');
    assert.equal(r.id, 'FSIS-PHA-11142026');
    assert.equal(r.recordType, 'Public Health Alert');
    assert.equal(r.classification, null);
    assert.equal(r.status, 'Ongoing');
    assert.equal(r.firm, 'Fresh & Ready Foods LLC');
    assert.deepEqual(r.states, ['AR', 'LA', 'MS', 'OK', 'TN', 'TX']);
    assert.equal(r.cause, 'Listeria');
    assert.equal(r.reportDate, '2026-11-14');
  });

  test('FSIS record with empty field_states falls back to the summary sentence', () => {
    const r = normalizeFsisRecord(FSIS_RAW_EMPTY_STATES);
    assert.deepEqual(r.states, ['AZ', 'CA', 'NV']);
    assert.equal(r.classification, 1);
    assert.equal(r.status, 'Completed');
    assert.equal(r.cause, 'Foreign material');
    assert.equal(r.recordType, 'Recall');
  });

  test('fsisText decodes entities and strips tags', () => {
    assert.equal(fsisText(['A &amp; B', 'C']), 'A & B, C');
    assert.equal(fsisText('<p>Hi&nbsp;there</p>'), 'Hi there');
  });

  test('NORS outbreak row', () => {
    const o = normalizeNorsRecord(NORS_RAW);
    assert.equal(o.state, 'IL');
    assert.equal(o.pathogen, 'Norovirus');
    assert.equal(o.illnesses, 196);
    assert.equal(o.confirmed, true);
    assert.equal(normalizeNorsRecord({ ...NORS_RAW, state: 'Multistate' }).multistate, true);
    assert.equal(normalizeNorsRecord({ ...NORS_RAW, etiology: undefined }).pathogen, 'Unknown');
  });

  test('dedupeById keeps the latest report', () => {
    const out = dedupeById([rec({ id: 'X', reportDate: '2020-01-01', status: 'Ongoing' }), rec({ id: 'X', reportDate: '2021-01-01', status: 'Completed' })]);
    assert.equal(out.length, 1);
    assert.equal(out[0].status, 'Completed');
  });
});

describe('snapshot compaction', () => {
  test('compact → hydrate round-trips a normalized record', () => {
    const full = normalizeFdaRecord(FDA_RAW);
    const back = hydrateRecord(compactRecord(full));
    for (const k of ['id', 'source', 'eventId', 'classification', 'status', 'firm', 'firmKey', 'states', 'nationwide', 'category', 'cause', 'reportDate', 'durationDays']) {
      assert.deepEqual(back[k], full[k], `field ${k}`);
    }
  });
  test('nationwide records do not store 51 state codes', () => {
    const full = normalizeFdaRecord({ ...FDA_RAW, distribution_pattern: 'Nationwide and Puerto Rico' });
    const c = compactRecord(full);
    assert.deepEqual(c.states, ['PR']);
    assert.equal(hydrateRecord(c).states.length, US_STATE_CODES.length + 1);
  });
});
