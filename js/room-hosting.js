export const ROOM_CODE_RE = /^[A-Z0-9_-]{3,20}$/;
export const ROOM_TTL_MS = 48 * 3600000;

export function openHostedRoom(runTransaction, db, ref, uid) {
    return runTransaction(db, async (transaction) => {
        const existing = await transaction.get(ref);
        const room = existing.data();
        if (existing.exists() && room.status !== 'ended') {
            return room.status !== 'deleting' && room.hostUid === uid ? room : null;
        }
        const now = Date.now();
        const newRoom = {
            hostUid: uid, status: 'active', activeCount: 1,
            expireAt: new Date(now + ROOM_TTL_MS), updatedAt: now,
            currentSongId: '', activeSection: '', setlist: [],
            hostForceFollow: true, liveStageEnabled: false, transposeOffset: 0, songBpm: 120
        };
        transaction.set(ref, newRoom);
        return newRoom;
    });
}
