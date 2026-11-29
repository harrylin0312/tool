// Match only within an explicitly reviewed legacy source, never by text or nickname.
export function migrateBookmarks(ids, mappings, sourceRef, messages) {
  if (!/^[a-f0-9]{64}$/.test(sourceRef ?? '') || !Array.isArray(ids)) return [];
  const present = new Set(messages.filter(m => m.nativeId && m.type !== 'system').map(m => m.id));
  const forward = new Map(), reverse = new Map();
  for (const row of mappings) {
    if (row.source_ref !== sourceRef) continue;
    if (!forward.has(row.legacy_id)) forward.set(row.legacy_id, new Set());
    if (!reverse.has(row.object_id)) reverse.set(row.object_id, new Set());
    forward.get(row.legacy_id).add(row.object_id);
    reverse.get(row.object_id).add(row.legacy_id);
  }
  const result = new Set();
  for (const id of ids) {
    const targets = forward.get(id);
    if (targets?.size !== 1) continue;
    const target = targets.values().next().value;
    if (reverse.get(target).size === 1 && present.has(target)) result.add(target);
  }
  return [...result];
}
