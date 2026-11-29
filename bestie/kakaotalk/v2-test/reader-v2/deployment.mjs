// Set at deployment time. HTTPS directory containing manifest.json and blocks/.
// Relative path supports colocated deployment; an absolute URL supports a separate data host.
// Remote host must permit CORS GET requests. Never put a secret in this file.
export const DATA_BASE='../data/';

// Reviewed native author ID strings, keyed by dataset. No display-name inference.
export const SPECIAL_AUTHOR_IDS=Object.freeze({'b1a3c1d9a1849daaf9a09a4808e1c139':'980000011'});

// Optional reviewed alias source for each dataset, with the same-origin prior
// localStorage key containing an array of legacy bookmark IDs.
export const LEGACY_BOOKMARK_SOURCES=Object.freeze({});
