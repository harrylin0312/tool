import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { KAKAO_MCP_DIST, KAKAO_ACCOUNT_CACHE, KAKAO_ROOM_TITLE } = process.env;
if (![KAKAO_MCP_DIST, KAKAO_ACCOUNT_CACHE, KAKAO_ROOM_TITLE].every(Boolean)) {
    throw Error('Set KAKAO_MCP_DIST, KAKAO_ACCOUNT_CACHE and KAKAO_ROOM_TITLE');
}
const moduleAt = file => import(pathToFileURL(resolve(KAKAO_MCP_DIST, 'libs', file)));
const { paths } = await moduleAt('config/paths.js');
const { getDb, closeDb } = await moduleAt('database/connection.js');
paths.accountFile = resolve(KAKAO_ACCOUNT_CACHE);
const [mode, statePath, anchorMode] = process.argv.slice(2);
if (!['seed', 'resume'].includes(mode) || !statePath ||
    (anchorMode !== undefined && (mode !== 'seed' || anchorMode !== '--historical-anchor'))) {
    throw Error('Usage: probe.mjs seed|resume PRIVATE_STATE [--historical-anchor]');
}
const db = getDb();
const name = KAKAO_ROOM_TITLE;
const binding = db.prepare(`SELECT CAST(r.chatId AS TEXT) chat, CAST(r.linkId AS TEXT) link
    FROM NTChatRoom r JOIN NTOpenLink o ON o.linkId=r.linkId WHERE o.linkName=? AND r.linkId>0`).all(name);
if (binding.length !== 1) throw Error('Room binding missing or ambiguous');
const { chat, link } = binding[0];
const dbIdentity = JSON.parse(readFileSync(paths.accountFile, 'utf8')).databaseFile;
const signature = createHash('sha256').update(JSON.stringify([dbIdentity, chat, link])).digest('hex');

const historical = db.prepare('SELECT CAST(logId AS TEXT) AS id FROM NTChatMessage WHERE chatId=? ORDER BY logId DESC LIMIT 1 OFFSET 10');
const countThrough = db.prepare('SELECT COUNT(*) AS count FROM NTChatMessage WHERE chatId=? AND logId<=?');
const upper = db.prepare('SELECT CAST(COALESCE(MAX(logId),0) AS TEXT) AS id, COUNT(*) AS count FROM NTChatMessage WHERE chatId=?');
const pages = db.prepare(`SELECT CAST(logId AS TEXT) id, scope, status, revision, type,
    CAST(NULLIF(threadId,0) AS TEXT) thread, attachment, message, subType, contentFlag
    FROM NTChatMessage WHERE chatId=? AND logId>? AND logId<=? ORDER BY logId LIMIT 128`);
const threadRows = db.prepare(`SELECT CAST(threadId AS TEXT) id, CAST(lastLogId AS TEXT) tail, count
    FROM NTChatThread WHERE chatId=?`);
const recallRows = db.prepare(`SELECT COUNT(DISTINCT target.logId) AS count
    FROM NTChatMessage feed JOIN NTChatMessage target ON target.chatId=feed.chatId
    AND target.logId=CASE WHEN json_valid(feed.message) THEN json_extract(feed.message,'$.logId') END
    WHERE feed.chatId=? AND feed.type=0 AND feed.status=5
    AND CASE WHEN json_valid(feed.message) THEN
        json_extract(feed.message,'$.feedType')=14 AND json_extract(feed.message,'$.hidden')=1
    ELSE 0 END`);
const compare = (left, right) => BigInt(left) < BigInt(right);
function scan(start, end) {
    const rows = [];
    let cursor = start;
    for (;;) {
        const page = pages.all(chat, cursor, end);
        if (!page.length) return rows;
        for (const row of page) {
            if (!compare(cursor, row.id) || compare(end, row.id)) throw Error('Invalid page order');
            cursor = row.id;
            rows.push(row);
        }
    }
}
const digest = row => createHash('sha256').update(JSON.stringify(row)).digest('hex');
const capture = db.transaction(prior => {
    const currentBound = upper.get(chat);
    const anchor = anchorMode ? historical.get(chat)?.id : undefined;
    if (anchorMode && !anchor) throw Error('Insufficient historical rows');
    const bound = anchor ? {id:anchor,count:countThrough.get(chat,anchor).count} : currentBound;
    if (prior && compare(bound.id, prior.cursor)) throw Error('Source high-water regressed');
    const rows = scan('0', bound.id);
    if (rows.length !== bound.count || upper.get(chat).id !== currentBound.id) throw Error('Snapshot inconsistent');
    const delta = prior ? scan(prior.cursor, bound.id) : [];
    const expected = prior ? rows.filter(row => compare(prior.cursor, row.id)) : [];
    if (JSON.stringify(delta.map(row=>row.id)) !== JSON.stringify(expected.map(row=>row.id))) throw Error('Snapshot and increment differ');
    const scopes = {}, statuses = {}, revisions = {};
    const threads = threadRows.all(chat);
    const knownThreads = new Set(threads.map(row=>row.id));
    const ids = new Set(rows.map(row=>row.id));
    const current = {};
    const auditFloor = prior ? Object.keys(prior.rows).sort((a,b)=>compare(a,b)?-1:1).at(-256) ?? '0' : '0';
    const reconciled = prior ? scan(auditFloor, prior.cursor) : [];
    const boundedExpected = prior ? rows.filter(row=>compare(auditFloor,row.id)&&!compare(prior.cursor,row.id)) : [];
    if (JSON.stringify(reconciled) !== JSON.stringify(boundedExpected)) throw Error('Bounded reconcile disagreed with fixed view');
    let members=0, missingThread=0, replies=0, resolved=0, changed=0, absent=0;
    for (const row of rows) {
        scopes[row.scope]=(scopes[row.scope]??0)+1;
        statuses[row.status]=(statuses[row.status]??0)+1;
        revisions[row.revision]=(revisions[row.revision]??0)+1;
        if(row.thread) { members++; if(!knownThreads.has(row.thread)) missingThread++; }
        const target = row.attachment?.match(/"src_logId"\s*:\s*(\d+)/)?.[1];
        if(target) { replies++; if(ids.has(target)) resolved++; }
        current[row.id]=digest(row);
        if(prior?.rows[row.id] && prior.rows[row.id]!==current[row.id]) changed++;
    }
    if(prior) absent=Object.keys(prior.rows).filter(id=>!Object.hasOwn(current,id)).length;
    return {
        evidence:{mode,historicalAnchor:Boolean(anchor),uniqueNativeRoom:true,snapshotRows:rows.length,deltaRows:delta.length,
            fixedViewVerified:true,scopes,statuses,revisions,threads:knownThreads.size,threadMembers:members,
            membersWithoutThreadRow:missingThread,referenceIds:replies,resolvedReferences:resolved,
            confirmedRecallTargets:anchor ? null : recallRows.get(chat).count,
            threadTailsPresent:threads.filter(row=>ids.has(row.tail)).length,
            boundedReconcileRows:reconciled.length,olderChanged:changed,previousRowsMissing:absent},
        state:{signature,cursor:bound.id,rows:current},
    };
});

try {
    const prior = mode==='resume' ? JSON.parse(readFileSync(statePath,'utf8')) : null;
    if(prior && prior.signature!==signature) throw Error('Room/source binding changed');
    const { evidence, state } = capture(prior);
    if(mode==='seed') {
        writeFileSync(statePath,JSON.stringify(state),{flag:'wx',mode:0o600});
    }
    console.log(JSON.stringify(evidence));
} finally {
    closeDb();
}
