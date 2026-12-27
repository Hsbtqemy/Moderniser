/**
 * État de l'atelier.
 *
 * Le moteur n'est pas réactif : après chaque changement, `rev` augmente et les
 * valeurs dérivées (compteurs, propositions, blocs affichés) sont recalculées.
 */

import { count } from './format';
import {
  ALL_RULES,
  compileRule,
  docFingerprint,
  EMPTY_LEXICON,
  Engine,
  formsOf,
  isKnownWord,
  Lexicon,
  sectionRange,
  addForms,
  baseForm,
  applyFormsMerge,
  EMPTY_FORMS,
  FORMS_PROFILE,
  FORMS_RULE,
  formKey,
  formsRule,
  keepCase,
  sameForm,
  textForms,
  formsToCheck,
  type RestForm,
  type CandidateResult,
  type FormEntry,
  type FormsChoice,
  type FormsMergePlan,
  type FormsTable,
  type RuleDef,
  type Scope,
} from '../engine';
import {
  applyProfileUpdate,
  blockLabels,
  docFromSource,
  loadProject,
  planProfileUpdate,
  readProfile,
  runsText,
  saveProject,
  type ProfileFile,
  type ProfileInfo,
  type ProfileUpdatePlan,
  type SourceBlock,
  type TextMeta,
} from '../io';
import { currentProject, del, deleteProject, FIRST_PROJECT, get, listProjects, markCurrent, put, putProject, type ProjectInfo } from './storage';
import { BUNDLED_LEXICON, fetchBundledLexicon } from './lexicon-data';
import { EXAMPLE_PROFILE, sampleBlocks, SAMPLE_NAME } from './sample';

export type ScopeSel = 'all' | `s${number}` | number;
export type LeftTab = 'regles' | 'plan';
export type OpenTab = 'texte' | 'projet' | 'profil' | 'lexique';
export type SidePanel = null | { kind: 'open'; tab?: OpenTab } | { kind: 'export' };

export const TEXT_PROFILE: ProfileInfo = { id: 'texte', nom: 'Ce texte' };

export const CATS = ['Lettres ramistes et s long', 'Abréviations', 'Accents', 'Graphie', 'Morphologie', 'Segmentation', 'Ponctuation', 'Majuscules'];

export interface Preview {
  kind: 'rule';
  ruleId: string;
  label: string;
  scope: ScopeSel;
  result: CandidateResult;
  excluded: Set<number>;
  choices: Map<number, number>;
}

/** Même correction proposée pour les autres occurrences d'une forme. */
export interface ManualPreview {
  kind: 'manual';
  label: string;
  text: string;
  words: number[];
  excluded: Set<number>;
  /** Formes ramenées à une seule : la majuscule de chaque mot est gardée, une correction déjà faite est remplacée. */
  unify?: boolean;
}

export interface Edit {
  /** Identifiant de la règle (une nouvelle règle reçoit le sien à l'ouverture). */
  id: string;
  isNew: boolean;
  r: RuleDef;
  /** Règles telles qu'avant l'ouverture de l'éditeur. */
  saved: RuleDef[];
  /** Forme de chaque mot traité avant l'ouverture, pour montrer l'effet des changements. */
  base: Map<number, string>;
  /** Règles juste après l'ouverture (nouvelle règle comprise), pour savoir si quelque chose a changé. */
  initial: string;
}

const short = (t: string, n: number) => (t.length > n ? t.slice(0, n - 1).trim() + '…' : t);
const norm = (w: string) =>
  w
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ſ/g, 's');

/** Changement de l'aperçu qui ne mène à aucun mot du lexique. */
export type DeadEnd = { end: string; damage: boolean };

/** Le texte d'exemple n'a qu'un projet : on le retrouve au lieu d'en refaire un. */
export const SAMPLE_PROJECT = 'projet:exemple';
const newId = () => 'projet:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
/** Ne passent pas d'un projet à l'autre : la règle tirée de la table (chaque texte a la sienne) et les règles d'exemple. */
const NOT_REUSED = [FORMS_PROFILE, EXAMPLE_PROFILE.profil.id];

const LEXICON_KEY = 'lexique';
const FORMS_KEY = 'formes';

/**
 * Place une règle nouvelle : avant la première règle d'accents active, sauf si c'en est une.
 * Une jonction va en fin de liste : elle porte sur les mots une fois modernisés.
 */
function placeNew(list: RuleDef[], r: RuleDef): RuleDef[] {
  const out = [...list];
  const k = r.kind === 'lex' || r.kind === 'join' ? -1 : out.findIndex((x) => (x.kind === 'lex' || x.kind === 'join') && !x.off);
  if (k < 0) out.push(r);
  else out.splice(k, 0, r);
  return out;
}

export class Atelier {
  // ------------------------------------------------------------ texte et moteur
  engine = $state.raw<Engine | null>(null);
  meta = $state.raw<TextMeta>({ title: '', file: 'texte' });
  blocs = $state.raw<SourceBlock[]>([]);
  profils = $state.raw<ProfileInfo[]>([TEXT_PROFILE]);
  lexicon = $state.raw<Lexicon>(EMPTY_LEXICON);
  lexiconName = $state('');
  /** Augmente à chaque changement du moteur. */
  rev = $state(0);

  // ------------------------------------------------------------ interface
  leftOpen = $state(true);
  rightOpen = $state(true);
  leftTab = $state<LeftTab>('regles');
  side = $state<SidePanel>(null);
  tab = $state<'apercu' | 'restes' | 'journal'>('apercu');
  /** Mot montré dans le texte depuis la liste des mots à vérifier, sans ouvrir sa fiche. */
  mark = $state<number | null>(null);
  /** Formes à vérifier que l'expert garde telles quelles (clé : voir `restKey`). */
  keptForms = $state.raw<ReadonlySet<string>>(new Set());
  /** Moment où l'aperçu affiché a été ouvert : une touche Entrée trop rapprochée ne l'applique pas. */
  previewAt = 0;
  /** Assistant « Analyser le texte » ouvert. */
  analyseOpen = $state(false);
  /** Fenêtre « Formes établies » ouverte. */
  formsOpen = $state(false);
  scope = $state<ScopeSel>('all');
  cur = $state(0);
  sel = $state<number | null>(null);
  hov = $state<{ w: number; x: number; y: number } | null>(null);
  preview = $state.raw<Preview | ManualPreview | null>(null);
  edit = $state.raw<Edit | null>(null);
  sug = $state.raw<{ w: number; orig: string; text: string; words: number[] } | null>(null);
  reviewed = $state.raw<Map<number, string>>(new Map());
  onlyTodo = $state(false);
  showProps = $state(true);
  q = $state('');
  saveNote = $state('');
  notice = $state('');
  /** Demande de défilement vers un bloc (lue par la vue du texte). */
  scrollReq = $state.raw<{ b: number; w?: number; n: number; quiet?: boolean } | null>(null);

  private seq = 1;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  /** Changements pas encore enregistrés dans le navigateur, et enregistrement en cours. */
  private unsaved = false;
  private saving: Promise<void> = Promise.resolve();

  // ------------------------------------------------------------ projets
  /** Identifiant du projet ouvert dans ce navigateur. */
  projectId = $state('');
  /** Page « Mes projets » demandée ; le projet ouvert le reste derrière elle. */
  home = $state(false);
  projects = $state.raw<ProjectInfo[]>([]);
  /** Projet en cours d'ouverture. */
  opening = $state('');

  // ------------------------------------------------------------ valeurs dérivées

  get doc() {
    return this.engine?.doc ?? null;
  }

  labels = $derived(this.engine ? blockLabels(this.engine.doc) : []);

  heads = $derived.by(() => {
    const d = this.doc;
    if (!d) return [] as number[];
    const out: number[] = [];
    d.blocks.forEach((b, i) => b.role === 'head' && out.push(i));
    return out;
  });

  engineScope = $derived.by((): Scope => this.toEngineScope(this.scope));

  counts = $derived.by(() => {
    void this.rev;
    return this.engine ? this.engine.counts(this.engineScope) : new Map<string, number>();
  });

  stats = $derived.by(() => {
    void this.rev;
    return this.engine ? this.engine.stats() : { words: 0, modified: 0, manual: 0, groups: 0 };
  });

  /** Mots qui ont une proposition, dans l'ordre du texte, et un repère par mot. */
  props = $derived.by(() => {
    void this.rev;
    const e = this.engine;
    if (!e) return { list: [] as number[], has: new Uint8Array(0) };
    const list = e.wordsWithPropositions();
    const has = new Uint8Array(e.wordCount);
    for (const w of list) has[w] = 1;
    return { list, has };
  });

  /** Mots en attente dans l'aperçu ou dans l'éditeur : forme affichée, ou null si une variante reste à choisir. */
  pending = $derived.by(() => {
    void this.rev;
    // span : second mot d'une jonction, absorbé dans l'affichage
    const m = new Map<number, { after: string; title: string; span?: number }>();
    const pv = this.preview;
    if (pv?.kind === 'rule') {
      for (const it of pv.result.items) {
        if (pv.excluded.has(it.w)) continue;
        const c = pv.choices.get(it.w) ?? (it.each ? null : 0);
        m.set(it.w, c === null ? { after: it.before, title: 'À choisir : ' + it.forms.join(' / '), span: it.w2 } : { after: it.forms[c] ?? it.after, title: 'Aperçu : ' + it.before + ' → ' + (it.forms[c] ?? it.after), span: it.w2 });
      }
    } else if (pv?.kind === 'manual') {
      for (const w of pv.words) if (!pv.excluded.has(w)) m.set(w, { after: this.manualText(pv, w), title: 'Aperçu : ' + this.engine!.form(w) + ' → ' + this.manualText(pv, w) });
    } else if (this.edit && this.engine?.rule(this.edit.id)) {
      for (const it of this.liveEdit?.items ?? []) m.set(it.w, { after: it.forms.join(' / '), title: 'Règle en cours d’écriture : ' + it.before + ' → ' + it.forms.join(' / '), span: it.w2 });
    }
    return m;
  });

  /** Candidats de la règle en cours d'écriture, sur tout le texte. */
  liveEdit = $derived.by(() => {
    void this.rev;
    const e = this.engine;
    const ed = this.edit;
    if (!e || !ed || !e.rule(ed.id)) return null;
    return e.candidates(ed.id);
  });

  /** État de relecture de chaque bloc relu : 'done' ou 'again' (modifié depuis). */
  review = $derived.by(() => {
    void this.rev;
    const e = this.engine;
    const out = new Map<number, 'done' | 'again'>();
    if (!e) return out;
    for (const [b, txt] of this.reviewed) out.set(b, e.blockText(b) === txt ? 'done' : 'again');
    return out;
  });

  /** Blocs affichés, dans l'ordre (tous, ou seulement les non relus). */
  shown = $derived.by(() => {
    const d = this.doc;
    if (!d) return [] as number[];
    const all = d.blocks.map((_, i) => i);
    if (!this.onlyTodo) return all;
    const rv = this.review;
    return all.filter((b) => rv.get(b) !== 'done');
  });

  /** Résultats de la recherche : mots dont la forme d'origine ou modernisée contient le texte cherché. */
  matches = $derived.by(() => {
    void this.rev;
    const e = this.engine;
    const qn = norm(this.q.trim());
    if (!e || qn.length < 2) return [] as number[];
    const d = e.doc;
    const formHit = d.forms.map((f) => norm(f).includes(qn));
    const memo = new Map<string, boolean>();
    const out: number[] = [];
    for (let w = 0; w < e.wordCount; w++) {
      if (formHit[d.wordForm[w]]) {
        out.push(w);
        continue;
      }
      const f = e.form(w);
      let hit = memo.get(f);
      if (hit === undefined) memo.set(f, (hit = norm(f).includes(qn)));
      if (hit) out.push(w);
    }
    return out;
  });

  matchSet = $derived(new Set(this.matches));

  /**
   * Mots à vérifier de la portée, par forme : non reconnus, à majuscule (noms propres probables), peut-être anciens, et ceux
   * qu'une règle change encore. Les formes gardées telles quelles sont à part.
   */
  rest = $derived.by(() => {
    void this.rev;
    const out = { todo: [] as RestForm[], names: [] as RestForm[], old: [] as RestForm[], waiting: [] as RestForm[], kept: [] as RestForm[], n: 0 };
    if (!this.engine) return out;
    const has = this.props.has;
    for (const r of formsToCheck(this.engine, this.lexicon, this.engineScope)) {
      if (this.keptForms.has(r.key)) {
        out.kept.push(r);
        continue;
      }
      // une même forme peut attendre une règle ici, et plus là
      const wait = r.words.filter((w) => has[w]);
      if (wait.length) out.waiting.push({ ...r, words: wait });
      if (wait.length < r.words.length) (r.old ? out.old : r.name ? out.names : out.todo).push(wait.length ? { ...r, words: r.words.filter((w) => !has[w]) } : r);
    }
    out.n = new Set([...out.todo, ...out.names, ...out.old, ...out.waiting].map((r) => r.key)).size;
    return out;
  });

  // ------------------------------------------------------------ portée

  toEngineScope(s: ScopeSel): Scope {
    const d = this.doc;
    if (!d || s === 'all') return 'all';
    if (typeof s === 'string') return sectionRange(d, +s.slice(1));
    return { from: s, to: s };
  }

  sectionOf(b: number): number {
    const d = this.doc;
    if (!d) return -1;
    for (let i = b; i >= 0; i--) if (d.blocks[i]?.role === 'head') return i;
    return -1;
  }

  /** Titres englobant le bloc b, du plus haut niveau au plus bas. */
  sectionsOf(b: number): number[] {
    const d = this.doc;
    if (!d) return [];
    const out: number[] = [];
    let lv = Infinity;
    for (let i = b; i >= 0 && lv > 1; i--) {
      const x = d.blocks[i];
      if (x?.role === 'head' && (x.level ?? 1) < lv) {
        out.unshift(i);
        lv = x.level ?? 1;
      }
    }
    return out;
  }

  blockPlain(b: number): string {
    return (this.doc?.blocks[b]?.text ?? '').replace(/\uE000/g, '');
  }

  scopeName(s: ScopeSel): string {
    if (s === 'all') return 'Texte entier';
    if (typeof s === 'string') return 'Section · ' + short(this.blockPlain(+s.slice(1)), 28);
    return this.labels[s] ?? '?';
  }

  scopes = $derived.by(() => {
    const out: Array<{ v: ScopeSel; label: string }> = [{ v: 'all', label: 'Texte entier' }];
    const d = this.doc;
    if (!d) return out;
    // toutes les sections qui contiennent le bloc courant, de la plus large à la plus étroite (œuvre, partie, chapitre)
    for (const h of this.sectionsOf(this.cur)) out.push({ v: `s${h}`, label: short(this.blockPlain(h), 30) });
    if (d.blocks[this.cur] && d.blocks[this.cur].role !== 'head') out.push({ v: this.cur, label: this.labels[this.cur] });
    if (!out.some((x) => x.v === this.scope)) out.push({ v: this.scope, label: this.scopeName(this.scope) });
    return out;
  });

  setScope(s: ScopeSel) {
    this.scope = s;
    if (this.preview?.kind === 'rule') this.openPreview(this.preview.ruleId);
  }

  // ------------------------------------------------------------ changements

  /** À appeler après chaque changement du moteur. */
  touch(save = true) {
    this.rev++;
    this.refreshPreview();
    if (save) this.scheduleSave();
  }

  /** Après un changement, l'aperçu ouvert est recalculé : il ne montre jamais un état dépassé. */
  private refreshPreview() {
    const e = this.engine;
    const pv = this.preview;
    if (!e || !pv) return;
    if (pv.kind === 'rule') {
      const result = this.candidatesOf(pv.ruleId, pv.scope);
      if (!result) {
        this.preview = null;
        return;
      }
      this.preview = { ...pv, result };
    } else {
      const words = pv.words.filter((w) => (pv.unify || !e.manual(w)) && e.form(w) !== this.manualText(pv, w));
      this.preview = words.length ? { ...pv, words } : null;
    }
  }

  /** La règle en cours d'écriture a-t-elle changé depuis l'ouverture de l'éditeur ? */
  editDirty(): boolean {
    const e = this.engine;
    const ed = this.edit;
    if (!e || !ed) return false;
    return JSON.stringify(e.ruleDefs) !== ed.initial;
  }

  /** Ferme l'éditeur s'il n'a rien à perdre ; sinon prévient et refuse. */
  private leaveEdit(): boolean {
    if (!this.edit) return true;
    if (this.editDirty()) {
      this.notice = 'Une règle est en cours d’écriture : enregistrez-la ou annulez-la d’abord.';
      return false;
    }
    this.closeEdit();
    return true;
  }

  profileName(id: string | undefined): string {
    if (!id || id === 'texte') return 'Ce texte';
    if (id === FORMS_PROFILE) return 'Formes établies';
    return this.profils.find((p) => p.id === id)?.nom ?? id;
  }

  isLocked(r: RuleDef): boolean {
    return !!r.prof && r.prof !== 'texte';
  }

  // ------------------------------------------------------------ ouverture d'un texte, d'un projet

  /** Règles qu'un nouveau projet peut reprendre : ni celles de la table, ni celles de l'exemple. */
  reusableRules(): RuleDef[] {
    return (this.engine?.ruleDefs ?? []).filter((r) => !NOT_REUSED.includes(r.prof ?? ''));
  }

  newProject(blocs: SourceBlock[], meta: TextMeta, rules: RuleDef[] = [], profils: ProfileInfo[] = [TEXT_PROFILE]) {
    const doc = docFromSource(blocs);
    rules = rules.filter((r) => !NOT_REUSED.includes(r.prof ?? ''));
    profils = profils.filter((p) => !NOT_REUSED.includes(p.id));
    this.reset();
    this.projectId = newId();
    this.blocs = blocs;
    this.meta = meta;
    this.profils = profils.some((p) => p.id === 'texte') ? profils : [...profils, TEXT_PROFILE];
    this.engine = new Engine(doc, rules, this.lexicon);
    this.cur = doc.blocks.findIndex((b) => b.role !== 'head');
    if (this.cur < 0) this.cur = 0;
    this.syncForms();
    this.touch();
  }

  /** L'extrait de Descartes avec les règles d'exemple : on voit tout de suite des propositions. */
  openSample() {
    this.newProject(sampleBlocks(), { title: SAMPLE_NAME, source: 'FreEM Norm, CC BY 4.0', file: 'textes-essai' });
    this.projectId = SAMPLE_PROJECT;
    this.adoptProfile(EXAMPLE_PROFILE, null);
  }

  /** Ouvre l'assistant d'analyse (pas pendant l'écriture d'une règle). */
  openAnalyse() {
    if (!this.engine || !this.leaveEdit()) return;
    this.analyseOpen = true;
  }

  /**
   * Crée les règles retenues dans l'assistant, sans rien appliquer. Elles
   * entrent dans « Ce texte », avant la première règle d'accents (qui doit
   * passer en dernier) ; une nouvelle règle d'accents va en fin de liste.
   */
  createRules(specs: Array<Omit<RuleDef, 'id' | 'prof'>>): number {
    const e = this.engine;
    if (!e || !specs.length) return 0;
    if (!this.leaveEdit()) return 0;
    const defs: RuleDef[] = specs.map((sp) => ({ ...sp, id: 't' + this.seq++, prof: 'texte' }));
    const rules = [...e.ruleDefs];
    const graph = defs.filter((r) => r.kind !== 'lex' && r.kind !== 'join');
    const at = rules.findIndex((r) => (r.kind === 'lex' || r.kind === 'join') && !r.off);
    if (at < 0) rules.push(...graph);
    else rules.splice(at, 0, ...graph);
    rules.push(...defs.filter((r) => r.kind === 'lex'), ...defs.filter((r) => r.kind === 'join'));
    e.setRules(rules);
    this.preview = null;
    this.sel = null;
    this.leftTab = 'regles';
    this.leftOpen = true;
    this.touch();
    this.openPreview(ALL_RULES);
    return defs.length;
  }

  /** Ouvre un projet : gardé dans ce navigateur sous `id`, ou venu d'un fichier (il devient alors un projet de plus). */
  openProject(data: unknown, id?: string) {
    const l = loadProject(data, this.lexicon);
    this.reset();
    this.projectId = id ?? newId();
    this.blocs = l.blocs;
    this.meta = l.meta;
    const profils = l.profils.filter((p) => p.id !== FORMS_PROFILE);
    this.profils = profils.some((p) => p.id === 'texte') ? profils : [...profils, TEXT_PROFILE];
    this.engine = l.engine;
    const rel = l.relecture as { relus?: Array<[number, string]>; cur?: number; gardes?: string[] } | undefined;
    this.reviewed = new Map(rel?.relus ?? []);
    this.keptForms = new Set(rel?.gardes ?? []);
    this.cur = rel?.cur ?? Math.max(0, l.engine.doc.blocks.findIndex((b) => b.role !== 'head'));
    for (const r of l.engine.ruleDefs) {
      const n = Number(/^t(\d+)$/.exec(r.id)?.[1] ?? 0);
      if (n >= this.seq) this.seq = n + 1;
    }
    this.syncForms();
    this.touch(id === undefined);
    this.scrollTo(this.cur);
  }

  private reset() {
    this.preview = null;
    this.edit = null;
    this.sel = null;
    this.hov = null;
    this.sug = null;
    this.reviewed = new Map();
    this.keptForms = new Set();
    this.mark = null;
    if (this.tab === 'restes') this.tab = 'apercu';
    this.scope = 'all';
    this.q = '';
    this.side = null;
    this.notice = '';
    this.analyseOpen = false;
    this.formsOpen = false;
  }

  projectData() {
    const e = this.engine;
    if (!e) return null;
    return saveProject(e, { meta: this.meta, blocs: this.blocs }, this.profils, { relus: [...this.reviewed], cur: this.cur, ...(this.keptForms.size && { gardes: [...this.keptForms] }) });
  }

  // ------------------------------------------------------------ projets gardés dans ce navigateur

  private projectInfo(at: number): ProjectInfo {
    const s = this.engine!.stats();
    return { id: this.projectId, title: this.meta.title || 'Sans titre', words: s.words, modified: s.modified, at };
  }

  private async refreshProjects() {
    let list: ProjectInfo[] = [];
    try {
      list = await listProjects();
    } catch {
      /* pas de stockage : il reste le projet ouvert */
    }
    if (this.engine && !list.some((p) => p.id === this.projectId)) list = [this.projectInfo(Date.now()), ...list];
    this.projects = list;
  }

  async goHome() {
    if (!this.leaveEdit()) return;
    this.notice = '';
    this.side = null;
    this.hov = null;
    this.home = true;
    if (this.unsaved) await this.saveNow();
    await this.refreshProjects();
  }

  /** Avant de quitter le projet ouvert : tout doit être enregistré. */
  private async leave(): Promise<boolean> {
    if (!this.engine) return true;
    if (!this.leaveEdit()) return false;
    if (this.unsaved) await this.saveNow();
    await this.saving;
    if (this.unsaved) this.notice = 'Le projet ouvert n’a pas pu être enregistré dans ce navigateur : téléchargez-le (« Enregistrer le projet ») avant d’en ouvrir un autre.';
    return !this.unsaved;
  }

  /** Commence un projet (`open` le met en place) ; celui qui était ouvert reste dans la liste. */
  async start(open: () => void): Promise<boolean> {
    if (!(await this.leave())) return false;
    open();
    this.home = false;
    return true;
  }

  async startSample() {
    if (this.projects.some((p) => p.id === SAMPLE_PROJECT)) await this.openStored(SAMPLE_PROJECT);
    else await this.start(() => this.openSample());
  }

  /** Reprend un projet de la liste. */
  async openStored(id: string) {
    if (this.opening) return;
    if (this.engine && id === this.projectId) {
      this.side = null;
      this.home = false;
      this.scrollTo(this.cur);
      return;
    }
    this.opening = id;
    try {
      if (!(await this.leave())) return;
      await this.load(id);
      this.home = false;
    } catch (err) {
      this.notice = 'Ce projet n’a pas pu être ouvert : ' + (err as Error).message;
    } finally {
      this.opening = '';
    }
  }

  private async load(id: string) {
    const raw = await get<string>(id);
    if (!raw) throw new Error('il n’est plus dans ce navigateur.');
    this.openProject(JSON.parse(raw), id);
    this.saveNote = 'Travail repris là où il en était';
    // la date de dernière modification ne change pas ; sans fiche (travail d'avant la liste), on en fait une
    const at = this.projects.find((p) => p.id === id)?.at || Date.now();
    await markCurrent(this.projectInfo(at)).catch(() => {});
  }

  async removeProject(id: string) {
    if (id === this.projectId) {
      if (this.saveTimer) clearTimeout(this.saveTimer);
      this.unsaved = false;
      await this.saving;
    }
    try {
      await deleteProject(id);
    } catch (err) {
      this.notice = 'Ce projet n’a pas pu être supprimé : ' + (err as Error).message;
      return;
    }
    if (id === this.projectId) {
      this.reset();
      this.engine = null;
      this.projectId = '';
      this.saveNote = '';
      this.home = true;
    }
    await this.refreshProjects();
  }

  /** Le projet vient d'être téléchargé : on peut le quitter même si le navigateur ne l'a pas gardé. */
  async downloaded() {
    await this.saveNow();
    this.unsaved = false;
  }

  private scheduleSave() {
    this.unsaved = true;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.saveNow(), 600);
  }

  async saveNow() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    const data = this.projectData();
    if (!data) return;
    const id = this.projectId;
    this.unsaved = false;
    const done = putProject(this.projectInfo(Date.now()), JSON.stringify(data));
    this.saving = done.catch(() => {});
    try {
      await done;
      if (id === this.projectId) this.saveNote = 'Enregistré dans ce navigateur à ' + new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    } catch {
      this.unsaved = true;
      this.saveNote = 'Enregistrement automatique impossible : pensez à télécharger le projet';
    }
  }

  async restore(): Promise<boolean> {
    let custom = false;
    try {
      const lex = await get<{ name: string; words: string[] }>(LEXICON_KEY);
      if (lex) {
        this.applyLexicon(new Lexicon(lex.words), lex.name, false);
        custom = true;
      }
    } catch {
      /* lexique personnel illisible : on prend celui qui est fourni */
    }
    if (!custom) void this.loadBundledLexicon();
    try {
      this.forms = addForms(EMPTY_FORMS, (await get<FormEntry[]>(FORMS_KEY)) ?? []);
    } catch {
      this.notice = 'La table des formes établies n’a pas pu être lue dans ce navigateur.';
    }
    try {
      this.projects = await listProjects();
      // `at` à 0 : le travail d'avant la liste des projets, à reprendre comme avant
      const id = (await currentProject()) ?? this.projects.find((p) => p.id === FIRST_PROJECT && !p.at)?.id;
      if (!id) return false;
      await this.load(id);
      return true;
    } catch (err) {
      this.notice = 'Le travail enregistré dans ce navigateur n’a pas pu être repris : ' + (err as Error).message;
      return false;
    }
  }

  /** 'chargement' pendant la lecture du lexique fourni ; 'erreur' s'il n'a pas pu être lu. */
  lexiconStatus = $state<'pret' | 'chargement' | 'erreur'>('pret');
  lexiconBundled = $state(false);

  private applyLexicon(lex: Lexicon, name: string, bundled: boolean) {
    this.lexicon = lex;
    this.lexiconName = name;
    this.lexiconBundled = bundled;
    if (this.engine) {
      this.engine.setRules([...this.engine.ruleDefs], lex);
      this.touch(false);
    }
  }

  /** Charge le lexique fourni avec l'atelier (en arrière-plan). */
  async loadBundledLexicon() {
    this.lexiconStatus = 'chargement';
    try {
      const words = await fetchBundledLexicon();
      await new Promise((r) => setTimeout(r, 0));
      this.applyLexicon(new Lexicon(words), BUNDLED_LEXICON, true);
      this.lexiconStatus = 'pret';
    } catch (err) {
      this.lexiconStatus = 'erreur';
      this.notice = 'Le lexique fourni n’a pas pu être chargé (' + (err as Error).message + ') : la règle d’accents ne propose rien. Vous pouvez charger un lexique par « Profil ou lexique… ».';
    }
  }

  /** Lexique personnel : remplace le lexique fourni, gardé dans ce navigateur. */
  async setLexicon(name: string, words: string[]) {
    this.applyLexicon(new Lexicon(words), name, false);
    try {
      await put(LEXICON_KEY, { name, words });
    } catch {
      /* le lexique sera à recharger */
    }
  }

  /** Revient au lexique fourni. */
  async useBundledLexicon() {
    try {
      await del(LEXICON_KEY);
    } catch {
      /* rien à effacer */
    }
    await this.loadBundledLexicon();
  }

  // ------------------------------------------------------------ formes établies

  /** Table des formes établies : gardée dans ce navigateur, commune à tous les textes. */
  forms = $state.raw<FormsTable>(EMPTY_FORMS);
  private formsPast = $state.raw<FormsTable[]>([]);
  canUndoForms = $derived(this.formsPast.length > 0);

  /** Remplace la table ; l'état précédent peut être repris. */
  private setForms(t: FormsTable) {
    this.formsPast = [...this.formsPast.slice(-49), this.forms];
    this.replaceForms(t);
  }

  private replaceForms(t: FormsTable) {
    const prev = this.forms;
    this.forms = t;
    this.saveForms();
    if (!this.engine) return;
    this.syncForms(prev);
    this.touch();
  }

  private saveForms() {
    // copie simple : le stockage du navigateur n'accepte pas tous les objets
    put(FORMS_KEY, JSON.parse(JSON.stringify([...this.forms.values()]))).catch(() => {
      this.notice = 'La table des formes établies n’a pas pu être enregistrée dans ce navigateur : téléchargez-la.';
    });
  }

  undoForms() {
    const prev = this.formsPast.at(-1);
    if (!prev) return;
    this.formsPast = this.formsPast.slice(0, -1);
    this.replaceForms(prev);
  }

  /** Ajoute des équivalences validées ; `here` : établies dans le texte ouvert, dont le titre est noté. */
  establish(items: FormEntry[], here = true) {
    const src = here && this.meta.title ? [this.meta.title] : undefined;
    this.setForms(addForms(this.forms, items.map((x) => (src ? { ...x, src } : x))));
  }

  removeForms(old: string) {
    const t = new Map(this.forms);
    if (t.delete(old)) this.setForms(t);
  }

  mergeForms(plan: FormsMergePlan, choices: ReadonlyMap<string, FormsChoice>) {
    this.setForms(applyFormsMerge(this.forms, plan, choices));
  }

  /** Formes modernes données dans le texte (mots traités, sans proposition en attente). */
  textForms() {
    return this.engine ? textForms(this.engine, this.forms, this.lexicon, FORMS_RULE) : [];
  }

  /** Volet d'import d'un profil de règles ou d'un lexique. */
  openImport() {
    this.side = { kind: 'open', tab: 'profil' };
    this.rightOpen = true;
  }

  openForms() {
    if (!this.engine || !this.leaveEdit()) return;
    this.formsOpen = true;
  }

  /**
   * Met la règle « Formes établies » du texte ouvert d'accord avec la table (`prev` : la table d'avant). Rien n'est
   * appliqué : elle propose, comme les autres, et passe en tête. Les mots déjà traités gardent leur forme. Les lignes
   * d'un projet venu d'un autre navigateur, inconnues de la table, restent.
   */
  private syncForms(prev: FormsTable = this.forms) {
    const e = this.engine;
    if (!e) return;
    const cur = e.ruleDefs.find((r) => r.id === FORMS_RULE);
    const rule = formsRule(this.forms, e.doc);
    if (cur) {
      const foreign = (cur.list ?? '').split('\n').filter((l) => {
        const k = formKey(l.split('=')[0].trim());
        return k && !prev.has(k) && !this.forms.has(k);
      });
      rule.list = [...foreign, ...rule.list!.split('\n')].filter(Boolean).sort().join('\n');
      if (cur.off) rule.off = true;
    }
    if ((cur?.list ?? '') === rule.list) return;
    const kept = new Map(e.wordsWithDecision(FORMS_RULE).filter((w) => !e.manual(w)).map((w) => [w, e.form(w)]));
    const others = e.ruleDefs.filter((r) => r.id !== FORMS_RULE);
    if (!cur) e.setRules([rule, ...others]);
    else if (!rule.list && !kept.size) e.setRules(others);
    else e.setRules(e.ruleDefs.map((r) => (r === cur ? rule : r)));
    const moved = [...kept.keys()].filter((w) => e.form(w) !== kept.get(w));
    if (moved.length) {
      e.setManualMany(moved, (w) => kept.get(w)!, 'kept', 'Formes conservées : la table a changé');
      this.notice = 'La table a changé : ' + count(moved.length, 'mot déjà traité garde sa', 'mots déjà traités gardent leur') + ' forme.';
    }
  }

  /** Règle « Formes établies » du texte ouvert, s'il contient des formes de la table. */
  formsRuleHere = $derived.by(() => {
    void this.rev;
    return this.engine?.ruleDefs.find((r) => r.id === FORMS_RULE);
  });

  /** Propose, ou non, la table dans ce texte. */
  useForms(on: boolean) {
    const e = this.engine;
    if (!e) return;
    e.setRules(e.ruleDefs.map((r) => (r.id === FORMS_RULE ? { ...r, off: on ? undefined : true } : r)));
    this.touch();
  }

  /** Forme que l'aperçu d'une correction donne à un mot. */
  manualText(pv: ManualPreview, w: number): string {
    return pv.unify ? keepCase(this.engine!.orig(w), pv.text) : pv.text;
  }

  /** Aperçu : ramener à une seule forme les mots donnés. */
  previewUnify(old: string, form: string, words: number[]) {
    const e = this.engine;
    if (!e || !this.leaveEdit()) return;
    const pv: ManualPreview = { kind: 'manual', label: 'Unifier « ' + old + ' » → « ' + form + ' »', text: form, words: [], excluded: new Set(), unify: true };
    pv.words = words.filter((w) => !sameForm(e.orig(w), form, e.form(w))).sort((x, y) => x - y);
    if (!pv.words.length) return;
    this.formsOpen = false;
    this.sel = null;
    this.sug = null;
    this.side = null;
    this.preview = pv;
    this.previewAt = Date.now();
    this.tab = 'apercu';
    this.rightOpen = true;
  }

  /** Ce que la table dit d'un mot. */
  formsFor(w: number): readonly string[] {
    return (this.engine && this.forms.get(formKey(this.engine.orig(w)))?.forms) || [];
  }

  /** Le mot a-t-il une forme que la table admet ? */
  isEstablished(w: number): boolean {
    const e = this.engine;
    return !!e && this.formsFor(w).some((f) => sameForm(e.orig(w), f, e.form(w)));
  }

  /** Ajoute à la table la forme donnée à ce mot. */
  establishWord(w: number) {
    const e = this.engine;
    if (!e) return;
    this.establish([{ old: e.orig(w), forms: [baseForm(e.orig(w), e.form(w), this.lexicon)] }]);
  }

  // ------------------------------------------------------------ profils

  planProfile(data: unknown): { plan: ProfileUpdatePlan | null; file: ProfileFile } {
    const file = readProfile(data);
    const e = this.engine;
    if (!e || !this.profils.some((p) => p.id === file.profil.id)) return { plan: null, file };
    return { plan: planProfileUpdate(e, file), file };
  }

  /** Charge un profil : nouveau, il s'ajoute avant les règles du texte ; déjà chargé, il est mis à jour. */
  adoptProfile(file: ProfileFile, plan: ProfileUpdatePlan | null) {
    const e = this.engine;
    if (!e) return;
    if (!this.leaveEdit()) throw new Error('Une règle est en cours d’écriture : enregistrez-la ou annulez-la avant de charger un profil.');
    if (plan) {
      applyProfileUpdate(e, plan);
      this.profils = this.profils.map((p) => (p.id === file.profil.id ? file.profil : p));
    } else {
      const ids = new Set(e.ruleDefs.map((r) => r.id));
      const clash = file.regles.find((r) => ids.has(r.id));
      if (clash) throw new Error('La règle « ' + clash.id + ' » existe déjà dans ce projet.');
      const rules = [...e.ruleDefs];
      const firstText = rules.findIndex((r) => !r.prof || r.prof === 'texte');
      rules.splice(firstText < 0 ? rules.length : firstText, 0, ...file.regles);
      e.setRules(rules);
      this.profils = [...this.profils.filter((p) => p.id !== 'texte'), file.profil, TEXT_PROFILE];
    }
    this.preview = null;
    this.touch();
  }

  // ------------------------------------------------------------ aperçu d'une règle

  /** Changements proposés par une règle, ou par toutes (`ALL_RULES`). */
  private candidatesOf(ruleId: string, scope: ScopeSel): CandidateResult | null {
    const e = this.engine;
    if (!e) return null;
    if (ruleId === ALL_RULES) return e.overview(this.toEngineScope(scope));
    return e.rule(ruleId) ? e.candidates(ruleId, this.toEngineScope(scope)) : null;
  }

  /** Aperçu d'une règle, ou de toutes à la fois (`ALL_RULES`). */
  openPreview(ruleId: string) {
    const e = this.engine;
    if (!e) return;
    const all = ruleId === ALL_RULES;
    const r = e.rule(ruleId);
    if (!r && !all) return;
    if (this.edit && this.edit.id !== ruleId && !this.leaveEdit()) return;
    const keep = this.preview?.kind === 'rule' && this.preview.ruleId === ruleId ? this.preview : null;
    this.preview = {
      kind: 'rule',
      ruleId,
      label: r?.label ?? 'Toutes les règles',
      scope: this.scope,
      result: this.candidatesOf(ruleId, this.scope)!,
      excluded: keep ? keep.excluded : new Set(),
      choices: keep ? keep.choices : new Map(),
    };
    if (!keep) this.previewAt = Date.now();
    // un mot connu qui ne le serait plus : à cocher si on le veut vraiment
    if (all && !keep) this.excludeDamage();
    this.tab = 'apercu';
    this.rightOpen = true;
    this.side = null;
  }

  /** L'aperçu est-il à l'écran (volet ouvert, onglet Aperçu, aucun panneau par-dessus) ? */
  previewShown(): boolean {
    return !!this.preview && this.rightOpen && !this.side && (this.tab === 'apercu' || (this.tab === 'journal' && !this.engine?.journal.some((o) => o.entries.length)));
  }

  /** Appliquer au clavier : seulement un aperçu visible, ouvert depuis un instant (pas de touche tenue ni de double frappe). */
  applyFromKey(repeat: boolean): boolean {
    if (repeat || !this.previewShown() || this.edit || Date.now() - this.previewAt < 600 || !this.previewSelected()) return false;
    this.applyPreview();
    return true;
  }

  /** Retient ou écarte des mots de l'aperçu. */
  keepPreview(words: readonly number[], on: boolean) {
    const pv = this.preview;
    if (!pv) return;
    const ex = new Set(pv.excluded);
    for (const w of words) if (on) ex.delete(w);
    else ex.add(w);
    this.preview = { ...pv, excluded: ex } as typeof pv;
  }

  setAllPreview(on: boolean) {
    const pv = this.preview;
    if (!pv) return;
    const ex = new Set<number>();
    if (!on) for (const w of pv.kind === 'rule' ? pv.result.items.map((x) => x.w) : pv.words) ex.add(w);
    this.preview = { ...pv, excluded: ex } as typeof pv;
  }

  choosePreview(words: readonly number[], vi: number) {
    const pv = this.preview;
    if (pv?.kind !== 'rule') return;
    const ch = new Map(pv.choices);
    const ex = new Set(pv.excluded);
    for (const w of words) {
      ch.set(w, vi);
      ex.delete(w);
    }
    this.preview = { ...pv, choices: ch, excluded: ex };
  }

  private deadCache: { result: CandidateResult; choices: ReadonlyMap<number, number>; lex: Lexicon; out: Map<number, DeadEnd> } | null = null;

  /**
   * Changements de l'aperçu qui, au bout des règles (celles du dessus pas encore appliquées, puis celles
   * placées après, accents compris), ne donnent aucun mot du lexique. `damage` : sans ce changement, le mot
   * en serait un (« louer » → « lover ») ; sinon le mot reste inconnu de toute façon (il manque peut-être
   * une règle). Les mots à majuscule ne sont pas jugés (noms propres, absents du lexique).
   */
  deadEnds(): Map<number, DeadEnd> {
    const pv = this.preview;
    const e = this.engine;
    if (pv?.kind !== 'rule' || !e || !this.lexicon.size || e.rule(pv.ruleId)?.join) return new Map();
    const c = this.deadCache;
    if (c && c.result === pv.result && c.choices === pv.choices && c.lex === this.lexicon) return c.out;
    const lex = this.lexicon;
    // toutes les règles : la forme proposée est déjà celle du bout
    const all = pv.ruleId === ALL_RULES;
    const above = e.rules.slice(0, Math.max(0, e.rules.findIndex((r) => r.id === pv.ruleId))).filter((r) => !r.off);
    // une liste de formes définitives fixe la forme : les règles placées après n'y touchent pas
    const fixed = e.rule(pv.ruleId)?.final;
    const out = new Map<number, DeadEnd>();
    const memo = new Map<string, DeadEnd | null>();
    for (const it of pv.result.items) {
      if (!/^\p{Ll}/u.test(it.before)) continue;
      const ch = pv.choices.get(it.w);
      // sans choix fait, une règle « au cas par cas » est jugée sur toutes ses variantes
      const forms = ch !== undefined ? [it.forms[ch]] : it.each ? it.forms : [it.forms[0]];
      const orig = e.orig(it.w);
      // règles du dessus pas encore appliquées à ce mot : elles passeront aussi
      const dec = e.decisionsOf(it.w);
      const pending = above.filter((r) => !dec.has(r.id)).map((r) => r.id);
      const key = orig + '\u0001' + it.before + '\u0001' + forms.join('\u0002') + '\u0001' + pending.join('\u0002');
      let d = memo.get(key);
      if (d === undefined) {
        d = null;
        let first = '';
        let ok = false;
        for (const f of forms) {
          const t = fixed || all ? f : e.tailForm(pv.ruleId, f, orig, pending, it.before);
          if (isKnownWord(lex, t)) {
            ok = true;
            break;
          }
          first ||= t;
        }
        if (!ok) d = { end: first, damage: isKnownWord(lex, all ? it.before : e.tailForm(pv.ruleId, it.before, orig, pending)) };
        memo.set(key, d);
      }
      if (d) out.set(it.w, d);
    }
    this.deadCache = { result: pv.result, choices: pv.choices, lex, out };
    return out;
  }

  /** Décoche les changements qui abîment un mot connu. */
  excludeDamage() {
    const pv = this.preview;
    if (pv?.kind !== 'rule') return;
    const ex = new Set(pv.excluded);
    for (const [w, d] of this.deadEnds()) if (d.damage) ex.add(w);
    this.preview = { ...pv, excluded: ex };
  }

  previewSelected(): number {
    const pv = this.preview;
    if (!pv) return 0;
    if (pv.kind === 'manual') return pv.words.filter((w) => !pv.excluded.has(w)).length;
    return pv.result.items.filter((it) => !pv.excluded.has(it.w) && (!it.each || pv.choices.has(it.w))).length;
  }

  applyPreview() {
    const e = this.engine;
    const pv = this.preview;
    if (!e || !pv) return;
    if (pv.kind === 'rule') {
      e.applyCandidates(pv.result, { excluded: pv.excluded, choices: pv.choices, scopeLabel: this.scopeName(pv.scope) });
    } else {
      e.setManualMany(
        pv.words.filter((w) => !pv.excluded.has(w)),
        (w) => this.manualText(pv, w),
        'manual',
        pv.unify ? pv.label : 'Correction manuelle étendue',
      );
    }
    if (pv.kind === 'rule' && pv.ruleId === ALL_RULES) {
      // reste à l'écran ce qui n'est pas tranché : formes à choisir, jonctions des mots modernisés
      this.preview = { ...pv, choices: new Map() };
      this.touch();
      const left = this.preview as Preview;
      if (left.result.items.every((it) => left.excluded.has(it.w))) this.preview = null;
      this.previewAt = Date.now();
      return;
    }
    this.preview = null;
    this.touch();
  }

  discardPreview() {
    this.preview = null;
  }

  // ------------------------------------------------------------ mots

  select(w: number) {
    const d = this.doc;
    if (!d) return;
    if (!this.leaveEdit()) return;
    this.sel = w;
    this.cur = d.wordBlock[w];
    this.hov = null;
    this.side = null;
    this.sug = null;
    this.rightOpen = true;
  }

  closeSel() {
    this.sel = null;
  }

  applyHere(w: number, ruleId: string, vi = 0) {
    const e = this.engine;
    if (!e) return;
    e.apply(ruleId, [{ w, vi }], { scopeLabel: this.labels[e.doc.wordBlock[w]] + ' · un mot' });
    this.touch();
  }

  /** Applique ici toutes les propositions du mot, dans l'ordre des règles (premières variantes). */
  applyAllHere(w: number) {
    const e = this.engine;
    if (!e) return;
    for (let i = 0; i < 20; i++) {
      const p = e.propositions(w)[0];
      if (!p) break;
      e.apply(p.ruleId, [{ w, vi: 0 }], { scopeLabel: this.labels[e.doc.wordBlock[w]] + ' · un mot' });
    }
    this.touch();
  }

  setManual(w: number, text: string, kind: 'manual' | 'variant' = 'manual') {
    const e = this.engine;
    if (!e) return;
    const t = text.trim();
    if (!t || t === e.form(w)) return;
    e.setManual(w, t, kind);
    // proposer la même correction ailleurs
    const fid = e.doc.wordForm[w];
    const others: number[] = [];
    for (let x = 0; x < e.wordCount; x++) if (x !== w && e.doc.wordForm[x] === fid && !e.manual(x) && e.form(x) !== t) others.push(x);
    this.sug = others.length ? { w, orig: e.orig(w), text: t, words: others } : null;
    this.touch();
  }

  restoreOrig(w: number) {
    const e = this.engine;
    if (!e) return;
    const m = e.manual(w);
    if (m && e.ruleForm(w) === e.orig(w)) e.clearManual(w);
    else e.setManual(w, e.orig(w));
    this.touch();
  }

  /** Défait la jonction dont le mot fait partie. */
  unjoin(w: number) {
    const e = this.engine;
    const j = e?.junction(w);
    if (!e || !j) return;
    e.unapply(j.ruleId, [j.left], 'Jonction défaite : ' + j.text);
    this.touch();
  }

  clearManual(w: number) {
    const e = this.engine;
    if (!e) return;
    e.clearManual(w);
    this.touch();
  }

  // ------------------------------------------------------------ mots à vérifier

  openRest() {
    if (!this.engine || !this.leaveEdit()) return;
    this.sel = null;
    this.sug = null;
    this.side = null;
    this.tab = 'restes';
    this.rightOpen = true;
  }

  /** Montre un mot dans le texte sans quitter la liste. */
  look(w: number) {
    const b = this.doc!.wordBlock[w];
    this.sel = null;
    this.mark = w;
    this.cur = b;
    if (this.onlyTodo && this.review.get(b) === 'done') this.onlyTodo = false;
    this.scrollTo(b, w, true);
  }

  /** Corrige à la main les mots d'une ligne, en une opération du journal. Renvoie son numéro. */
  correctRest(words: readonly number[], text: string): number | null {
    const e = this.engine;
    const t = text.trim();
    if (!e || !t || !words.length) return null;
    // casses mêlées : chaque mot garde la sienne ; sinon la saisie fait foi
    const mixed = words.some((w) => e.form(w) !== e.form(words[0]));
    const op = e.setManualMany(words, (w) => (mixed ? keepCase(e.form(w), t) : t));
    this.touch();
    return op.id;
  }

  /** Garde des formes telles quelles, ou les remet dans la liste. Le texte ne change pas. */
  keepForms(keys: readonly string[], on: boolean) {
    const s = new Set(this.keptForms);
    for (const k of keys) if (on) s.add(k);
    else s.delete(k);
    this.keptForms = s;
    this.scheduleSave();
  }

  previewSuggestion() {
    const s = this.sug;
    if (!s) return;
    this.preview = { kind: 'manual', label: '« ' + s.orig + ' » → « ' + s.text + ' » ailleurs', text: s.text, words: s.words, excluded: new Set() };
    this.previewAt = Date.now();
    this.sug = null;
    this.sel = null;
    this.tab = 'apercu';
  }

  // ------------------------------------------------------------ navigation

  /** `quiet` : sans donner la main au mot. */
  scrollTo(b: number, w?: number, quiet = false) {
    this.scrollReq = { b, w, quiet, n: (this.scrollReq?.n ?? 0) + 1 };
  }

  goTo(b: number) {
    this.cur = b;
    if (this.onlyTodo && this.review.get(b) === 'done') this.onlyTodo = false;
    this.scrollTo(b);
  }

  /** Mot suivant (ou précédent) d'une liste, à partir du mot choisi ou du bloc courant. */
  private step(list: number[], dir: 1 | -1): number | null {
    if (!list.length || !this.doc) return null;
    const from = this.sel ?? (dir === 1 ? this.doc.blockWords[this.cur]?.[0] - 1 : this.doc.blockWords[this.cur]?.[0]) ?? -1;
    if (dir === 1) return list.find((w) => w > from) ?? list[0];
    for (let i = list.length - 1; i >= 0; i--) if (list[i] < from) return list[i];
    return list[list.length - 1];
  }

  jump(kind: 'prop' | 'match', dir: 1 | -1) {
    const w = this.step(kind === 'prop' ? this.props.list : this.matches, dir);
    if (w === null || !this.doc) return;
    const b = this.doc.wordBlock[w];
    if (this.onlyTodo && this.review.get(b) === 'done') this.onlyTodo = false;
    this.select(w);
    this.scrollTo(b, w);
  }

  posIn(list: number[]): number {
    return this.sel === null ? -1 : list.indexOf(this.sel);
  }

  // ------------------------------------------------------------ relecture

  toggleReviewed(b: number) {
    const e = this.engine;
    if (!e) return;
    const m = new Map(this.reviewed);
    if (this.review.get(b) === 'done') m.delete(b);
    else m.set(b, e.blockText(b));
    this.reviewed = m;
    this.cur = b;
    this.scheduleSave();
  }

  // ------------------------------------------------------------ éditeur de règle

  openEdit(id: string | null, init?: Partial<RuleDef>) {
    const e = this.engine;
    if (!e) return;
    if (id === FORMS_RULE) return this.openForms();
    if (!this.leaveEdit()) return;
    const saved = e.ruleDefs.map((r) => ({ ...r }));
    const base = new Map<number, string>();
    for (const w of e.treatedWords()) base.set(w, e.form(w));
    let r: RuleDef;
    let isNew = false;
    if (id) {
      const found = saved.find((x) => x.id === id);
      if (!found) return;
      r = { ...found };
    } else {
      isNew = true;
      r = { id: 't' + this.seq++, prof: 'texte', kind: 'sub', cat: 'Graphie', from: '', to: '', ...init };
      // une nouvelle règle entre avant la règle d'accents (qui doit passer en dernier)
      e.setRules(placeNew(saved, r));
    }
    this.edit = { id: r.id, isNew, r, saved, base, initial: JSON.stringify(e.ruleDefs) };
    this.preview = null;
    this.sel = null;
    this.side = null;
    this.rightOpen = true;
    this.touch(false);
  }

  /** Modifie la règle en cours d'écriture : son effet s'affiche aussitôt dans le texte. */
  patchEdit(patch: Partial<RuleDef>) {
    const e = this.engine;
    const ed = this.edit;
    if (!e || !ed) return;
    const r: RuleDef = { ...ed.r, ...patch };
    for (const k of Object.keys(r) as Array<keyof RuleDef>) if (r[k] === undefined) delete r[k];
    this.edit = { ...ed, r };
    // une règle nouvelle qui devient (ou cesse d'être) une règle d'accents change de place
    const tail = (k: RuleDef['kind']) => k === 'lex' || k === 'join';
    if (ed.isNew && r.kind !== ed.r.kind && (tail(r.kind) || tail(ed.r.kind))) e.setRules(placeNew(e.ruleDefs.filter((x) => x.id !== ed.id), r));
    else e.setRules(e.ruleDefs.map((x) => (x.id === ed.id ? r : x)));
    this.touch(false);
  }

  moveEdit(dir: -1 | 1) {
    const e = this.engine;
    const ed = this.edit;
    if (!e || !ed) return;
    const list = [...e.ruleDefs];
    const i = list.findIndex((x) => x.id === ed.id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    e.setRules(list);
    this.touch(false);
  }

  editIndex(): number {
    return this.engine?.ruleDefs.findIndex((x) => x.id === this.edit?.id) ?? -1;
  }

  /** Mots déjà traités dont la forme change avec la règle telle qu'elle est écrite (ou déplacée). */
  editImpact = $derived.by(() => {
    void this.rev;
    const e = this.engine;
    const ed = this.edit;
    if (!e || !ed) return [] as Array<{ orig: string; was: string; now: string; n: number }>;
    const g = new Map<string, { orig: string; was: string; now: string; n: number }>();
    for (const [w, was] of ed.base) {
      const now = e.form(w);
      if (now === was) continue;
      const orig = e.orig(w);
      const k = orig + '\u0001' + was + '\u0001' + now;
      const x = g.get(k);
      if (x) x.n++;
      else g.set(k, { orig, was, now, n: 1 });
    }
    return [...g.values()].sort((a, b) => b.n - a.n);
  });

  /** Vérifie les exemples et contre-exemples de la règle en cours d'écriture. */
  checkExamples(r: RuleDef) {
    const c = compileRule({ ...r, off: false }, this.lexicon);
    const ex = (r.ex ?? []).map((x) => {
      const forms = formsOf(c, x.a, x.a);
      const ok = forms.includes(x.b);
      return { ...x, ok, got: forms.join(' / ') };
    });
    const cex = (r.cex ?? []).map((w) => {
      const forms = formsOf(c, w, w);
      const ok = forms.every((f) => f === w);
      return { w, ok, got: forms.filter((f) => f !== w).join(' / ') };
    });
    return { ex, cex, bad: ex.filter((x) => !x.ok).length + cex.filter((x) => !x.ok).length };
  }

  saveEdit() {
    const e = this.engine;
    const ed = this.edit;
    if (!e || !ed) return;
    const id = ed.id;
    this.edit = null;
    this.touch();
    this.openPreview(id);
  }

  closeEdit() {
    const e = this.engine;
    const ed = this.edit;
    if (!e || !ed) return;
    e.setRules(ed.saved);
    this.edit = null;
    this.touch(false);
  }

  deleteEdit() {
    const e = this.engine;
    const ed = this.edit;
    if (!e || !ed) return;
    if (!ed.isNew && e.wordsWithDecision(ed.id).length) return;
    e.setRules(ed.saved.filter((x) => x.id !== ed.id));
    this.edit = null;
    this.touch();
  }

  /** Règle d'un profil partagé : copie dans « Ce texte », placée juste après ; l'originale est désactivée ici. */
  copyToText() {
    const e = this.engine;
    const ed = this.edit;
    if (!e || !ed) return;
    const src = ed.saved.find((x) => x.id === ed.id);
    if (!src) return;
    const copy: RuleDef = { ...src, id: 't' + this.seq++, prof: 'texte', off: false };
    delete copy.off;
    const list = ed.saved.map((x) => (x.id === src.id ? { ...x, off: true } : x));
    list.splice(list.findIndex((x) => x.id === src.id) + 1, 0, copy);
    e.setRules(list);
    this.edit = { ...ed, id: copy.id, isNew: true, r: copy };
    this.touch(false);
  }

  /** Désactive (ou réactive) dans ce texte une règle de profil. */
  toggleOff() {
    const e = this.engine;
    const ed = this.edit;
    if (!e || !ed) return;
    const off = !ed.r.off;
    const saved = ed.saved.map((x) => (x.id === ed.id ? { ...x, off: off || undefined } : x));
    const r = { ...ed.r, off: off || undefined };
    e.setRules(e.ruleDefs.map((x) => (x.id === ed.id ? r : x)));
    this.edit = { ...ed, r, saved, initial: JSON.stringify(e.ruleDefs) };
    this.touch();
  }

  // ------------------------------------------------------------ journal

  undo(opId: number) {
    const e = this.engine;
    if (!e) return;
    const res = e.undo(opId);
    this.notice = res.kept ? count(res.restored, 'mot remis', 'mots remis') + ' comme avant ; ' + count(res.kept, 'laissé tel quel (décidé depuis).', 'laissés tels quels (décidés depuis).') : '';
    this.touch();
  }

  // ------------------------------------------------------------ fichier de texte importé

  textTitle = $derived(this.meta.title || 'Sans titre');

  blockRunsText(b: number): string {
    return runsText(this.blocs[b]?.runs ?? []);
  }

  fingerprint(): string {
    return this.engine ? docFingerprint(this.engine.doc) : '';
  }
}

export const atelier = new Atelier();
