/**
 * Centralized Indian GST Calculation Engine
 * Handles Intra-state (CGST + SGST), Inter-state (IGST), Tax-inclusive/exclusive pricing,
 * HSN rates, line & bill discounts, Composition scheme, and non-GST fallback.
 */

export const INDIAN_STATES = [
  { code: '01', name: 'Jammu and Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra and Nagar Haveli and Daman and Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman and Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
  { code: '97', name: 'Other Territory' }
];

export const VALID_GST_RATES = [0, 0.1, 0.25, 1.5, 3, 5, 6, 12, 18, 28];

/**
 * Validates a 15-character Indian GSTIN format
 * Format: 2 digits (State code) + 10 chars (PAN) + 1 digit (entity) + 'Z' + 1 check character
 */
export const isValidGSTIN = (gstin) => {
  if (!gstin) return false;
  const regex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
  return regex.test(gstin.trim().toUpperCase());
};

/**
 * Extracts state code from GSTIN or returns state code for given state name
 */
export const getStateCode = (stateOrGstin) => {
  if (!stateOrGstin) return '29'; // Default Karnataka
  const clean = stateOrGstin.trim().toUpperCase();

  // If input looks like GSTIN (15 chars)
  if (isValidGSTIN(clean)) {
    return clean.slice(0, 2);
  }

  // If 2 digits passed
  if (/^[0-9]{2}$/.test(clean)) {
    return clean;
  }

  // Lookup by state name
  const match = INDIAN_STATES.find(s => s.name.toUpperCase() === clean);
  return match ? match.code : '29';
};

export const getStateName = (codeOrName) => {
  if (!codeOrName) return 'Karnataka';
  const clean = codeOrName.trim();
  const match = INDIAN_STATES.find(s => s.code === clean || s.name.toLowerCase() === clean.toLowerCase());
  return match ? match.name : clean;
};

/**
 * Central Tax Calculation Function
 */
export const calculateGST = ({
  sellerProfile = {},
  placeOfSupply = '',
  buyerGstin = '',
  items = [],
  invoiceDiscount = 0
}) => {
  const isGstEnabled = Boolean(sellerProfile.isGstEnabled);
  const gstRegistrationType = (sellerProfile.gstRegistrationType || 'UNREGISTERED').toUpperCase();
  const isComposition = gstRegistrationType === 'COMPOSITION';
  const isRegular = isGstEnabled && gstRegistrationType === 'REGULAR';

  // Determine seller state code and buyer place of supply state code
  const sellerStateCode = sellerProfile.stateCode || getStateCode(sellerProfile.gstin) || getStateCode(sellerProfile.state) || '29';
  const sellerStateName = sellerProfile.state || getStateName(sellerStateCode);

  let buyerStateCode = '';
  let buyerStateName = '';

  if (buyerGstin && isValidGSTIN(buyerGstin)) {
    buyerStateCode = buyerGstin.slice(0, 2);
    buyerStateName = getStateName(buyerStateCode);
  } else if (placeOfSupply) {
    buyerStateCode = getStateCode(placeOfSupply);
    buyerStateName = getStateName(placeOfSupply);
  } else {
    buyerStateCode = sellerStateCode;
    buyerStateName = sellerStateName;
  }

  // Intra-state (CGST + SGST) vs Inter-state (IGST)
  const isInterState = isRegular && (sellerStateCode !== buyerStateCode);

  // 1. Calculate unadjusted line items
  let grossItemsTotal = 0;
  const processedItems = items.map((item) => {
    const qty = Math.max(0.01, parseFloat(item.quantity) || 1);
    const unitPrice = parseFloat(item.unitPrice) || 0;
    const lineDiscount = Math.max(0, parseFloat(item.discount) || 0);
    const lineGross = Math.max(0, Number(((qty * unitPrice) - lineDiscount).toFixed(2)));
    grossItemsTotal += lineGross;

    const rateVal = isRegular ? (parseFloat(item.gstRate) || 0) : 0;
    const taxInclusive = item.taxInclusive !== undefined ? Boolean(item.taxInclusive) : true;

    return {
      ...item,
      quantity: qty,
      unitPrice,
      lineGross,
      gstRate: rateVal,
      taxInclusive,
      hsnCode: item.hsnCode || ''
    };
  });

  const totalInvDiscount = Math.min(grossItemsTotal, Math.max(0, parseFloat(invoiceDiscount) || 0));

  // 2. Prorate bill-level discount and compute exact taxable & tax breakdown
  let computedTaxableAmount = 0;
  let computedCgstAmount = 0;
  let computedSgstAmount = 0;
  let computedIgstAmount = 0;
  let computedTotalTax = 0;
  let computedGrandTotal = 0;

  const itemTaxBreakdown = processedItems.map((item) => {
    // Prorate invoice discount proportionally
    const discountRatio = grossItemsTotal > 0 ? (item.lineGross / grossItemsTotal) : 0;
    const itemProratedDiscount = Number((totalInvDiscount * discountRatio).toFixed(2));
    const netLineGross = Math.max(0, Number((item.lineGross - itemProratedDiscount).toFixed(2)));

    let lineTaxable = 0;
    let lineTax = 0;
    let lineTotal = 0;

    if (!isRegular || item.gstRate === 0) {
      // Non-GST or 0% GST rate
      lineTaxable = netLineGross;
      lineTax = 0;
      lineTotal = netLineGross;
    } else if (item.taxInclusive) {
      // Selling price includes tax: Taxable = NetGross / (1 + Rate / 100)
      lineTaxable = Number((netLineGross / (1 + (item.gstRate / 100))).toFixed(2));
      lineTax = Number((netLineGross - lineTaxable).toFixed(2));
      lineTotal = netLineGross;
    } else {
      // Selling price excludes tax: Tax = NetGross * (Rate / 100)
      lineTaxable = netLineGross;
      lineTax = Number((lineTaxable * (item.gstRate / 100)).toFixed(2));
      lineTotal = Number((lineTaxable + lineTax).toFixed(2));
    }

    let cgstRate = 0;
    let cgstAmount = 0;
    let sgstRate = 0;
    let sgstAmount = 0;
    let igstRate = 0;
    let igstAmount = 0;

    if (isRegular && item.gstRate > 0) {
      if (isInterState) {
        igstRate = item.gstRate;
        igstAmount = lineTax;
      } else {
        cgstRate = Number((item.gstRate / 2).toFixed(2));
        sgstRate = Number((item.gstRate / 2).toFixed(2));
        cgstAmount = Number((lineTax / 2).toFixed(2));
        sgstAmount = Number((lineTax - cgstAmount).toFixed(2)); // Ensures penny rounding matches lineTax exactly
      }
    }

    computedTaxableAmount += lineTaxable;
    computedCgstAmount += cgstAmount;
    computedSgstAmount += sgstAmount;
    computedIgstAmount += igstAmount;
    computedTotalTax += lineTax;
    computedGrandTotal += lineTotal;

    return {
      productId: item.productId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      hsnCode: item.hsnCode,
      gstRate: item.gstRate,
      taxInclusive: item.taxInclusive,
      subTotal: lineTotal,
      taxableAmount: lineTaxable,
      cgstRate,
      cgstAmount,
      sgstRate,
      sgstAmount,
      igstRate,
      igstAmount,
      totalTax: lineTax
    };
  });

  computedTaxableAmount = Number(computedTaxableAmount.toFixed(2));
  computedCgstAmount = Number(computedCgstAmount.toFixed(2));
  computedSgstAmount = Number(computedSgstAmount.toFixed(2));
  computedIgstAmount = Number(computedIgstAmount.toFixed(2));
  computedTotalTax = Number(computedTotalTax.toFixed(2));
  computedGrandTotal = Number(computedGrandTotal.toFixed(2));

  // 3. Tax Snapshot for immutable historical audit
  const taxCalculationSnapshot = {
    isGstInvoice: isRegular,
    isComposition,
    isInterState,
    sellerGstin: sellerProfile.gstin || '',
    sellerState: sellerStateName,
    sellerStateCode,
    buyerGstin: buyerGstin || '',
    placeOfSupply: buyerStateName,
    placeOfSupplyCode: buyerStateCode,
    taxableAmount: computedTaxableAmount,
    cgstAmount: computedCgstAmount,
    sgstAmount: computedSgstAmount,
    igstAmount: computedIgstAmount,
    totalTaxAmount: computedTotalTax,
    grandTotal: computedGrandTotal,
    discount: totalInvDiscount,
    calculationTimestamp: new Date().toISOString()
  };

  return {
    isGstInvoice: isRegular,
    isComposition,
    isInterState,
    sellerState: sellerStateName,
    sellerStateCode,
    placeOfSupply: buyerStateName,
    placeOfSupplyCode: buyerStateCode,
    taxableAmount: computedTaxableAmount,
    cgstAmount: computedCgstAmount,
    sgstAmount: computedSgstAmount,
    igstAmount: computedIgstAmount,
    totalTaxAmount: computedTotalTax,
    grandTotal: computedGrandTotal,
    discount: totalInvDiscount,
    items: itemTaxBreakdown,
    taxCalculationSnapshot
  };
};

export default {
  INDIAN_STATES,
  VALID_GST_RATES,
  isValidGSTIN,
  getStateCode,
  getStateName,
  calculateGST
};
