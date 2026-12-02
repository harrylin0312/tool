// Set at deployment time. HTTPS directory containing manifest.json and blocks/.
// Relative path supports colocated deployment; an absolute URL supports a separate data host.
// Remote host must permit CORS GET requests. Never put a secret in this file.
export const DATA_BASE='./data/';

// Reviewed stable author keys (or legacy native IDs), keyed by dataset. No display-name inference.
export const SPECIAL_AUTHOR_IDS=Object.freeze({});

// Optional reviewed alias source for each dataset, with the same-origin prior
// localStorage key containing an array of legacy bookmark IDs.
export const LEGACY_BOOKMARK_SOURCES=Object.freeze({});

export const REVIEWED_AVATARS = Object.freeze({});
