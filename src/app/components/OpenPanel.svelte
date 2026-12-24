<script lang="ts">
  import { count } from '../format';
  import { atelier as a, type OpenTab } from '../state.svelte';
  import { applyRoles, readTextFile, ROLE_NAMES, type ImportResult, type ProfileFile, type ProfileUpdatePlan, type RoleChoice, type SourceBlock } from '../../io';
  import { gunzipIfNeeded, lexiconLines } from '../lexicon-data';
  import Icon from './Icon.svelte';

  type Tab = OpenTab;
  // l'onglet demandé (accueil, lexique…) ; ensuite, celui qu'on choisit ici
  let tab = $state<Tab>((a.side?.kind === 'open' && a.side.tab) || 'texte');
  let err = $state('');
  // reprendre dans le nouveau projet les règles de celui qui est ouvert
  let withRules = $state(false);
  const ownRules = $derived.by(() => {
    void a.rev;
    return a.reusableRules();
  });
  let busy = $state(false);

  // texte
  let imp = $state.raw<ImportResult | null>(null);
  let roles = $state<Record<string, RoleChoice>>({});
  const blocs = $derived(imp ? applyRoles(imp.parsed, roles) : []);
  const ROLE_OPTS: RoleChoice[] = ['h1', 'h2', 'h3', 'p', 'quote', 'l', 'ignore'];
  const roleOf = (b: SourceBlock) => (b.role === 'head' ? ROLE_NAMES[('h' + (b.level ?? 1)) as RoleChoice] : ROLE_NAMES[b.role as RoleChoice | 'note']);
  const STRUCT_MAX = 40;

  // profil
  let prof = $state.raw<{ file: ProfileFile; plan: ProfileUpdatePlan | null } | null>(null);

  // projet
  let proj = $state.raw<unknown>(null);
  let projInfo = $state('');

  // lexique
  let lex = $state.raw<{ name: string; words: string[] } | null>(null);

  const texts: Record<Tab, string> = {
    texte: 'Le texte à moderniser : Word (.docx), OpenDocument (.odt), TEI (.xml) ou texte (.txt). Titres, paragraphes, citations, vers, notes, italique, gras et exposants sont repris.',
    projet: 'Un projet téléchargé (.moderniser.json) : texte, règles, décisions, journal et relecture.',
    profil: 'Un profil de règles (.json). S’il est déjà chargé, ses changements sont montrés avant la mise à jour.',
    lexique: 'Remplace le lexique fourni : une forme par ligne (.txt ou .gz), la plus fréquente d’abord parmi celles qui ne diffèrent que par les accents. Gardé dans ce navigateur, pas dans le projet.',
  };
  const loaded = $derived.by(() => {
    void a.rev;
    return a.profils.filter((p) => p.id !== 'texte').map((p) => ({ ...p, n: a.engine?.ruleDefs.filter((r) => r.prof === p.id).length ?? 0 }));
  });
  const accept: Record<Tab, string> = { texte: '.docx,.odt,.xml,.txt', projet: '.json', profil: '.json', lexique: '.txt,.gz' };

  function clear() {
    err = '';
    imp = null;
    prof = null;
    proj = null;
    lex = null;
    roles = {};
  }

  async function onFile(e: Event) {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    if (!f) return;
    clear();
    busy = true;
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      if (tab === 'texte') {
        imp = await readTextFile(f.name, bytes);
        roles = Object.fromEntries(imp.report.styles.map((s) => [s.name, s.guess]));
      } else if (tab === 'lexique') {
        const words = lexiconLines(await gunzipIfNeeded(bytes)).map((s) => s.trim()).filter(Boolean);
        if (!words.length) throw new Error('Fichier vide.');
        lex = { name: f.name, words };
      } else {
        const data = JSON.parse(new TextDecoder().decode(bytes));
        if (tab === 'projet') {
          if (data?.format !== 'moderniser/projet') throw new Error('Ce fichier n’est pas un projet Moderniser.');
          proj = data;
          const n = data.texte?.blocs?.length ?? 0;
          projInfo = (data.texte?.meta?.title ?? 'Sans titre') + ' · ' + count(n, 'bloc') + ' · ' + count(data.regles?.length ?? 0, 'règle') + ' · ' + count(data.etat?.journal?.length ?? 0, 'opération');
        } else {
          if (!a.engine) throw new Error('Ouvrez d’abord un texte : le profil s’y ajoutera.');
          prof = a.planProfile(data);
        }
      }
    } catch (x) {
      err = (x as Error).message;
    } finally {
      busy = false;
      input.value = '';
    }
  }

  async function adopt() {
    err = '';
    try {
      if (tab === 'texte' && imp) {
        const { meta } = imp;
        const [bl, rules, profils] = [blocs, withRules ? ownRules.map((r) => ({ ...r })) : [], withRules ? a.profils : undefined];
        if (!(await a.start(() => a.newProject(bl, meta, rules, profils)))) return;
      } else if (tab === 'projet' && proj) {
        const data = proj;
        if (!(await a.start(() => a.openProject(data)))) return;
      }
      else if (tab === 'profil' && prof) a.adoptProfile(prof.file, prof.plan);
      else if (tab === 'lexique' && lex) void a.setLexicon(lex.name, lex.words);
      clear();
      a.side = null;
    } catch (x) {
      err = (x as Error).message;
    }
  }

  const pick = (t: Tab) => {
    tab = t;
    clear();
  };
  const TITLE: Record<Tab, string> = { texte: 'Nouveau projet', projet: 'Ouvrir un fichier de projet', profil: 'Profil ou lexique', lexique: 'Profil ou lexique' };

  const KIND_LABEL = { ajoutee: 'Ajoutée', 'modifiee-effet': 'Modifiée', 'modifiee-description': 'Description', retiree: 'Retirée' } as const;
</script>

<section aria-label={TITLE[tab]} class="io">
  <div class="top">
    <h2 class="h2">{TITLE[tab]}</h2>
    <button type="button" class="btn-ghost icon-btn" aria-label="Fermer" onclick={() => (a.side = null)}><Icon name="close" /></button>
  </div>
  {#if tab === 'profil' || tab === 'lexique'}
    <div role="group" aria-label="Que voulez-vous charger ?" class="segs">
      {#each [['profil', 'Profil de règles'], ['lexique', 'Lexique']] as [id, label] (id)}
        <button type="button" class="seg" aria-pressed={tab === id} onclick={() => pick(id as Tab)}>{label}</button>
      {/each}
    </div>
  {/if}
  <p class="note">{texts[tab]}</p>
  <label class="btn file">Choisir un fichier…<input class="sr-only" type="file" accept={accept[tab]} onchange={onFile} /></label>
  {#if tab === 'profil' && loaded.length && !prof}
    <dl class="dl">
      {#each loaded as p (p.id)}<div><dt>{p.nom}{p.version ? ' · v' + p.version : ''}</dt><dd>{count(p.n, 'règle')}</dd></div>{/each}
    </dl>
  {:else if tab === 'lexique' && !lex}
    <p class="note">{a.lexiconStatus === 'chargement' ? 'Chargement du lexique…' : a.lexiconName ? 'En service : ' + a.lexiconName + ', ' + count(a.lexicon.size, 'forme') + '.' : 'Aucun lexique en service.'}</p>
    {#if !a.lexiconBundled && a.lexiconStatus !== 'chargement'}<button type="button" class="btn-link" onclick={() => a.useBundledLexicon()}>Revenir au lexique fourni</button>{/if}
  {/if}
  {#if busy}<p class="note">Lecture…</p>{/if}
  {#if err}<p class="note bad" role="alert">{err}</p>{/if}

  {#if imp}
    <h3 class="kicker">Vérification avant ouverture</h3>
    <dl class="dl">
      {#each imp.report.rows as rw (rw.k)}<div><dt>{rw.k}</dt><dd>{rw.v}</dd></div>{/each}
    </dl>
    {#if imp.report.styles.length}
      <div class="kicker">Styles et rôles</div>
      <p class="note">Rôle de chaque style, deviné d’après son nom : corrigez au besoin.</p>
      {#each imp.report.styles as sr (sr.name)}
        <div class="srow">
          <div class="sl">
            <div>{sr.name} <span class="note">· {sr.n}</span></div>
            <div class="serif sample">{sr.sample}</div>
          </div>
          <select class="field" value={roles[sr.name]} onchange={(e) => (roles = { ...roles, [sr.name]: (e.target as HTMLSelectElement).value as RoleChoice })} aria-label={'Rôle du style ' + sr.name}>
            {#each ROLE_OPTS as o (o)}<option value={o}>{ROLE_NAMES[o]}</option>{/each}
          </select>
        </div>
      {/each}
    {/if}
    <div class="kicker">Structure obtenue</div>
    {#each blocs.slice(0, STRUCT_MAX) as sb, i (i)}
      <div class="struct"><span class="role">{roleOf(sb)}</span><span class="serif st">{sb.runs.map((r) => ('t' in r ? r.t : '[' + r.call + ']')).join('').slice(0, 90)}</span></div>
    {/each}
    {#if blocs.length > STRUCT_MAX}<p class="note">… et {count(blocs.length - STRUCT_MAX, 'autre bloc', 'autres blocs')}.</p>{/if}
    {#if imp.report.chars.length}
      <div class="kicker">Caractères à surveiller</div>
      {#each imp.report.chars as ch (ch.c)}
        <div class="struct"><span><span class="serif ch">{ch.c}</span> {ch.name}</span><span class="note">{ch.n}</span></div>
      {/each}
    {/if}
    {#each imp.report.warns as wn (wn)}<p class="note warn">{wn}</p>{/each}
    {#if ownRules.length}<label class="reuse"><input type="checkbox" bind:checked={withRules} />Reprendre {ownRules.length > 1 ? 'les ' + count(ownRules.length, 'règle') : 'la règle'} de « {a.textTitle} »</label>{/if}
    <div class="btns"><button type="button" class="btn-primary" disabled={!blocs.length} onclick={adopt}>Commencer ce projet</button><button type="button" class="btn" onclick={clear}>Annuler</button></div>
  {/if}

  {#if proj}
    <p class="serif big">{projInfo}</p>
    <div class="btns"><button type="button" class="btn-primary" onclick={adopt}>Ouvrir ce projet</button><button type="button" class="btn" onclick={clear}>Annuler</button></div>
  {/if}

  {#if prof}
    <h3 class="kicker">{prof.file.profil.nom}{prof.file.profil.version ? ' · v' + prof.file.profil.version : ''}</h3>
    {#if !prof.plan}
      <p class="note">Nouveau profil : {count(prof.file.regles.length, 'règle')}, avant les règles propres à ce texte. Rien n’est appliqué : chaque règle s’utilise par son aperçu.</p>
    {:else}
      <p class="note">Ce profil est déjà chargé. Changements de cette version ({count(prof.plan.identical, 'règle identique', 'règles identiques')}) :</p>
      {#each prof.plan.changes as d (d.kind + d.id)}
        <div class="diff"><span class="tag {d.kind}">{KIND_LABEL[d.kind]}</span><span class="serif">{d.label}</span>{#if d.fields}<span class="note">{d.fields.join(', ')}</span>{/if}</div>
      {/each}
      {#if !prof.plan.changes.length}<p class="note">Aucun changement.</p>{/if}
      {#if prof.plan.frozen.length}
        <p class="note warn">{count(prof.plan.frozen.length, 'mot déjà traité garde sa', 'mots déjà traités gardent leur')} forme actuelle, marquée « conservée », au lieu de suivre le profil.</p>
        {#each prof.plan.frozen.slice(0, 6) as f (f.w)}<p class="note serif fr">{f.kept} (et non {f.would})</p>{/each}
      {/if}
    {/if}
    <div class="btns"><button type="button" class="btn-primary" onclick={adopt}>{prof.plan ? 'Mettre à jour le profil' : 'Charger le profil'}</button><button type="button" class="btn" onclick={clear}>Annuler</button></div>
  {/if}

  {#if lex}
    <p class="note">{lex.name} : {count(lex.words.length, 'forme')}.</p>
    <div class="btns"><button type="button" class="btn-primary" onclick={adopt}>Utiliser ce lexique</button><button type="button" class="btn" onclick={clear}>Annuler</button></div>
  {/if}
</section>

<style>
  .io { display: flex; flex-direction: column; gap: 8px; }
  .io > :global(.btn-link), .file { align-self: flex-start; }
  .reuse { display: flex; gap: 8px; align-items: center; margin-top: 8px; min-height: 28px; font-size: 13px; cursor: pointer; }
  .top { display: flex; justify-content: space-between; align-items: center; }
  .dl { margin: 0; font-size: 13px; }
  .dl div { display: flex; justify-content: space-between; gap: 8px; padding: 3px 0; border-bottom: 1px solid var(--line-2); }
  .dl dt { color: var(--muted); }
  .dl dd { margin: 0; text-align: right; }
  .srow { display: flex; gap: 8px; align-items: center; padding: 4px 0; border-bottom: 1px solid var(--line-2); font-size: 13px; }
  .sl { flex: 1; min-width: 0; }
  .sample { font-size: 14px; color: var(--ink-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .srow select { width: 120px; flex: none; }
  .struct { display: flex; justify-content: space-between; gap: 8px; padding: 2px 0; font-size: 12px; border-bottom: 1px solid var(--line-2); }
  .role { flex: none; width: 70px; color: var(--muted); }
  .st { flex: 1; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ch { font-size: 17px; }
  .big { font-size: 17px; margin: 4px 0; }
  .btns { display: flex; gap: 8px; margin-top: 8px; }
  .diff { display: flex; flex-wrap: wrap; gap: 6px; align-items: baseline; padding: 4px 0; border-bottom: 1px solid var(--line-2); }
  .diff .serif { font-size: 15px; }
  .tag { font-size: 12px; font-weight: 600; padding: 1px 6px; border-radius: 4px; background: var(--seg); }
  .tag.ajoutee { background: var(--green-bg); color: var(--green); }
  .tag.retiree { background: var(--red-bg); color: var(--red); }
  .tag.modifiee-effet { background: var(--again-bg); color: var(--again); }
  .fr { margin: 0; font-size: 15px; }
</style>
