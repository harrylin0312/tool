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

// Matches the P2 source reference derived from ["local-bilingual-html"].
const reviewedSource='0b418c51f8f75174621121c662bfd2a7bd083fd18a26f70d36b2dc8464c6cd83';
const legacyId=value=>typeof value==='string'&&/^m\d{1,40}$/.test(value);
export const MAX_BOOKMARK_IMPORT_BYTES=64*1024;

export function resolveBookmarkImport(packet,dataset,mappings,messages) {
  if(!packet || packet.version!==1 || packet.dataset!==dataset ||
    !/^[a-f0-9]{32}$/.test(dataset) || !Array.isArray(packet.legacyIds) ||
    !packet.legacyIds.length || packet.legacyIds.length>1024 || !packet.legacyIds.every(legacyId) ||
    !Array.isArray(packet.pairs) || packet.pairs.length>packet.legacyIds.length){
    throw Error('無法辨識這個聊天室的舊收藏遷移檔');
  }
  let origin;
  try{origin=new URL(packet.origin);}catch{throw Error('舊收藏來源無效');}
  if(origin.protocol!=='https:'||origin.origin!==packet.origin||
      typeof packet.path!=='string'||!/^\/(?!\/)[^?#]*$/.test(packet.path)){
    throw Error('舊收藏來源無效');
  }
  const requested=new Set(packet.legacyIds), targets=new Map(), localIds=new Set();
  for(const pair of packet.pairs){
    if(!Array.isArray(pair)||pair.length!==2||!requested.has(pair[0])||!legacyId(pair[1])||
        targets.has(pair[0])||localIds.has(pair[1])){
      throw Error('舊收藏遷移檔有重複或不明的對照');
    }
    targets.set(pair[0],pair[1]);
    localIds.add(pair[1]);
  }
  const matched=migrateBookmarks([...localIds],mappings,reviewedSource,messages);
  return {matched,unresolved:requested.size-matched.length};
}
