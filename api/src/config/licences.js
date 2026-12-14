// Which translations the API serves. A text is served when its licence is open (public domain, GPL,
// or Creative Commons without the NonCommercial or NoDerivatives terms) or when we own it.
// Restricted and unstated licences stay in the database but are not served.
// To publish one you have permission for, add its code here.
const PERMITTED = ['AOV'];

// SQL condition on a translations table alias
const published = (alias) => `(${alias}.code IN (${PERMITTED.map((c) => `'${c}'`).join(', ')})
  OR (${alias}.license ~* '^(public domain|gpl|creative commons)' AND ${alias}.license !~* '\\y(nc|nd)\\y'))`;

module.exports = { published };
