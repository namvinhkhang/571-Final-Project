// Real-shaped sample records (copied from the live APIs on 2026-11-22, some trimmed)
// plus a factory for small synthetic unified records.

export const FDA_RAW = {
  status: 'Terminated',
  city: 'Davie',
  state: 'FL',
  country: 'United States',
  classification: 'Class II',
  openfda: {},
  product_type: 'Food',
  event_id: '75272',
  recalling_firm: 'Pharmatech LLC',
  address_1: '4131 SW 47th Ave Ste 1403',
  address_2: '',
  postal_code: '33314-4036',
  voluntary_mandated: 'Voluntary: Firm initiated',
  initial_firm_notification: 'Letter',
  distribution_pattern: 'FL, MI, MS, and OH.',
  recall_number: 'F-0276-2017',
  product_description: 'CytoDetox, Hydrolyzed Clinoptilolite Fragments, 1 oz./30 mL, OTC Non-Sterile.  Dietary supplement.',
  product_quantity: '1,990 bottles',
  reason_for_recall: 'Recall initiated as a precautionary measure due to potential risk of product contamination with Burkholderia cepacia.',
  recall_initiation_date: '20160808',
  center_classification_date: '20161025',
  termination_date: '20240923',
  report_date: '20161102',
  code_info: 'UPC No. 632687615989; Lot No. 30661601, Exp. Date 05/2018.',
  more_code_info: '',
};

export const FSIS_RAW = {
  field_title: 'FSIS Issues Public Health Alert For Meat And Poultry Products Containing Biscuits Recalled Due to Possible Listeria Contamination',
  field_recall_url: 'http://www.fsis.usda.gov/recalls-alerts/fsis-issues-public-health-alert-meat-and-poultry-products-containing-biscuits',
  field_active_notice: 'True',
  field_states: ['Arkansas', 'Louisiana', 'Mississippi', 'Oklahoma', 'Tennessee', 'Texas'],
  field_closed_year: '',
  field_establishment: ['Fresh &amp; Ready Foods LLC'],
  field_risk_level: 'Public Health Alert',
  field_product_items: ['9.5 oz Biscuit &amp; Sausage Gravy'],
  field_qty_recovered: '',
  field_recall_classification: 'Public Health Alert',
  field_recall_date: '2026-11-14',
  field_recall_number: 'PHA-11142026',
  field_recall_reason: ['Product Contamination'],
  field_recall_type: 'Public Health Alert',
  field_summary: '<p><strong>WASHINGTON, Nov. 14, 2026</strong> – FSIS is issuing a public health alert for meat and poultry products containing FDA-regulated biscuits that may be contaminated with Listeria monocytogenes (Lm).&nbsp;</p>',
  langcode: 'English',
};

export const FSIS_RAW_EMPTY_STATES = {
  ...FSIS_RAW,
  field_title: 'Bestway Sandwiches Inc. Recalls Frozen Chicken And Cheese Taquito Products Due To Possible Foreign Matter Contamination',
  field_states: [],
  field_recall_number: '001-2025',
  field_recall_type: 'Closed Recall',
  field_recall_classification: 'Class I',
  field_active_notice: 'False',
  field_establishment: ['Bestway Sandwiches Inc.'],
  field_summary: '<p>The products were shipped to retail locations in California, Nevada and Arizona.</p>',
};

export const NORS_RAW = {
  year: '2012', month: '1', state: 'Illinois', primary_mode: 'Food',
  etiology: 'Norovirus Genogroup II', etiology_status: 'Confirmed',
  setting: 'Restaurant: Sit-down dining', illnesses: '196', hospitalizations: '2', deaths: '0',
  food_vehicle: 'Vegetables;green beans;coleslaw', ifsac_category: 'Multiple',
};

let seq = 0;
/** Builds a unified recall record with sensible defaults. */
export function rec(overrides = {}) {
  seq += 1;
  return {
    id: `T-${seq}`,
    source: 'FDA',
    recordType: 'Recall',
    eventId: `E-${seq}`,
    classification: 2,
    status: 'Completed',
    firm: 'Acme Foods',
    firmKey: 'acme foods',
    firmCity: 'Columbus',
    firmState: 'OH',
    firmCountry: 'United States',
    states: ['OH'],
    nationwide: false,
    international: false,
    distribution: 'OH',
    product: 'Peanut Snack Bars',
    category: 'Snacks & candy',
    reason: 'Undeclared peanut',
    cause: 'Undeclared allergen',
    allergens: ['Peanut'],
    ingredients: ['peanut'],
    supplier: null,
    codeInfo: 'Lot 123',
    quantity: '100 cases',
    voluntary: true,
    initiationDate: '2024-01-10',
    reportDate: '2024-01-20',
    classificationDate: null,
    terminationDate: null,
    durationDays: null,
    url: null,
    ...overrides,
  };
}

/** A minimal fetch Response stand-in. */
export function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
    json: async () => body,
  };
}
