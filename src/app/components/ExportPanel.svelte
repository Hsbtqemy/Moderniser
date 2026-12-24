<script lang="ts">
  import { count } from '../format';
  import { atelier as a } from '../state.svelte';
  import { download } from '../storage';
  import { exportDocx, exportOdt, exportPendingTsv, exportPlainText, exportReport, exportTei, exportTeiPair, pendingRows, revisionPreview, saveProfile, writeZip, ODT_TYPE, type RevisionPart } from '../../io';
  import Coherence from './Coherence.svelte';
  import Icon from './Icon.svelte';

  // présentés par usage ; la version (modernisé, original, les deux) se choisit avec les mêmes mots partout où elle a un sens
  type Use = 'lire' | 'relire' | 'tei' | 'txt' | 'tsv' | 'report' | 'profil';
  type Version = 'reg' | 'orig' | 'both';
  interface UseInfo { id: Use; label: string; meta: string; scope: boolean; versions?: Version[]; doc?: boolean }

  const MAIN: UseInfo[] = [
    { id: 'lire', label: 'Lire ou mettre en page', meta: 'document mis en forme, Word ou LibreOffice', scope: true, doc: true, versions: ['reg', 'orig'] },
    { id: 'relire', label: 'Faire relire', meta: 'chaque changement à accepter ou à refuser, dans Word ou LibreOffice', scope: true, doc: true },
    { id: 'tei', label: 'Publier une édition numérique', meta: 'TEI (.xml)', scope: true, versions: ['reg', 'orig', 'both'] },
  ];
  const OTHERS: UseInfo[] = [
    { id: 'txt', label: 'Texte brut', meta: 'sans mise en forme, notes à la fin (.txt)', scope: true, versions: ['reg', 'orig'] },
    { id: 'tsv', label: 'Mots en attente', meta: 'ce qu’il reste à trancher, pour un tableur (.tsv)', scope: true },
    { id: 'report', label: 'Rapport de modernisation', meta: 'règles et bilan, pour la note sur l’établissement du texte (.txt)', scope: false },
    { id: 'profil', label: 'Profil de règles', meta: 'pour reprendre les règles sur un autre texte (.json)', scope: false },
  ];
  const VERSIONS: Record<Version, string> = { reg: 'Modernisé', orig: 'Original', both: 'Les deux' };
  const SUFFIX: Record<Version, string> = { reg: '-modernise', orig: '-original', both: '' };
  const DOCS = {
    docx: { label: 'Word (.docx)', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', make: exportDocx },
    odt: { label: 'OpenDocument (.odt)', type: ODT_TYPE, make: exportOdt },
  };
  type DocFmt = keyof typeof DOCS;
  const VIEW_MAX = 6000;

  let use = $state<Use>('lire');
  let versions = $state<Partial<Record<Use, Version>>>({ lire: 'reg', tei: 'both', txt: 'reg' });
  let docFmt = $state<DocFmt>('docx');
  let twoFiles = $state(false);
  let profId = $state(a.profils[a.profils.length - 1]?.id ?? 'texte');
  let status = $state('');

  const names = $derived(new Map([['formes', a.profileName('formes')], ...a.profils.map((p) => [p.id, p.nom] as const)]));
  const scope = $derived(a.engineScope);
  const base = $derived(a.meta.file + (a.scope === 'all' ? '' : '-extrait'));

  // un document est long à fabriquer sur un gros texte : seulement au téléchargement
  type Data = string | Uint8Array;
  interface Out { name: string; data: Data | (() => Data); type: string; view: string; summary?: string; revisions?: { parts: RevisionPart[]; cut: boolean } }

  const out = $derived.by((): Out | null => {
    void a.rev;
    const e = a.engine;
    if (!e) return null;
    try {
      if (use === 'tei') {
        const v = versions.tei ?? 'both';
        if (v === 'both' && twoFiles) {
          const p = exportTeiPair(e, a.meta, { scope, profileNames: names });
          const zip = writeZip([
            { name: base + SUFFIX.orig + '.xml', data: p.orig },
            { name: base + SUFFIX.reg + '.xml', data: p.reg },
          ]);
          return { name: base + '-tei.zip', data: zip, type: 'application/zip', view: p.reg, summary: 'Une archive : l’original et le modernisé. Aperçu du modernisé :' };
        }
        const x = exportTei(e, a.meta, { scope, mode: v, profileNames: names });
        return { name: base + SUFFIX[v] + '.xml', data: x, type: 'application/xml', view: x, summary: v === 'both' ? 'Chaque mot changé garde ses deux formes, avec la règle ou la correction appliquée.' : undefined };
      }
      if (use === 'lire' || use === 'relire') {
        const v = versions.lire === 'orig' ? 'orig' : 'reg';
        const mode = use === 'relire' ? 'compare' : v;
        return {
          name: base + (use === 'relire' ? '-relecture' : SUFFIX[v]) + '.' + docFmt,
          data: () => DOCS[docFmt].make(e, a.meta, { scope, mode }),
          type: DOCS[docFmt].type,
          view: use === 'relire' ? '' : exportPlainText(e, scope, v),
          revisions: use === 'relire' ? revisionPreview(e, scope, VIEW_MAX) : undefined,
        };
      }
      if (use === 'tsv') {
        const rows = pendingRows(e, scope);
        const x = exportPendingTsv(rows);
        return { name: base + '-en-attente.tsv', data: x, type: 'text/tab-separated-values;charset=utf-8', view: x, summary: count(rows.length, 'proposition non tranchée', 'propositions non tranchées') + '.' };
      }
      if (use === 'report') {
        const x = exportReport(e, a.meta, { profileNames: names });
        return { name: a.meta.file + '-rapport.txt', data: x, type: 'text/plain;charset=utf-8', view: x };
      }
      if (use === 'txt') {
        const v = versions.txt === 'orig' ? 'orig' : 'reg';
        const x = exportPlainText(e, scope, v);
        return { name: base + SUFFIX[v] + '.txt', data: x, type: 'text/plain;charset=utf-8', view: x };
      }
      const info = a.profils.find((p) => p.id === profId) ?? a.profils[0];
      const pf = saveProfile(e, info.id === 'texte' ? { id: 'texte-' + a.meta.file, nom: 'Règles de « ' + a.meta.title + ' »', version: '1' } : info);
      if (info.id === 'texte') pf.regles = e.ruleDefs.filter((r) => !r.prof || r.prof === 'texte').map((r) => ({ ...r, prof: pf.profil.id, off: undefined }));
      const x = JSON.stringify(pf, null, 2);
      return { name: 'profil-' + pf.profil.id + '.json', data: x, type: 'application/json', view: x, summary: count(pf.regles.length, 'règle') + '.' };
    } catch (err) {
      return { name: '', data: '', type: '', view: '', summary: 'Export impossible : ' + (err as Error).message };
    }
  });

  const useInfo = $derived([...MAIN, ...OTHERS].find((u) => u.id === use)!);

  function dl() {
    if (!out || !out.name) return;
    try {
      download(out.name, typeof out.data === 'function' ? out.data() : out.data, out.type);
      status = 'Téléchargé : ' + out.name;
    } catch (err) {
      status = 'Export impossible : ' + (err as Error).message;
    }
  }
</script>

{#snippet choice(u: UseInfo)}
  <label class="fmt"><input type="radio" name="io-use" checked={use === u.id} onchange={() => { use = u.id; status = ''; }} /><span><span class="fl">{u.label}</span><span class="note">{u.meta}</span></span></label>
  {#if use === u.id && (u.versions || u.doc)}
    <div class="sub">
      {#if u.versions}<div role="group" aria-label="Version" class="segs">
        {#each u.versions as v (v)}
          <button type="button" class="seg" aria-pressed={versions[u.id] === v} onclick={() => { versions[u.id] = v; status = ''; }}>{VERSIONS[v]}</button>
        {/each}
      </div>{/if}
      {#if u.doc}
        <div role="group" aria-label="Format" class="segs">
          {#each Object.keys(DOCS) as DocFmt[] as d (d)}
            <button type="button" class="seg" aria-pressed={docFmt === d} onclick={() => { docFmt = d; status = ''; }}>{DOCS[d].label}</button>
          {/each}
        </div>
      {/if}
      {#if u.id === 'tei' && versions.tei === 'both'}
        <label class="two"><input type="checkbox" bind:checked={twoFiles} onchange={() => (status = '')} />En deux fichiers séparés</label>
      {/if}
    </div>
  {:else if use === u.id && u.id === 'profil'}
    <div class="sub">
      <div role="group" aria-label="Profil à exporter" class="segs">
        {#each a.profils as p (p.id)}
          <button type="button" class="seg" aria-pressed={profId === p.id} onclick={() => (profId = p.id)}>{p.nom}</button>
        {/each}
      </div>
    </div>
  {/if}
{/snippet}

<section aria-label="Exporter" class="io">
  <div class="top">
    <h2 class="h2">Exporter</h2>
    <button type="button" class="btn-ghost icon-btn" aria-label="Fermer" onclick={() => (a.side = null)}><Icon name="close" /></button>
  </div>
  <Coherence />
  <fieldset>
    <legend class="sr-only">Usage</legend>
    {#each MAIN as u (u.id)}{@render choice(u)}{/each}
    <details>
      <summary>Autres</summary>
      {#each OTHERS as u (u.id)}{@render choice(u)}{/each}
    </details>
  </fieldset>
  {#if useInfo.scope}<p class="note">Partie exportée : <strong>{a.scopeName(a.scope)}</strong> · se règle à gauche, sous « Travailler sur »</p>{/if}
  {#if out}
    {#if out.summary}<p class="note">{out.summary}</p>{/if}
    {#if out.revisions}
      <pre class="view" aria-label="Aperçu du fichier">{#each out.revisions.parts as p, i (i)}{#if 'fin' in p}<del>{p.orig}</del><ins>{p.fin}</ins>{:else}{p.text}{/if}{/each}{out.revisions.cut ? '\n…' : ''}</pre>
    {:else if out.view}
      <pre class="view" aria-label="Aperçu du fichier">{out.view.slice(0, VIEW_MAX)}{out.view.length > VIEW_MAX ? '\n…' : ''}</pre>
    {/if}
    <div class="btns">
      <button type="button" class="btn-primary" disabled={!out.name} onclick={dl}>Télécharger</button>
      <span class="note">{out.name}</span>
    </div>
  {/if}
  {#if status}<p class={['note', { ok: status.startsWith('Téléchargé') }]} role="status">{status}</p>{/if}
</section>

<style>
  .io { display: flex; flex-direction: column; gap: 8px; }
  .top { display: flex; justify-content: space-between; align-items: center; }
  fieldset { border: 0; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
  .fmt { display: flex; gap: 8px; align-items: flex-start; margin: 0 -8px; padding: 6px 8px; border-radius: 6px; cursor: pointer; }
  .fmt:hover { background: var(--hover); }
  .fmt input { margin-top: 1px; }
  .fmt > span { display: flex; flex-direction: column; }
  .fl { font-size: 13px; font-weight: 500; }
  .fmt .note { margin: 0; }
  .sub { display: flex; flex-direction: column; gap: 6px; margin: 0 0 6px 21px; }
  .two { display: flex; gap: 8px; align-items: center; min-height: 28px; font-size: 13px; cursor: pointer; }
  summary { min-height: 32px; line-height: 32px; font-size: 13px; font-weight: 500; }
  .view del { color: var(--muted); }
  .view ins { color: var(--green); }
  .view { margin: 0; max-height: 300px; overflow: auto; padding: 10px; background: var(--paper-2); border: 1px solid var(--line); border-radius: 6px; font-size: 11px; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; }
  .btns { display: flex; align-items: center; gap: 10px; }
  .btns .note { margin: 0; overflow-wrap: anywhere; }
</style>
