<script lang="ts">
  import { count } from '../format';
  import { atelier as a } from '../state.svelte';
  import { download } from '../storage';
  import { exportDocx, exportPendingTsv, exportPlainText, exportReport, exportTei, exportTeiPair, pendingRows, saveProfile, writeZip, type DocxMode } from '../../io';
  import Coherence from './Coherence.svelte';
  import Icon from './Icon.svelte';

  type Fmt = 'tei' | 'docx' | 'tsv' | 'report' | 'txt' | 'profil';
  let fmt = $state<Fmt>('tei');
  let teiMode = $state<'both' | 'pair' | 'reg'>('both');
  let docxMode = $state<DocxMode>('compare');
  let profId = $state(a.profils[a.profils.length - 1]?.id ?? 'texte');
  let status = $state('');

  const FMTS: Array<{ id: Fmt; label: string; meta: string; scope: boolean }> = [
    { id: 'tei', label: 'TEI', meta: 'original et version modernisée, mot à mot (.xml)', scope: true },
    { id: 'docx', label: 'Word', meta: 'styles, vraies notes ; version comparée en révisions (.docx)', scope: true },
    { id: 'tsv', label: 'Mots en attente', meta: 'propositions non tranchées, avec contexte (.tsv, tableur)', scope: true },
    { id: 'report', label: 'Rapport de modernisation', meta: 'règles, mots touchés, bilan (.txt)', scope: false },
    { id: 'txt', label: 'Texte modernisé', meta: 'texte brut, notes à la fin (.txt)', scope: true },
    { id: 'profil', label: 'Profil de règles', meta: 'pour réutiliser les règles sur un autre texte (.json)', scope: false },
  ];

  const names = $derived(new Map([['formes', a.profileName('formes')], ...a.profils.map((p) => [p.id, p.nom] as const)]));
  const scope = $derived(a.engineScope);
  const base = $derived(a.meta.file + (a.scope === 'all' ? '' : '-extrait'));

  const out = $derived.by((): { name: string; data: string | Uint8Array; type: string; view: string; summary: string } | null => {
    void a.rev;
    const e = a.engine;
    if (!e) return null;
    try {
      if (fmt === 'tei') {
        if (teiMode === 'pair') {
          const p = exportTeiPair(e, a.meta, { scope, profileNames: names });
          const zip = writeZip([
            { name: base + '-original.xml', data: p.orig },
            { name: base + '-modernise.xml', data: p.reg },
          ]);
          return { name: base + '-tei.zip', data: zip, type: 'application/zip', view: p.reg, summary: 'Deux fichiers TEI dans une archive : la transcription de l’original et la version modernisée.' };
        }
        const x = exportTei(e, a.meta, { scope, mode: teiMode, profileNames: names });
        return { name: base + (teiMode === 'reg' ? '-modernise' : '') + '.xml', data: x, type: 'application/xml', view: x, summary: teiMode === 'both' ? 'Un fichier : chaque mot changé garde sa forme d’origine et sa forme modernisée, avec la règle ou la correction qui l’a produite.' : 'Version modernisée seule.' };
      }
      if (fmt === 'docx') {
        const d = exportDocx(e, a.meta, { scope, mode: docxMode });
        const view = exportPlainText(e, scope);
        const s = { reg: 'Version modernisée.', orig: 'Transcription de l’original.', compare: 'Version comparée : chaque changement est une révision Word, à accepter ou refuser dans Word.' }[docxMode];
        return { name: base + (docxMode === 'reg' ? '-modernise' : docxMode === 'orig' ? '-original' : '-compare') + '.docx', data: d, type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', view, summary: s + ' Styles Titre 1 à 3, Citation, Vers ; notes de bas de page.' };
      }
      if (fmt === 'tsv') {
        const rows = pendingRows(e, scope);
        const x = exportPendingTsv(rows);
        return { name: base + '-en-attente.tsv', data: x, type: 'text/tab-separated-values;charset=utf-8', view: x, summary: count(rows.length, 'proposition non tranchée', 'propositions non tranchées') + '.' };
      }
      if (fmt === 'report') {
        const x = exportReport(e, a.meta, { profileNames: names });
        return { name: a.meta.file + '-rapport.txt', data: x, type: 'text/plain;charset=utf-8', view: x, summary: 'Pour la note sur l’établissement du texte.' };
      }
      if (fmt === 'txt') {
        const x = exportPlainText(e, scope);
        return { name: base + '-modernise.txt', data: x, type: 'text/plain;charset=utf-8', view: x, summary: 'Texte brut modernisé.' };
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

  const VIEW_MAX = 6000;
  const fmtInfo = $derived(FMTS.find((f) => f.id === fmt)!);

  function dl() {
    if (!out || !out.name) return;
    download(out.name, out.data, out.type);
    status = 'Téléchargé : ' + out.name;
  }
</script>

<section aria-label="Exporter" class="io">
  <div class="top">
    <h2 class="h2">Exporter</h2>
    <button type="button" class="btn-ghost icon-btn" aria-label="Fermer" onclick={() => (a.side = null)}><Icon name="close" /></button>
  </div>
  <Coherence />
  <fieldset>
    <legend class="sr-only">Format</legend>
    {#each FMTS as f (f.id)}
      <label class="fmt"><input type="radio" name="io-fmt" checked={fmt === f.id} onchange={() => { fmt = f.id; status = ''; }} /><span><span class="fl">{f.label}</span><span class="note">{f.meta}</span></span></label>
    {/each}
  </fieldset>
  {#if fmt === 'tei'}
    <div role="group" aria-label="Fichiers TEI" class="segs">
      <button type="button" class="seg" aria-pressed={teiMode === 'both'} onclick={() => (teiMode = 'both')}>Un fichier</button>
      <button type="button" class="seg" aria-pressed={teiMode === 'pair'} onclick={() => (teiMode = 'pair')}>Deux fichiers</button>
      <button type="button" class="seg" aria-pressed={teiMode === 'reg'} onclick={() => (teiMode = 'reg')}>Modernisé seul</button>
    </div>
  {:else if fmt === 'docx'}
    <div role="group" aria-label="Version Word" class="segs">
      <button type="button" class="seg" aria-pressed={docxMode === 'compare'} onclick={() => (docxMode = 'compare')}>Comparée</button>
      <button type="button" class="seg" aria-pressed={docxMode === 'reg'} onclick={() => (docxMode = 'reg')}>Modernisée</button>
      <button type="button" class="seg" aria-pressed={docxMode === 'orig'} onclick={() => (docxMode = 'orig')}>Original</button>
    </div>
  {:else if fmt === 'profil'}
    <div role="group" aria-label="Profil à exporter" class="segs">
      {#each a.profils as p (p.id)}
        <button type="button" class="seg" aria-pressed={profId === p.id} onclick={() => (profId = p.id)}>{p.nom}</button>
      {/each}
    </div>
  {/if}
  {#if fmtInfo.scope}<p class="note">Partie exportée : <strong>{a.scopeName(a.scope)}</strong> · se règle à gauche, sous « Travailler sur »</p>{/if}
  {#if out}
    <p class="note">{out.summary}</p>
    <pre class="view" aria-label="Aperçu du fichier">{out.view.slice(0, VIEW_MAX)}{out.view.length > VIEW_MAX ? '\n…' : ''}</pre>
    <div class="btns">
      <button type="button" class="btn-primary" disabled={!out.name} onclick={dl}>Télécharger</button>
      <span class="note">{out.name}</span>
    </div>
  {/if}
  {#if status}<p class="note ok" role="status">{status}</p>{/if}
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
  .view { margin: 0; max-height: 300px; overflow: auto; padding: 10px; background: var(--paper-2); border: 1px solid var(--line); border-radius: 6px; font-size: 11px; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; }
  .btns { display: flex; align-items: center; gap: 10px; }
  .btns .note { margin: 0; overflow-wrap: anywhere; }
</style>
