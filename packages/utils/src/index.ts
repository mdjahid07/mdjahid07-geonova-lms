/** Shared helpers used across api / web / workers. */

/** Money is always stored and passed as integer paise. Never float. */
export const rupeesToPaise = (rupees: number): number => Math.round(rupees * 100);
export const paiseToRupees = (paise: number): number => paise / 100;
export const formatINR = (paise: number): string =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(paise / 100);

/** URL-safe slug from a title. */
export const slugify = (input: string): string =>
  input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** Certificate id: GNA-2026-QGIS-000123 */
export const certificateId = (
  courseCode: string,
  seq: number,
  year = new Date().getFullYear(),
): string => `GNA-${year}-${courseCode.toUpperCase()}-${String(seq).padStart(6, '0')}`;
