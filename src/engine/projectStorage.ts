import { AnimationClip, SerializedProject } from '../types/rig';

const DB_NAME = 'kinerig_studio_db';
const STORE_NAME = 'projects';
const AUTOSAVE_KEY = 'autosave_v3';

function normalizeClip(raw: Partial<AnimationClip>, fallbackIdx = 0): AnimationClip {
  return {
    id: raw.id || `clip_legacy_${fallbackIdx}`,
    name: raw.name || (raw.activePreset ? `Preset: ${raw.activePreset}` : 'Klip Utama'),
    duration: typeof raw.duration === 'number' && raw.duration > 0 ? raw.duration : 2.0,
    fps: typeof raw.fps === 'number' && raw.fps > 0 ? raw.fps : 30,
    keyframes: Array.isArray(raw.keyframes) ? raw.keyframes : [],
    activePreset: raw.activePreset ?? null,
    expression: raw.expression ?? 'neutral',
    prompt: raw.prompt,
    lipSync: raw.lipSync,
  };
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveAutosaveProject(project: SerializedProject): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(project, AUTOSAVE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Silently ignore if IndexedDB is unavailable in restricted contexts
  }
}

export async function loadAutosaveProject(): Promise<SerializedProject | null> {
  try {
    const db = await openDB();
    const result = await new Promise<SerializedProject | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(AUTOSAVE_KEY);
      req.onsuccess = () => resolve((req.result as SerializedProject | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (result && result.version === 2 && result.imageDataUrl && result.bones?.length > 0) {
      const clip = normalizeClip(result.clip, 0);
      const clips =
        Array.isArray(result.clips) && result.clips.length > 0
          ? result.clips.map((c, idx) => normalizeClip(c, idx))
          : [clip];
      return { ...result, clip, clips };
    }
    return null;
  } catch {
    return null;
  }
}

export async function clearAutosaveProject(): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(AUTOSAVE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export function downloadProjectFile(project: SerializedProject): void {
  const json = JSON.stringify(project);
  const blob = new Blob([json], { type: 'application/json' });
  const baseName = project.fileName.replace(/\.[^.]+$/, '') || 'proyek-kinerig';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${baseName}.kinerig.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function readProjectFile(file: File): Promise<SerializedProject> {
  const text = await file.text();
  const parsed = JSON.parse(text) as Partial<SerializedProject>;
  if (
    !parsed ||
    !parsed.imageDataUrl ||
    !Array.isArray(parsed.bones) ||
    !parsed.mesh ||
    !parsed.clip
  ) {
    throw new Error('Format berkas proyek .kinerig.json tidak valid.');
  }
  const clip = normalizeClip(parsed.clip, 0);
  const clips =
    Array.isArray(parsed.clips) && parsed.clips.length > 0
      ? parsed.clips.map((c, idx) => normalizeClip(c, idx))
      : [clip];

  return {
    version: 2,
    savedAt: parsed.savedAt ?? new Date().toISOString(),
    fileName: parsed.fileName ?? file.name.replace(/\.kinerig\.json$|\.json$/i, '.png'),
    imageDataUrl: parsed.imageDataUrl,
    bgConfig: parsed.bgConfig ?? {
      enabled: false,
      targetColor: [0, 0, 0],
      tolerance: 14,
      feather: 2,
      autoDetected: false,
    },
    meshSettings: parsed.meshSettings ?? { density: 'medium', padding: 5 },
    skinningMethod: parsed.skinningMethod ?? 'dqs',
    physicsEnabledGlobal: parsed.physicsEnabledGlobal ?? true,
    mesh: parsed.mesh,
    bones: parsed.bones,
    ikChains: parsed.ikChains ?? [],
    clip,
    clips,
    eyeBlink: parsed.eyeBlink,
    storySegments: parsed.storySegments,
    stageConfig: parsed.stageConfig,
    subtitleConfig: parsed.subtitleConfig,
    cameraFx: parsed.cameraFx,
  };
}
