import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  AppSection,
  BadgeProgressMap,
  CategoryId,
  CraftExplorationProgress,
  CustomCraftConfig,
  ExploreMode,
  MissionLogEntry,
  MissionMilestoneKind,
} from '../types/spacecraft';

export interface CloudChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  persona: string;
  model: string;
  createdAtMs: number;
}

export function toFirestoreDocId(rawId: string): string {
  const cleaned = rawId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || 'item';
}

export async function loadUserCloudState(uid: string): Promise<{
  badgeProgress: BadgeProgressMap;
  missionLog: MissionLogEntry[];
  customCraft: CustomCraftConfig | null;
}> {
  const craftPath = `users/${uid}/craftProgress`;
  const logsPath = `users/${uid}/missionLogs`;
  const customPath = `users/${uid}/customCrafts/default`;

  const badgeProgress: BadgeProgressMap = {};
  try {
    const craftQuery = query(
      collection(db, 'users', uid, 'craftProgress'),
      where('ownerId', '==', uid),
      limit(50)
    );
    const craftSnap = await getDocs(craftQuery);
    craftSnap.forEach((docSnap) => {
      const data = docSnap.data();
      const craftId = typeof data.craftId === 'string' ? data.craftId : docSnap.id;
      badgeProgress[craftId] = {
        partsVisited: Array.isArray(data.partsVisited)
          ? data.partsVisited.filter((x): x is string => typeof x === 'string')
          : [],
        motionVisited: Boolean(data.motionVisited),
        timelineVisited: Boolean(data.timelineVisited),
        storyCompleted: Boolean(data.storyCompleted),
        ...(typeof data.badgeEarnedAt === 'string' && data.badgeEarnedAt
          ? { badgeEarnedAt: data.badgeEarnedAt }
          : {}),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, craftPath);
  }

  const missionLog: MissionLogEntry[] = [];
  try {
    const logsQuery = query(
      collection(db, 'users', uid, 'missionLogs'),
      where('ownerId', '==', uid),
      limit(200)
    );
    const logsSnap = await getDocs(logsQuery);
    logsSnap.forEach((docSnap) => {
      const data = docSnap.data();
      if (typeof data.entryId !== 'string' || typeof data.title !== 'string') return;
      missionLog.push({
        id: data.entryId,
        kind: data.kind as MissionMilestoneKind,
        timestamp: typeof data.timestamp === 'number' ? data.timestamp : Date.now(),
        title: data.title,
        detail: typeof data.detail === 'string' ? data.detail : '',
        ...(typeof data.craftId === 'string' && data.craftId ? { craftId: data.craftId } : {}),
        ...(typeof data.categoryId === 'string' && data.categoryId
          ? { categoryId: data.categoryId as CategoryId }
          : {}),
        ...(typeof data.partId === 'string' && data.partId ? { partId: data.partId } : {}),
        ...(typeof data.section === 'string' && data.section
          ? { section: data.section as AppSection }
          : {}),
        ...(typeof data.exploreMode === 'string' && data.exploreMode
          ? { exploreMode: data.exploreMode as ExploreMode }
          : {}),
      });
    });
    missionLog.sort((a, b) => a.timestamp - b.timestamp);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, logsPath);
  }

  let customCraft: CustomCraftConfig | null = null;
  try {
    const customSnap = await getDoc(doc(db, 'users', uid, 'customCrafts', 'default'));
    if (customSnap.exists()) {
      const d = customSnap.data();
      if (
        typeof d.core === 'string' &&
        typeof d.power === 'string' &&
        typeof d.instrument === 'string' &&
        typeof d.propulsion === 'string'
      ) {
        customCraft = {
          core: d.core,
          power: d.power,
          instrument: d.instrument,
          propulsion: d.propulsion,
        };
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, customPath);
  }

  return { badgeProgress, missionLog, customCraft };
}

export async function saveCraftProgressToCloud(
  uid: string,
  craftId: string,
  progress: CraftExplorationProgress
): Promise<void> {
  const safeCraftId = toFirestoreDocId(craftId);
  const path = `users/${uid}/craftProgress/${safeCraftId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'craftProgress', safeCraftId), {
      ownerId: uid,
      craftId: safeCraftId,
      partsVisited: progress.partsVisited.slice(0, 16).map((p) => p.slice(0, 64)),
      motionVisited: Boolean(progress.motionVisited),
      timelineVisited: Boolean(progress.timelineVisited),
      storyCompleted: Boolean(progress.storyCompleted),
      badgeEarnedAt: (progress.badgeEarnedAt ?? '').slice(0, 64),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveMissionLogEntryToCloud(
  uid: string,
  entry: MissionLogEntry
): Promise<void> {
  const docId = toFirestoreDocId(entry.id);
  const path = `users/${uid}/missionLogs/${docId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'missionLogs', docId), {
      ownerId: uid,
      entryId: entry.id.slice(0, 160),
      kind: entry.kind,
      timestamp: Math.max(1, Math.floor(entry.timestamp)),
      title: (entry.title || 'Mission Milestone').slice(0, 200),
      detail: (entry.detail ?? '').slice(0, 500),
      craftId: (entry.craftId ?? '').slice(0, 64),
      categoryId: (entry.categoryId ?? '').slice(0, 64),
      partId: (entry.partId ?? '').slice(0, 64),
      section: (entry.section ?? '').slice(0, 32),
      exploreMode: (entry.exploreMode ?? '').slice(0, 32),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function clearMissionLogsInCloud(uid: string): Promise<void> {
  const path = `users/${uid}/missionLogs`;
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'missionLogs'), where('ownerId', '==', uid), limit(200))
    );
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveCustomCraftToCloud(
  uid: string,
  config: CustomCraftConfig
): Promise<void> {
  const path = `users/${uid}/customCrafts/default`;
  try {
    await setDoc(doc(db, 'users', uid, 'customCrafts', 'default'), {
      ownerId: uid,
      core: config.core.slice(0, 64),
      power: config.power.slice(0, 64),
      instrument: config.instrument.slice(0, 64),
      propulsion: config.propulsion.slice(0, 64),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function loadChatMessagesFromCloud(uid: string): Promise<CloudChatMessage[]> {
  const path = `users/${uid}/chatMessages`;
  try {
    const q = query(
      collection(db, 'users', uid, 'chatMessages'),
      where('ownerId', '==', uid),
      limit(60)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => {
      const data = d.data();
      const createdAtMs =
        data.createdAt && typeof data.createdAt.toMillis === 'function'
          ? data.createdAt.toMillis()
          : Date.now();
      return {
        id: d.id,
        role: (data.role === 'model' ? 'model' : 'user') as 'user' | 'model',
        text: typeof data.text === 'string' ? data.text : '',
        persona: typeof data.persona === 'string' ? data.persona : 'flight-director',
        model: typeof data.model === 'string' ? data.model : 'gemini-4-hydrogen',
        createdAtMs,
      };
    });
    return items.sort((a, b) => a.createdAtMs - b.createdAtMs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveChatMessageToCloud(
  uid: string,
  msg: {
    id: string;
    role: 'user' | 'model';
    text: string;
    persona: string;
    model: string;
  }
): Promise<void> {
  const docId = toFirestoreDocId(msg.id);
  const path = `users/${uid}/chatMessages/${docId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'chatMessages', docId), {
      ownerId: uid,
      role: msg.role,
      text: msg.text.slice(0, 8000) || '...',
      persona: msg.persona.slice(0, 64),
      model: msg.model.slice(0, 64),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function clearChatMessagesInCloud(uid: string): Promise<void> {
  const path = `users/${uid}/chatMessages`;
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'chatMessages'), where('ownerId', '==', uid), limit(100))
    );
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
