/**
 * Enregistrement automatique dans le navigateur (IndexedDB) : chaque
 * projet y est gardé, le dernier ouvert est repris à la prochaine visite. Rien ne quitte la machine.
 */

const DB = 'moderniser';
const STORE = 'travail';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Une transaction menée à son terme ; un disque plein l'interrompt sans erreur de requête (`onabort`). */
async function transact<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function put(key: string, value: unknown): Promise<void> {
  await transact('readwrite', (s) => void s.put(value, key));
}

export function get<T>(key: string): Promise<T | undefined> {
  return transact<T>('readonly', (s) => s.get(key));
}

export async function del(key: string): Promise<void> {
  await transact('readwrite', (s) => void s.delete(key));
}

// ---------------------------------------------------------------- projets

/**
 * Chaque projet est rangé sous son identifiant, et sa fiche à part : la liste
 * se lit sans ouvrir les textes. Le travail enregistré quand l'atelier ne
 * gardait qu'un projet reste où il est, sous `FIRST_PROJECT`.
 */
export interface ProjectInfo {
  id: string;
  title: string;
  words: number;
  /** Mots modernisés. */
  modified: number;
  /** Dernière modification (0 : inconnue). */
  at: number;
}

export const FIRST_PROJECT = 'projet';
const INFO = 'info:';
/** Identifiant du dernier projet ouvert, repris au démarrage. */
const CURRENT = 'courant';

export async function putProject(info: ProjectInfo, data: string): Promise<void> {
  await transact('readwrite', (s) => {
    s.put(data, info.id);
    s.put(info, INFO + info.id);
    s.put(info.id, CURRENT);
  });
}

/** Note qu'un projet est ouvert, sans toucher à son contenu. */
export async function markCurrent(info: ProjectInfo): Promise<void> {
  await transact('readwrite', (s) => {
    s.put(info, INFO + info.id);
    s.put(info.id, CURRENT);
  });
}

export async function deleteProject(id: string): Promise<void> {
  await transact('readwrite', (s) => {
    s.delete(id);
    s.delete(INFO + id);
    const cur = s.get(CURRENT);
    cur.onsuccess = () => {
      if (cur.result === id) s.delete(CURRENT);
    };
  });
}

/** Les projets de ce navigateur, le plus récent en tête. */
export async function listProjects(): Promise<ProjectInfo[]> {
  const list = (await transact<ProjectInfo[]>('readonly', (s) => s.getAll(IDBKeyRange.bound(INFO, INFO + '\uffff')))) ?? [];
  // travail d'avant la liste des projets : il n'a pas encore de fiche
  if (!list.some((p) => p.id === FIRST_PROJECT) && (await transact('readonly', (s) => s.count(FIRST_PROJECT))))
    list.push({ id: FIRST_PROJECT, title: 'Projet précédent', words: 0, modified: 0, at: 0 });
  return list.sort((x, y) => y.at - x.at);
}

export function currentProject(): Promise<string | undefined> {
  return get<string>(CURRENT);
}

/** Propose un fichier au téléchargement. */
export function download(name: string, data: string | Uint8Array, type = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([typeof data === 'string' ? data : (data as BlobPart)], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
