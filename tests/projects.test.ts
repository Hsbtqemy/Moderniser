import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { when } from '../src/app/format';
import { Atelier, SAMPLE_PROJECT } from '../src/app/state.svelte';
import { get, listProjects, put } from '../src/app/storage';

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  // le lexique fourni n'a rien à faire ici
  vi.spyOn(Atelier.prototype, 'loadBundledLexicon').mockResolvedValue();
});

const text = (a: Atelier, t: string, title: string) => a.start(() => a.newProject([{ role: 'p', runs: [{ t, f: '' }] }], { title, file: 'f' }));

const reload = async () => {
  const a = new Atelier();
  await a.restore();
  return a;
};

describe('projets gardés dans le navigateur', () => {
  it('travail d’avant la liste des projets : repris tel quel, et gardé quand on en commence un autre', async () => {
    const old = new Atelier();
    old.newProject([{ role: 'p', runs: [{ t: 'roy loy', f: '' }] }], { title: 'Ancien', file: 'a' });
    old.engine!.setManual(0, 'roi');
    const raw = JSON.stringify(old.projectData());
    await put('projet', raw);

    const a = await reload();
    expect(a.textTitle).toBe('Ancien');
    expect(a.engine!.form(0)).toBe('roi');
    expect(await get('projet')).toBe(raw);

    await text(a, 'foy', 'Nouveau');
    await a.goHome();
    expect(a.projects.map((p) => p.title).sort()).toEqual(['Ancien', 'Nouveau']);
    expect(await get('projet')).toBe(raw);

    const b = await reload();
    expect(b.textTitle).toBe('Nouveau');
    await b.openStored('projet');
    expect(b.engine!.form(0)).toBe('roi');
    expect((await reload()).textTitle).toBe('Ancien');
  });

  it('travail illisible : signalé, laissé en place', async () => {
    await put('projet', '{');
    const a = await reload();
    expect(a.engine).toBeNull();
    expect(a.notice).toContain('n’a pas pu être repris');
    await text(a, 'foy', 'Nouveau');
    await a.goHome();
    expect(a.projects.length).toBe(2);
    expect(await get('projet')).toBe('{');
  });

  it('un changement tout juste fait n’est pas perdu en passant à un autre projet', async () => {
    const a = await reload();
    await text(a, 'roy', 'Un');
    const one = a.projectId;
    await text(a, 'loy', 'Deux');
    await a.openStored(one);
    a.engine!.setManual(0, 'roi');
    a.touch();
    await text(a, 'foy', 'Trois');
    await a.openStored(one);
    expect(a.engine!.form(0)).toBe('roi');
    expect((await listProjects()).length).toBe(3);
  });

  it('un projet que le navigateur ne peut pas garder n’est quitté qu’une fois téléchargé', async () => {
    const a = await reload();
    await text(a, 'roy', 'Un');
    globalThis.indexedDB = { open: () => { throw new Error('refusé'); } } as unknown as IDBFactory;
    expect(await text(a, 'loy', 'Deux')).toBe(false);
    expect(a.textTitle).toBe('Un');
    expect(a.notice).toContain('téléchargez-le');
    await a.downloaded();
    expect(await text(a, 'loy', 'Deux')).toBe(true);
  });

  it('supprimer le projet ouvert : il ne revient pas, les autres restent', async () => {
    const a = await reload();
    await text(a, 'roy', 'Un');
    await text(a, 'loy', 'Deux');
    await a.goHome();
    a.touch();
    await a.removeProject(a.projectId);
    expect(a.engine).toBeNull();
    expect(a.projects.map((p) => p.title)).toEqual(['Un']);
    const b = await reload();
    expect(b.engine).toBeNull();
    expect(b.projects.map((p) => p.title)).toEqual(['Un']);
  });

  it('l’exemple n’a qu’un projet ; un fichier de projet en fait un de plus', async () => {
    const a = await reload();
    await a.startSample();
    const data = JSON.parse(JSON.stringify(a.projectData()));
    await a.goHome();
    await a.startSample();
    expect(a.projectId).toBe(SAMPLE_PROJECT);
    await a.start(() => a.openProject(data));
    await a.goHome();
    expect(a.projects.length).toBe(2);
  });
});

it('dates de la liste', () => {
  const now = new Date(2026, 11, 24, 10, 0).getTime();
  expect(when(new Date(2026, 11, 24, 9, 5).getTime(), now)).toBe('aujourd’hui à 09:05');
  expect(when(new Date(2026, 11, 23, 23, 59).getTime(), now)).toBe('hier à 23:59');
  expect(when(new Date(2026, 11, 3).getTime(), now)).toBe('le 3 décembre 2026');
});
