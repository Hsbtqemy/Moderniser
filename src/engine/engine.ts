/**
 * Moteur de modernisation.
 *
 * Principes (voir le cahier des charges) :
 * - le texte d'origine n'est jamais modifié ;
 * - rien ne s'applique sans décision de l'expert : une règle produit des
 *   candidats, l'expert choisit lesquels appliquer ;
 * - chaque décision est enregistrée au journal et peut être annulée ;
 * - une correction à la main l'emporte sur les règles.
 *
 * La forme modernisée d'un mot se calcule en faisant passer sa forme d'origine
 * par les règles, dans l'ordre de la liste, en ne retenant que celles que
 * l'expert a appliquées à ce mot (avec la variante choisie).
 *
 * Volumétrie : la forme d'un mot ne dépend que de sa forme d'origine et des
 * décisions prises pour lui. Les mots sont donc regroupés par (forme, décisions)
 * et chaque calcul est fait une fois par groupe : sur un texte de 150 000 mots,
 * il y a environ 20 000 groupes au départ.
 */

import type { Doc } from './text';
import { compileRule, type CompiledRule, type RuleDef } from './rules';
import { EMPTY_LEXICON, fold, isKnownWord, type Lexicon } from './lexicon';

/** Portée d'une opération : tout le texte, ou un intervalle de blocs [from, to] (bornes comprises). */
export type Scope = 'all' | { from: number; to: number };

export interface ManualEntry {
  text: string;
  /** manual : correction à la main ; variant : variante retenue ; kept : forme conservée après mise à jour d'une règle. */
  kind: 'manual' | 'variant' | 'kept';
}

export interface Candidate {
  /** Numéro du mot dans le texte. */
  w: number;
  /** Jonction : numéro du second mot (le passage va de `w` à `w2`). */
  w2?: number;
  before: string;
  after: string;
  /** Formes possibles (plusieurs pour une règle à variantes). */
  forms: string[];
  /** L'expert doit choisir la variante pour ce mot. */
  each: boolean;
  /** Règles placées plus haut, pas encore appliquées à ce mot, qui changeraient le résultat. */
  deps: string[];
  /** Forme obtenue si ces règles étaient appliquées d'abord. */
  depForm: string;
  /** Aperçu de toutes les règles : pour chaque forme possible, les règles à appliquer et leur variante. */
  picks?: ReadonlyArray<ReadonlyMap<string, number>>;
}

/** Identifiant de l'aperçu de toutes les règles à la fois. */
export const ALL_RULES = '*';

/** Formes proposées au plus pour un mot, toutes règles confondues. */
const MAX_OPTIONS = 8;

export interface CandidateResult {
  ruleId: string;
  items: Candidate[];
  /** Mots corrigés à la main : la règle ne les touche pas. */
  skipped: number;
  /** Mots fixés par une liste de formes définitives placée plus haut. */
  fixed: number;
  /** Mots que la règle changera une fois appliquées les règles placées plus haut. */
  waiting: number;
  /** Nombre de groupes (forme, décisions) examinés. */
  groups: number;
}

export interface Proposition {
  ruleId: string;
  label: string;
  forms: string[];
  each: boolean;
  deps: string[];
  depForm: string;
}

export interface ChainStep {
  from: string;
  to: string;
  label: string;
  /** Règle qui a fait ce changement (absente pour une correction à la main). */
  ruleId?: string;
}

export interface OpEntry {
  w: number;
  /** Règle posée, si l'opération en applique plusieurs. */
  r?: string;
  /** Variante en place avant l'opération (undefined : règle non appliquée). */
  prevVi?: number;
  /** Variante posée par l'opération. */
  vi?: number;
  prevManual?: ManualEntry;
  manual?: ManualEntry;
}

export interface Op {
  id: number;
  type: 'rule' | 'manual';
  ruleId?: string;
  label: string;
  scopeLabel?: string;
  /** Date ISO. */
  at: string;
  entries: OpEntry[];
  undone?: boolean;
}

export interface EngineState {
  format: 'moderniser-etat';
  version: 1;
  fingerprint: string;
  decisions: Array<[number, Record<string, number>]>;
  manual: Array<[number, ManualEntry]>;
  journal: Op[];
  seq: number;
}

/** Deux mots joints : le premier porte la décision, le second est absorbé. */
export interface Junction {
  left: number;
  right: number;
  /** Forme des deux mots joints. */
  text: string;
  /** Passage avant la jonction : les deux mots modernisés et ce qui les sépare dans l'original. */
  before: string;
  ruleId: string;
}

/** Ce qui peut séparer deux mots que l'on joint : des espaces, un trait d'union, une apostrophe. */
export const JOINABLE = /^(?:[ \u00a0\t]+|[ \u00a0]*[-‐‑][ \u00a0]*|['’])$/u;

/** Même forme, quels que soient le trait d'union (- ‐ ‑) et l'apostrophe (' ’). */
const sameLink = (a: string, b: string) => a === b || a.replace(/[‐‑]/g, '-').replace(/’/g, "'") === b.replace(/[‐‑]/g, '-').replace(/’/g, "'");

interface ChainResult {
  w: string;
  lockedBy: CompiledRule | null;
}

/**
 * Calculs gardés pour un groupe (forme d'origine, décisions) :
 * la forme du mot avant chaque règle, la forme finale, et la forme obtenue
 * en ajoutant chaque règle (variante 1). Ce dernier calcul est presque
 * toujours immédiat : si la règle ne change pas la forme qu'elle reçoit,
 * le résultat est la forme finale.
 */
interface GroupCache {
  prefix: string[];
  /** Indice de la liste de formes définitives qui a fixé la forme, -1 sinon. */
  lockIdx: number;
  base: string;
  plus: Array<string | undefined>;
}

type Pick = (r: CompiledRule) => number | null | undefined;

/** Fait passer un mot par la suite des règles retenues. */
export function runChain(
  orig: string,
  rules: readonly CompiledRule[],
  pick: Pick,
  onStep?: (r: CompiledRule, before: string, after: string, lockedBy: CompiledRule | null) => void,
): ChainResult {
  let w = orig;
  let lockedBy: CompiledRule | null = null;
  for (const r of rules) {
    const vi = pick(r);
    if (vi === null || vi === undefined) continue;
    if (lockedBy) {
      onStep?.(r, w, w, lockedBy);
      continue;
    }
    const n = r.fn(w, orig, vi);
    onStep?.(r, w, n, null);
    if (r.final && r.matches && r.matches(w, orig)) lockedBy = r;
    w = n;
  }
  return { w, lockedBy };
}

const CACHE_LIMIT = 400_000;

export class Engine {
  readonly doc: Doc;
  private lex: Lexicon;

  get lexicon(): Lexicon {
    return this.lex;
  }
  private defs: RuleDef[] = [];
  private compiled: CompiledRule[] = [];
  private ruleIndex = new Map<string, number>();

  /** Décisions par mot : règle → variante. */
  private dec: Array<Map<string, number> | undefined>;
  /** Signature des décisions par mot (clé de groupe). */
  private sig: string[];
  private manualMap = new Map<number, ManualEntry>();
  private ops: Op[] = [];
  private seq = 1;

  private cache = new Map<string, GroupCache>();
  private groupsCache: Map<string, number[]> | null = null;
  /** Augmente à chaque changement (règles, décisions, corrections) : clé des calculs gardés ci-dessous. */
  private ver = 0;
  private finalsMemo: { ver: number; forms: string[] } | null = null;
  private juncMemo: { ver: number; left: Map<number, Junction>; right: Map<number, number> } | null = null;
  private startsMemo: { ver: number; byRule: Map<string, number[]> } | null = null;
  private joinCandMemo = new Map<string, Candidate[]>();
  private foldMemo = new Map<string, string>();

  constructor(doc: Doc, defs: RuleDef[] = [], lexicon: Lexicon = EMPTY_LEXICON) {
    this.doc = doc;
    this.lex = lexicon;
    const n = doc.wordForm.length;
    this.dec = new Array(n);
    this.sig = new Array<string>(n).fill('');
    this.setRules(defs);
  }

  // ---------------------------------------------------------------- règles

  get rules(): readonly CompiledRule[] {
    return this.compiled;
  }

  get ruleDefs(): readonly RuleDef[] {
    return this.defs;
  }

  /** Remplace la liste des règles (ordre compris). Les décisions déjà prises sont gardées. */
  setRules(defs: RuleDef[], lexicon?: Lexicon): void {
    if (lexicon) this.lex = lexicon;
    const ids = new Set<string>();
    for (const d of defs) {
      if (ids.has(d.id)) throw new Error('Identifiant de règle en double : ' + d.id);
      ids.add(d.id);
    }
    this.defs = defs.slice();
    this.compiled = this.defs.map((d) => compileRule(d, this.lex));
    this.ruleIndex = new Map(this.compiled.map((r, i) => [r.id, i]));
    this.cache.clear();
    this.changed();
  }

  private changed(): void {
    this.ver++;
    this.joinCandMemo.clear();
  }

  rule(id: string): CompiledRule | undefined {
    const i = this.ruleIndex.get(id);
    return i === undefined ? undefined : this.compiled[i];
  }

  // ---------------------------------------------------------------- mots

  get wordCount(): number {
    return this.doc.wordForm.length;
  }

  orig(w: number): string {
    return this.doc.forms[this.doc.wordForm[w]];
  }

  manual(w: number): ManualEntry | undefined {
    return this.manualMap.get(w);
  }

  decisionsOf(w: number): ReadonlyMap<string, number> {
    return this.dec[w] ?? new Map();
  }

  /** Forme obtenue par les règles appliquées (sans la correction à la main). */
  ruleForm(w: number, extra?: { ruleId: string; vi: number } | ReadonlyMap<string, number>): string {
    const extras = !extra ? undefined : extra instanceof Map ? new Map(extra) : new Map([[(extra as { ruleId: string }).ruleId, (extra as { vi: number }).vi]]);
    return this.compute(this.doc.wordForm[w], this.dec[w], this.sig[w], extras).w;
  }

  /** Forme modernisée finale : la correction à la main si elle existe, sinon la forme des règles. */
  form(w: number): string {
    const m = this.manualMap.get(w);
    return m ? m.text : this.ruleForm(w);
  }

  /** Texte modernisé d'un bloc. */
  blockText(b: number): string {
    const doc = this.doc;
    const text = doc.blocks[b].text;
    const [t0, t1] = doc.blockTokens[b];
    let w = doc.blockWords[b][0];
    let out = '';
    for (let i = t0; i < t1; i++) {
      if (doc.tokWord[i]) {
        const j = this.junction(w);
        if (j && j.left === w) {
          out += j.text;
          i = doc.wordToken[j.right];
          w = j.right + 1;
        } else out += this.form(w++);
      } else out += text.slice(doc.tokStart[i], i + 1 < t1 ? doc.tokStart[i + 1] : text.length);
    }
    return out;
  }

  // ---------------------------------------------------------------- jonctions

  private fold(s: string): string {
    let f = this.foldMemo.get(s);
    if (f === undefined) {
      if (this.foldMemo.size > 200_000) this.foldMemo.clear();
      this.foldMemo.set(s, (f = fold(s)));
    }
    return f;
  }

  /** Forme modernisée de chaque mot (gardée jusqu'au prochain changement). */
  private finals(): string[] {
    if (this.finalsMemo?.ver === this.ver) return this.finalsMemo.forms;
    const forms = new Array<string>(this.wordCount);
    for (const words of this.groups().values()) {
      const w0 = words[0];
      const f = this.compute(this.doc.wordForm[w0], this.dec[w0], this.sig[w0]).w;
      for (const w of words) forms[w] = f;
    }
    for (const [w, m] of this.manualMap) forms[w] = m.text;
    this.finalsMemo = { ver: this.ver, forms };
    return forms;
  }

  /** Ce qui sépare le mot `w` du suivant, s'ils peuvent être joints (même bloc, rien d'autre entre eux) ; sinon null. */
  separator(w: number): string | null {
    const d = this.doc;
    if (w < 0 || w + 1 >= this.wordCount || d.wordBlock[w] !== d.wordBlock[w + 1]) return null;
    const t = d.wordToken[w];
    if (d.wordToken[w + 1] !== t + 2) return null;
    const txt = d.blocks[d.wordBlock[w]].text.slice(d.tokStart[t + 1], d.tokStart[t + 2]);
    return JOINABLE.test(txt) ? txt : null;
  }

  private joinRules(): CompiledRule[] {
    return this.compiled.filter((r) => r.join && !r.off);
  }

  /** Jonctions en place : celles que l'expert a appliquées et qui valent encore pour les formes actuelles. */
  private junctions(): { left: Map<number, Junction>; right: Map<number, number> } {
    if (this.juncMemo?.ver === this.ver) return this.juncMemo;
    const left = new Map<number, Junction>();
    const right = new Map<number, number>();
    const rules = this.joinRules();
    if (rules.length) {
      const F = this.finals();
      for (let w = 0; w < this.wordCount - 1; w++) {
        const d = this.dec[w];
        if (!d || right.has(w)) continue;
        for (const r of rules) {
          const vi = d.get(r.id);
          if (vi === undefined) continue;
          const sep = this.separator(w);
          if (sep === null) break;
          const text = r.join!(F[w], F[w + 1], this.orig(w), this.orig(w + 1), vi);
          if (text === null) continue;
          left.set(w, { left: w, right: w + 1, text, before: F[w] + sep + F[w + 1], ruleId: r.id });
          right.set(w + 1, w);
          break;
        }
      }
    }
    this.juncMemo = { ver: this.ver, left, right };
    return this.juncMemo;
  }

  /** Jonction dont le mot fait partie (premier ou second mot), ou null. */
  junction(w: number): Junction | null {
    const J = this.junctions();
    const l = J.left.get(w);
    if (l) return l;
    const r = J.right.get(w);
    return r === undefined ? null : J.left.get(r)!;
  }

  /** Forme affichée : celle des deux mots joints si le mot fait partie d'une jonction, sinon sa forme modernisée. */
  shown(w: number): string {
    return this.junction(w)?.text ?? this.form(w);
  }

  /** Texte d'origine des mots `w` à `w2` (mêmes bloc), séparateurs compris. */
  span(w: number, w2: number): string {
    const d = this.doc;
    const b = d.wordBlock[w];
    const t = d.wordToken[w2];
    const end = t + 1 < d.blockTokens[b][1] ? d.tokStart[t + 1] : d.blocks[b].text.length;
    return d.blocks[b].text.slice(d.tokStart[d.wordToken[w]], end);
  }

  /**
   * Mots qui peuvent être le premier d'une jonction, pour chaque règle de jonction (dans l'ordre du texte).
   * Les mots sont marqués par groupe de même forme : seules les paires possibles sont ensuite examinées.
   */
  private joinStarts(): Map<string, number[]> {
    if (this.startsMemo?.ver === this.ver) return this.startsMemo.byRule;
    const F = this.finals();
    const n = this.wordCount;
    const byRule = new Map<string, number[]>();
    const rules = this.joinRules();
    // par règle, une marque par mot : 1 = premier mot possible, 2 = second mot possible
    const marks = rules.map(() => new Uint8Array(n));
    const mark = (r: CompiledRule, f: string, o: string) => (r.joinFirst!.has(f) || r.joinFirst!.has(o) ? 1 : 0) | (r.joinSecond!.has(f) || r.joinSecond!.has(o) ? 2 : 0);
    if (rules.length) {
      for (const words of this.groups().values()) {
        const w0 = words[0];
        const orig = this.orig(w0);
        const cur = this.compute(this.doc.wordForm[w0], this.dec[w0], this.sig[w0]).w;
        const o = fold(orig);
        const f = cur === orig ? o : fold(cur);
        rules.forEach((r, i) => {
          const m = mark(r, f, o);
          if (m) for (const w of words) marks[i][w] = m;
        });
      }
      // une correction à la main a sa propre forme
      for (const w of this.manualMap.keys()) rules.forEach((r, i) => (marks[i][w] = mark(r, fold(F[w]), fold(this.orig(w)))));
    }
    rules.forEach((r, i) => {
      const list: number[] = [];
      const m = marks[i];
      for (let w = 0; w + 1 < n; w++) if (m[w] & 1 && m[w + 1] & 2) list.push(w);
      byRule.set(r.id, list);
    });
    this.startsMemo = { ver: this.ver, byRule };
    return byRule;
  }

  /** Candidat d'une règle de jonction pour le mot `w` et le suivant (sans tenir compte des jonctions en place). */
  private joinAt(r: CompiledRule, w: number, F: string[]): Candidate | null {
    if (w + 1 >= this.wordCount) return null;
    if (!r.joinSecond!.has(this.fold(F[w + 1])) && !r.joinSecond!.has(this.fold(this.orig(w + 1)))) return null;
    if (!r.joinFirst!.has(this.fold(F[w])) && !r.joinFirst!.has(this.fold(this.orig(w)))) return null;
    const sep = this.separator(w);
    if (sep === null) return null;
    const forms: string[] = [];
    for (let vi = 0; vi < r.maxVars; vi++) {
      const t = r.join!(F[w], F[w + 1], this.orig(w), this.orig(w + 1), vi);
      if (t !== null && !forms.includes(t)) forms.push(t);
    }
    if (!forms.length) return null;
    const before = F[w] + sep + F[w + 1];
    // déjà la forme visée (« peut-être » : la variante « peut être » n'est pas à proposer)
    if (sameLink(forms[0], before)) return null;
    return { w, w2: w + 1, before, after: forms[0], forms, each: r.each && forms.length > 1, deps: [], depForm: '' };
  }

  /** Candidats d'une règle de jonction : paires de mots voisins, hors jonctions déjà en place. */
  private joinCandidates(r: CompiledRule, scope: Scope): Candidate[] {
    const key = r.id + '|' + (scope === 'all' ? 'all' : scope.from + '-' + scope.to);
    const hit = this.joinCandMemo.get(key);
    if (hit) return hit;
    const out: Candidate[] = [];
    if (!r.off && r.join) {
      const F = this.finals();
      const J = this.junctions();
      const [w0, w1] = scope === 'all' ? [0, this.wordCount] : [this.doc.blockWords[scope.from]?.[0] ?? 0, this.doc.blockWords[scope.to]?.[1] ?? 0];
      for (const w of this.joinStarts().get(r.id) ?? []) {
        if (w < w0) continue;
        if (w >= w1 || w >= this.wordCount - 1) break;
        if (this.dec[w]?.has(r.id) || J.left.has(w) || J.right.has(w) || J.left.has(w + 1)) continue;
        const c = this.joinAt(r, w, F);
        if (c) out.push(c);
      }
    }
    this.joinCandMemo.set(key, out);
    return out;
  }

  // ---------------------------------------------------------------- calcul

  /** Calculs gardés pour un groupe (forme, décisions). */
  private gc(formId: number, dec: ReadonlyMap<string, number> | undefined, sig: string): GroupCache {
    const key = formId + '#' + sig;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const orig = this.doc.forms[formId];
    const rules = this.compiled;
    const prefix = new Array<string>(rules.length + 1);
    let w = orig;
    let lockIdx = -1;
    for (let i = 0; i < rules.length; i++) {
      prefix[i] = w;
      const r = rules[i];
      const vi = dec?.get(r.id);
      if (vi === undefined || lockIdx >= 0) continue;
      const n = r.fn(w, orig, vi);
      if (r.final && r.matches && r.matches(w, orig)) lockIdx = i;
      w = n;
    }
    prefix[rules.length] = w;
    const g: GroupCache = { prefix, lockIdx, base: w, plus: new Array(rules.length) };
    if (this.cache.size > CACHE_LIMIT) this.cache.clear();
    this.cache.set(key, g);
    return g;
  }

  /** Forme obtenue en ajoutant la règle `idx` (première variante) aux décisions du groupe. */
  private plus(formId: number, dec: ReadonlyMap<string, number> | undefined, sig: string, idx: number): string {
    const g = this.gc(formId, dec, sig);
    const known = g.plus[idx];
    if (known !== undefined) return known;
    const r = this.compiled[idx];
    let res: string;
    if (dec?.has(r.id)) {
      res = this.compute(formId, dec, sig, new Map([[r.id, 0]]), true).w;
    } else if (g.lockIdx >= 0 && g.lockIdx < idx) {
      res = g.base;
    } else {
      const orig = this.doc.forms[formId];
      const p = g.prefix[idx];
      const changes = r.fn(p, orig, 0) !== p || (r.final && !!r.matches && r.matches(p, orig));
      res = changes ? this.compute(formId, dec, sig, new Map([[r.id, 0]]), true).w : g.base;
    }
    g.plus[idx] = res;
    return res;
  }

  /**
   * Forme d'un mot de forme `formId` avec ses décisions, plus des décisions
   * supplémentaires (`extras`, qui l'emportent).
   */
  private compute(formId: number, dec: ReadonlyMap<string, number> | undefined, sig: string, extras?: Map<string, number>, raw = false): ChainResult {
    if (!raw) {
      if (!extras || !extras.size) {
        const g = this.gc(formId, dec, sig);
        return { w: g.base, lockedBy: g.lockIdx >= 0 ? this.compiled[g.lockIdx] : null };
      }
      if (extras.size === 1) {
        const [[rid, vi]] = extras;
        const idx = this.ruleIndex.get(rid);
        if (vi === 0 && idx !== undefined && !dec?.has(rid)) return { w: this.plus(formId, dec, sig, idx), lockedBy: null };
      }
    }
    const orig = this.doc.forms[formId];
    return runChain(orig, this.compiled, (r) => extras?.get(r.id) ?? dec?.get(r.id) ?? null);
  }

  /** Groupes de mots de même forme d'origine et mêmes décisions. */
  private groups(): Map<string, number[]> {
    if (this.groupsCache) return this.groupsCache;
    const g = new Map<string, number[]>();
    const wf = this.doc.wordForm;
    for (let w = 0; w < wf.length; w++) {
      const key = wf[w] + '#' + this.sig[w];
      const list = g.get(key);
      if (list) list.push(w);
      else g.set(key, [w]);
    }
    this.groupsCache = g;
    return g;
  }

  private inScope(scope: Scope, w: number): boolean {
    if (scope === 'all') return true;
    const b = this.doc.wordBlock[w];
    return b >= scope.from && b <= scope.to;
  }

  /** Règles placées avant `idx`, actives. */
  private earlier(idx: number): CompiledRule[] {
    return this.compiled.slice(0, idx).filter((e) => !e.off);
  }

  private formsAt(formId: number, dec: ReadonlyMap<string, number> | undefined, sig: string, rule: CompiledRule): string[] {
    const out: string[] = [];
    for (let i = 0; i < rule.maxVars; i++) {
      const f = this.compute(formId, dec, sig, new Map([[rule.id, i]])).w;
      if (!out.includes(f)) out.push(f);
    }
    return out;
  }

  private depsOf(formId: number, dec: ReadonlyMap<string, number> | undefined, sig: string, rule: CompiledRule, idx: number, after: string): CompiledRule[] {
    const orig = this.doc.forms[formId];
    const out: CompiledRule[] = [];
    for (const e of this.earlier(idx)) {
      if (dec?.has(e.id)) continue;
      const first = this.compute(formId, dec, sig, new Map([[e.id, 0], [rule.id, 0]])).w;
      // sans effet sur ce mot (exception, par exemple) : rien à appliquer d'abord
      if (first === after) continue;
      const later = e.fn(after, orig, 0);
      if (first !== later) out.push(e);
    }
    return out;
  }

  private lockedBefore(formId: number, dec: ReadonlyMap<string, number> | undefined, sig: string, idx: number): boolean {
    const g = this.gc(formId, dec, sig);
    return g.lockIdx >= 0 && g.lockIdx < idx;
  }

  // ---------------------------------------------------------------- aperçu

  /** Candidats d'une règle : les mots qu'elle changerait, avec la forme avant et après. */
  candidates(ruleId: string, scope: Scope = 'all'): CandidateResult {
    const res: CandidateResult = { ruleId, items: [], skipped: 0, fixed: 0, waiting: 0, groups: 0 };
    const idx = this.ruleIndex.get(ruleId);
    if (idx === undefined) return res;
    const rule = this.compiled[idx];
    if (rule.off) return res;
    if (rule.join) {
      res.items = this.joinCandidates(rule, scope).slice();
      return res;
    }
    const earlier = this.earlier(idx);

    for (const words of this.groups().values()) {
      const inScope = scope === 'all' ? words : words.filter((w) => this.inScope(scope, w));
      if (!inScope.length) continue;
      const w0 = inScope[0];
      const formId = this.doc.wordForm[w0];
      const dec = this.dec[w0];
      const sig = this.sig[w0];
      if (dec?.has(ruleId)) continue;
      res.groups++;

      const before = this.compute(formId, dec, sig).w;
      const after = this.compute(formId, dec, sig, new Map([[ruleId, 0]])).w;

      if (after === before) {
        const orig = this.doc.forms[formId];
        if (rule.fn(before, orig, 0) !== before && this.lockedBefore(formId, dec, sig, idx)) {
          res.fixed += inScope.length;
          continue;
        }
        const free = inScope.filter((w) => !this.manualMap.has(w)).length;
        if (!free) continue;
        // changerait-il une fois les règles du dessus appliquées ?
        // Si aucune règle du dessus ne change seule la forme, les appliquer toutes ne la change pas non plus.
        let someEarlier = false;
        for (const e of earlier) {
          if (dec?.has(e.id)) continue;
          if (this.plus(formId, dec, sig, this.ruleIndex.get(e.id)!) !== before) {
            someEarlier = true;
            break;
          }
        }
        if (!someEarlier) continue;
        const all = new Map<string, number>();
        for (const e of earlier) if (!dec?.has(e.id)) all.set(e.id, 0);
        const a = this.compute(formId, dec, sig, all).w;
        const withRule = new Map(all);
        withRule.set(ruleId, 0);
        if (a !== this.compute(formId, dec, sig, withRule).w) res.waiting += free;
        continue;
      }

      const forms = rule.maxVars > 1 ? this.formsAt(formId, dec, sig, rule) : [after];
      const deps = this.depsOf(formId, dec, sig, rule, idx, after);
      let depForm = '';
      if (deps.length) {
        const wd = new Map<string, number>();
        for (const e of deps) wd.set(e.id, 0);
        wd.set(ruleId, 0);
        depForm = this.compute(formId, dec, sig, wd).w;
      }
      const depLabels = deps.map((e) => e.label);
      const each = rule.each && forms.length > 1;
      for (const w of inScope) {
        if (this.manualMap.has(w)) {
          res.skipped++;
          continue;
        }
        res.items.push({ w, before, after, forms, each, deps: depLabels, depForm });
      }
    }
    res.items.sort((a, b) => a.w - b.w);
    return res;
  }

  /**
   * Toutes les règles à la fois : les mots qu'elles changeraient, de leur forme actuelle à la forme au bout
   * des règles, dans l'ordre. Une jonction porte sur deux mots déjà modernisés : elle n'est proposée que si
   * ni l'un ni l'autre n'attend un changement.
   */
  overview(scope: Scope = 'all'): CandidateResult {
    const res: CandidateResult = { ruleId: ALL_RULES, items: [], skipped: 0, fixed: 0, waiting: 0, groups: 0 };
    const rules = this.compiled.filter((r) => !r.off && !r.join);
    const busy = new Set<number>();
    for (const words of this.groups().values()) {
      const inScope = scope === 'all' ? words : words.filter((w) => this.inScope(scope, w));
      if (!inScope.length) continue;
      const formId = this.doc.wordForm[inScope[0]];
      const dec = this.dec[inScope[0]];
      const sig = this.sig[inScope[0]];
      // aucune règle ne change seule la forme : toutes ensemble non plus
      if (!this.hasProposition(formId, dec, sig)) continue;
      const before = this.compute(formId, dec, sig).w;
      const o = this.optionsOf(this.doc.forms[formId], dec, rules);
      if (o.forms.length === 1 ? o.forms[0] === before : o.forms[0] === before && !o.each) continue;
      res.groups++;
      for (const w of inScope) {
        if (this.manualMap.has(w)) res.skipped++;
        else {
          busy.add(w);
          res.items.push({ w, before, after: o.forms[0], forms: o.forms, each: o.each, deps: [], depForm: '', picks: o.picks });
        }
      }
    }
    for (const r of this.joinRules())
      for (const c of this.joinCandidates(r, scope)) {
        if (busy.has(c.w) || busy.has(c.w2!)) continue;
        busy.add(c.w).add(c.w2!);
        res.items.push({ ...c, picks: c.forms.map((_, vi) => new Map([[r.id, vi]])) });
      }
    res.items.sort((a, b) => a.w - b.w);
    return res;
  }

  /** Formes possibles d'un mot si toutes les règles en attente s'appliquaient, la forme par défaut d'abord. */
  private optionsOf(orig: string, dec: ReadonlyMap<string, number> | undefined, rules: readonly CompiledRule[]): { forms: string[]; each: boolean; picks: Array<ReadonlyMap<string, number>> } {
    type State = { s: string; picks: Map<string, number>; locked: boolean };
    let each = false;
    let states: State[] = [{ s: orig, picks: new Map(), locked: false }];
    for (const r of rules) {
      const had = dec?.get(r.id);
      const next: State[] = [];
      const add = (x: State) => {
        if (next.length < MAX_OPTIONS && !next.some((y) => y.s === x.s)) next.push(x);
      };
      for (const st of states) {
        if (st.locked) {
          add(st);
          continue;
        }
        const locked = r.final && !!r.matches?.(st.s, orig);
        const first = r.fn(st.s, orig, had ?? 0);
        if (had !== undefined || first === st.s) {
          add(first === st.s && !locked ? st : { ...st, s: first, locked });
          continue;
        }
        const seen = new Set<string>();
        for (let vi = 0; vi < r.maxVars; vi++) {
          const s = vi ? r.fn(st.s, orig, vi) : first;
          if (seen.has(s)) continue;
          seen.add(s);
          add({ s, picks: new Map(st.picks).set(r.id, vi), locked });
        }
        if (r.each && seen.size > 1) each = true;
      }
      states = next;
    }
    // une seule des formes à choisir est un mot connu : c'est elle qu'on propose
    if (each) {
      const known = states.filter((x) => isKnownWord(this.lex, x.s));
      if (known.length === 1) {
        states = [known[0], ...states.filter((x) => x !== known[0])];
        each = false;
      }
    }
    return { forms: states.map((x) => x.s), each: each && states.length > 1, picks: states.map((x) => x.picks) };
  }

  /** Nombre de candidats de chaque règle (affiché à côté de la règle). Même compte que `candidates(…).items.length`. */
  counts(scope: Scope = 'all'): Map<string, number> {
    const out = new Map<string, number>();
    for (const r of this.compiled) out.set(r.id, 0);
    const n = this.compiled.length;
    const totals = new Array<number>(n).fill(0);
    for (const words of this.groups().values()) {
      let free = 0;
      for (const w of words) if (!this.manualMap.has(w) && this.inScope(scope, w)) free++;
      if (!free) continue;
      const w0 = words[0];
      const formId = this.doc.wordForm[w0];
      const dec = this.dec[w0];
      const sig = this.sig[w0];
      const base = this.gc(formId, dec, sig).base;
      for (let i = 0; i < n; i++) {
        const r = this.compiled[i];
        if (r.off || r.join || dec?.has(r.id)) continue;
        if (this.plus(formId, dec, sig, i) !== base) totals[i] += free;
      }
    }
    this.compiled.forEach((r, i) => out.set(r.id, r.join ? this.joinCandidates(r, scope).length : totals[i]));
    return out;
  }

  /** Règles qui proposent un changement pour ce mot (fiche du mot). */
  propositions(w: number): Proposition[] {
    if (this.manualMap.has(w)) return [];
    const formId = this.doc.wordForm[w];
    const dec = this.dec[w];
    const sig = this.sig[w];
    const before = this.compute(formId, dec, sig).w;
    const out: Proposition[] = [];
    const J = this.junctions();
    this.compiled.forEach((r, idx) => {
      if (r.off || dec?.has(r.id)) return;
      if (r.join) {
        if (J.left.has(w) || J.right.has(w) || J.left.has(w + 1)) return;
        const c = this.joinAt(r, w, this.finals());
        if (c) out.push({ ruleId: r.id, label: r.label, forms: c.forms, each: c.each, deps: [], depForm: '' });
        return;
      }
      const after = this.compute(formId, dec, sig, new Map([[r.id, 0]])).w;
      if (after === before) return;
      const forms = r.maxVars > 1 ? this.formsAt(formId, dec, sig, r) : [after];
      const deps = this.depsOf(formId, dec, sig, r, idx, after);
      let depForm = '';
      if (deps.length) {
        const wd = new Map<string, number>();
        for (const e of deps) wd.set(e.id, 0);
        wd.set(r.id, 0);
        depForm = this.compute(formId, dec, sig, wd).w;
      }
      out.push({ ruleId: r.id, label: r.label, forms, each: r.each && forms.length > 1, deps: deps.map((e) => e.label), depForm });
    });
    return out;
  }

  /** Une règle (hors jonctions, et hors `ignore`) changerait-elle encore les mots de ce groupe ? */
  private hasProposition(formId: number, dec: ReadonlyMap<string, number> | undefined, sig: string, ignore?: string): boolean {
    const before = this.compute(formId, dec, sig).w;
    return this.compiled.some((r) => !r.off && !r.join && r.id !== ignore && !dec?.has(r.id) && this.compute(formId, dec, sig, new Map([[r.id, 0]])).w !== before);
  }

  /** Mots qui ont au moins une proposition (dans l'ordre du texte). */
  wordsWithPropositions(scope: Scope = 'all'): number[] {
    const out: number[] = [];
    for (const words of this.groups().values()) {
      const w0 = words[0];
      const formId = this.doc.wordForm[w0];
      const dec = this.dec[w0];
      const sig = this.sig[w0];
      if (!this.hasProposition(formId, dec, sig)) continue;
      for (const w of words) if (!this.manualMap.has(w) && this.inScope(scope, w)) out.push(w);
    }
    const seen = new Set(out);
    for (const r of this.joinRules()) for (const c of this.joinCandidates(r, scope)) if (!seen.has(c.w)) seen.add(c.w), out.push(c.w);
    return out.sort((a, b) => a - b);
  }

  /** Parcours d'un mot : chaque règle qui l'a changé, puis la correction à la main éventuelle. */
  chain(w: number): ChainStep[] {
    const steps: ChainStep[] = [];
    const dec = this.dec[w];
    const res = runChain(this.orig(w), this.compiled, (r) => dec?.get(r.id) ?? null, (r, a, b, lk) => {
      if (!lk && a !== b) steps.push({ from: a, to: b, label: r.label, ruleId: r.id });
    });
    const m = this.manualMap.get(w);
    if (m && m.text !== res.w) {
      const label = m.kind === 'kept' ? 'Forme conservée (ancienne version d’une règle)' : m.kind === 'variant' ? 'Variante retenue' : 'Correction manuelle';
      steps.push({ from: res.w, to: m.text, label });
    }
    const j = this.junction(w);
    if (j) steps.push({ from: j.before, to: j.text, label: this.rule(j.ruleId)?.label ?? 'Jonction', ruleId: j.left === w ? j.ruleId : undefined });
    return steps;
  }

  /** Règles qui ont effectivement changé le mot, dans l'ordre. */
  appliedRuleIds(w: number): string[] {
    return this.chain(w)
      .map((s) => s.ruleId)
      .filter((x): x is string => !!x);
  }

  // ---------------------------------------------------------------- décisions

  private static sigOf(d: Map<string, number> | undefined): string {
    if (!d || !d.size) return '';
    if (d.size === 1) {
      const [[r, v]] = d;
      return r + '=' + v;
    }
    return [...d.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([r, v]) => r + '=' + v).join(';');
  }

  private setDecision(w: number, ruleId: string, vi: number | undefined, sigMemo?: Map<string, string>): void {
    let d = this.dec[w];
    const prevSig = this.sig[w];
    if (vi === undefined) {
      if (!d || !d.has(ruleId)) return;
      d.delete(ruleId);
      if (!d.size) d = this.dec[w] = undefined;
    } else {
      if (!d) d = this.dec[w] = new Map();
      d.set(ruleId, vi);
    }
    // même signature d'avant et même décision : même signature d'après (calculée une fois par groupe)
    if (sigMemo) {
      const k = prevSig + '>' + ruleId + '=' + vi;
      let next = sigMemo.get(k);
      if (next === undefined) {
        next = Engine.sigOf(d);
        sigMemo.set(k, next);
      }
      this.sig[w] = next;
    } else this.sig[w] = Engine.sigOf(d);
    this.groupsCache = null;
    this.changed();
  }

  private setManualEntry(w: number, m: ManualEntry | undefined): void {
    if (m) this.manualMap.set(w, m);
    else this.manualMap.delete(w);
    this.changed();
  }

  /** Retire une règle des mots donnés (une jonction défaite, par exemple), en une opération du journal. */
  unapply(ruleId: string, words: readonly number[], label?: string): Op {
    const rule = this.rule(ruleId);
    const entries: OpEntry[] = [];
    for (const w of words) {
      const prevVi = this.dec[w]?.get(ruleId);
      if (prevVi === undefined) continue;
      this.setDecision(w, ruleId, undefined);
      entries.push({ w, prevVi, vi: undefined });
    }
    return this.record({ type: 'rule', ruleId, label: label ?? 'Retirée : ' + (rule?.label ?? ruleId), entries });
  }

  private record(op: Omit<Op, 'id' | 'at'>): Op {
    const full: Op = { ...op, id: this.seq++, at: new Date().toISOString() };
    this.ops.push(full);
    return full;
  }

  /**
   * Applique une règle aux mots choisis par l'expert.
   * @param choices mots et variante retenue (0 = première variante)
   */
  apply(ruleId: string, choices: Array<{ w: number; vi?: number }>, meta: { scopeLabel?: string } = {}): Op {
    const rule = this.rule(ruleId);
    if (!rule) throw new Error('Règle inconnue : ' + ruleId);
    const entries: OpEntry[] = [];
    const memo = new Map<string, string>();
    for (const c of choices) {
      const vi = c.vi ?? 0;
      const prevVi = this.dec[c.w]?.get(ruleId);
      if (prevVi === vi) continue;
      this.setDecision(c.w, ruleId, vi, memo);
      entries.push({ w: c.w, prevVi, vi });
    }
    return this.record({ type: 'rule', ruleId, label: rule.label, scopeLabel: meta.scopeLabel, entries });
  }

  /**
   * Applique les candidats d'un aperçu : tous, sauf ceux que l'expert a décochés.
   * Un candidat à variante choisie mot par mot n'est appliqué que si une variante a été choisie.
   */
  applyCandidates(result: CandidateResult, opts: { excluded?: ReadonlySet<number>; choices?: ReadonlyMap<number, number>; scopeLabel?: string } = {}): Op {
    if (result.ruleId === ALL_RULES) return this.applyOverview(result, opts);
    const list: Array<{ w: number; vi: number }> = [];
    for (const it of result.items) {
      if (opts.excluded?.has(it.w)) continue;
      const chosen = opts.choices?.get(it.w);
      if (it.each && chosen === undefined) continue;
      list.push({ w: it.w, vi: chosen ?? 0 });
    }
    return this.apply(result.ruleId, list, { scopeLabel: opts.scopeLabel });
  }

  /** Applique l'aperçu de toutes les règles, en une seule opération du journal. */
  private applyOverview(result: CandidateResult, opts: { excluded?: ReadonlySet<number>; choices?: ReadonlyMap<number, number>; scopeLabel?: string }): Op {
    const entries: OpEntry[] = [];
    const memo = new Map<string, string>();
    for (const it of result.items) {
      const chosen = opts.choices?.get(it.w);
      if (opts.excluded?.has(it.w) || (it.each && chosen === undefined)) continue;
      for (const [r, vi] of it.picks![chosen ?? 0]) {
        this.setDecision(it.w, r, vi, memo);
        entries.push({ w: it.w, r, vi });
      }
    }
    return this.record({ type: 'rule', label: 'Toutes les règles', scopeLabel: opts.scopeLabel, entries });
  }

  /** Corrige un mot à la main (ou retient une variante, ou conserve une forme). */
  setManual(w: number, text: string, kind: ManualEntry['kind'] = 'manual'): Op {
    const prevManual = this.manualMap.get(w);
    const manual: ManualEntry = { text, kind };
    this.setManualEntry(w, manual);
    return this.record({ type: 'manual', label: 'Correction manuelle', entries: [{ w, prevManual, manual }] });
  }

  /** Même correction sur plusieurs mots (ou une forme par mot), en une seule opération du journal. */
  setManualMany(words: readonly number[], textOf: string | ((w: number) => string), kind: ManualEntry['kind'] = 'manual', label = 'Correction manuelle'): Op {
    const entries: OpEntry[] = [];
    for (const w of words) {
      const text = typeof textOf === 'string' ? textOf : textOf(w);
      const prevManual = this.manualMap.get(w);
      if (prevManual && prevManual.text === text && prevManual.kind === kind) continue;
      const manual: ManualEntry = { text, kind };
      this.setManualEntry(w, manual);
      entries.push({ w, prevManual, manual });
    }
    return this.record({ type: 'manual', label, entries });
  }

  /** Mots sur lesquels une règle a été appliquée. */
  wordsWithDecision(ruleId: string): number[] {
    const out: number[] = [];
    for (let w = 0; w < this.dec.length; w++) if (this.dec[w]?.has(ruleId)) out.push(w);
    return out;
  }

  /**
   * Forme d'un mot au bout des règles, si toutes s'appliquaient (première variante) : celles placées
   * avant `ruleId` et pas encore appliquées à ce mot (`pending`), puis celles placées après.
   * Pour savoir si un changement mène à un mot connu. `before` : le mot avant ce changement ; une règle du
   * dessus qui le laisse tel quel (exception) ne touche pas non plus à la forme changée.
   */
  tailForm(ruleId: string, s: string, orig: string, pending: readonly string[] = [], before = s): string {
    const i = this.rules.findIndex((r) => r.id === ruleId);
    for (let j = 0; j < i; j++) {
      const c = this.rules[j];
      if (c.off || !pending.includes(c.id)) continue;
      const b = c.fn(before, orig, 0);
      if (b !== before) s = c.fn(s, orig, 0);
      before = b;
    }
    for (let j = i + 1; j < this.rules.length; j++) {
      const c = this.rules[j];
      if (c.off) continue;
      const fixed = c.final && c.matches?.(s, orig);
      s = c.fn(s, orig, 0);
      if (fixed) break;
    }
    return s;
  }

  /** Mots corrigés à la main (y compris variante retenue ou forme conservée). */
  manualWords(): number[] {
    return [...this.manualMap.keys()];
  }

  /**
   * Formes tranchées par l'expert : mots corrigés à la main, et mots passés par les règles dont aucune ne
   * propose plus de changement (`ignore` : règle dont on ne tient pas compte). Un mot laissé tel quel ne
   * compte que si c'est un choix (correction à la main, variante). Les mots joints sont laissés de côté.
   */
  treatedForms(ignore?: string): Array<{ orig: string; form: string; words: number[]; manual: boolean }> {
    const J = this.junctions();
    const joined = (w: number) => J.left.has(w) || J.right.has(w);
    const out: Array<{ orig: string; form: string; words: number[]; manual: boolean }> = [];
    for (const words of this.groups().values()) {
      const w0 = words[0];
      const dec = this.dec[w0];
      if (!dec?.size) continue;
      const formId = this.doc.wordForm[w0];
      const orig = this.doc.forms[formId];
      const form = this.compute(formId, dec, this.sig[w0]).w;
      if (form === orig && ![...dec.keys()].some((id) => (this.rule(id)?.maxVars ?? 1) > 1 && !this.rule(id)?.join)) continue;
      if (this.hasProposition(formId, dec, this.sig[w0], ignore)) continue;
      const free = words.filter((w) => !this.manualMap.has(w) && !joined(w));
      if (free.length) out.push({ orig, form, words: free, manual: false });
    }
    const hand = new Map<string, { orig: string; form: string; words: number[]; manual: boolean }>();
    for (const [w, m] of this.manualMap) {
      if (joined(w)) continue;
      const k = this.doc.wordForm[w] + '#' + m.text;
      const g = hand.get(k);
      if (g) g.words.push(w);
      else hand.set(k, { orig: this.orig(w), form: m.text, words: [w], manual: true });
    }
    return [...out, ...hand.values()];
  }

  /** Formes actuelles des mots ni corrigés à la main, ni joints : une entrée par groupe de mots de même sort. */
  openForms(): Array<{ orig: string; form: string; words: number[] }> {
    const J = this.junctions();
    const out: Array<{ orig: string; form: string; words: number[] }> = [];
    for (const all of this.groups().values()) {
      const w0 = all[0];
      const formId = this.doc.wordForm[w0];
      const words = this.manualMap.size || J.left.size ? all.filter((w) => !this.manualMap.has(w) && !J.left.has(w) && !J.right.has(w)) : all;
      if (words.length) out.push({ orig: this.doc.forms[formId], form: this.compute(formId, this.dec[w0], this.sig[w0]).w, words });
    }
    return out;
  }

  /** Mots qui portent au moins une décision ou une correction (leur forme dépend des règles retenues). */
  treatedWords(): number[] {
    const out: number[] = [];
    for (let w = 0; w < this.wordCount; w++) if (this.dec[w]?.size || this.manualMap.has(w)) out.push(w);
    return out;
  }

  /** Retire la correction à la main d'un mot : il reprend la forme des règles. */
  clearManual(w: number): Op | null {
    const prevManual = this.manualMap.get(w);
    if (!prevManual) return null;
    this.setManualEntry(w, undefined);
    return this.record({ type: 'manual', label: 'Correction retirée', entries: [{ w, prevManual, manual: undefined }] });
  }

  get journal(): readonly Op[] {
    return this.ops;
  }

  /**
   * Annule une opération. Seuls les mots que l'opération a laissés dans l'état
   * où elle les a mis sont remis comme avant : une décision prise depuis sur le
   * même mot n'est pas écrasée.
   * @returns le nombre de mots remis comme avant, et ceux laissés tels quels
   */
  undo(opId: number): { restored: number; kept: number } {
    const op = this.ops.find((o) => o.id === opId);
    if (!op || op.undone) return { restored: 0, kept: 0 };
    // une opération de plusieurs règles a plusieurs entrées par mot : on compte les mots
    const restored = new Set<number>();
    const kept = new Set<number>();
    for (const e of [...op.entries].reverse()) {
      const rule = e.r ?? op.ruleId;
      if (op.type === 'rule' && rule) {
        if (this.dec[e.w]?.get(rule) === e.vi) {
          this.setDecision(e.w, rule, e.prevVi);
          restored.add(e.w);
        } else kept.add(e.w);
      } else {
        const cur = this.manualMap.get(e.w);
        const same = cur === e.manual || (cur && e.manual && cur.text === e.manual.text && cur.kind === e.manual.kind);
        if (same) {
          this.setManualEntry(e.w, e.prevManual);
          restored.add(e.w);
        } else kept.add(e.w);
      }
    }
    op.undone = true;
    for (const w of kept) restored.delete(w);
    return { restored: restored.size, kept: kept.size };
  }

  // ---------------------------------------------------------------- bilan

  /** Mots modifiés par les règles, corrigés à la main, et nombre de groupes. */
  stats(): { words: number; modified: number; manual: number; groups: number } {
    let modified = 0;
    for (const words of this.groups().values()) {
      const w0 = words[0];
      const f = this.compute(this.doc.wordForm[w0], this.dec[w0], this.sig[w0]).w;
      if (f !== this.doc.forms[this.doc.wordForm[w0]]) modified += words.filter((w) => !this.manualMap.has(w)).length;
    }
    // mots joints sans autre changement
    for (const j of this.junctions().left.values()) for (const w of [j.left, j.right]) if (!this.manualMap.has(w) && this.ruleForm(w) === this.orig(w)) modified++;
    return { words: this.wordCount, modified, manual: this.manualMap.size, groups: this.groups().size };
  }

  // ---------------------------------------------------------------- enregistrement

  exportState(fingerprint: string): EngineState {
    const decisions: Array<[number, Record<string, number>]> = [];
    this.dec.forEach((d, w) => {
      if (d && d.size) decisions.push([w, Object.fromEntries(d)]);
    });
    return {
      format: 'moderniser-etat',
      version: 1,
      fingerprint,
      decisions,
      manual: [...this.manualMap.entries()],
      journal: this.ops.map((o) => ({ ...o, entries: o.entries.map((e) => ({ ...e })) })),
      seq: this.seq,
    };
  }

  /** Reprend un état enregistré. Refuse un état fait sur un autre texte. */
  importState(state: EngineState, fingerprint: string): void {
    if (state.format !== 'moderniser-etat') throw new Error('Ce fichier n’est pas un état de modernisation.');
    if (state.fingerprint !== fingerprint) throw new Error('Cet état a été enregistré pour un autre texte.');
    const n = this.wordCount;
    this.dec = new Array(n);
    this.sig = new Array<string>(n).fill('');
    this.manualMap = new Map();
    for (const [w, d] of state.decisions) {
      if (w < 0 || w >= n) throw new Error('Numéro de mot hors du texte : ' + w);
      for (const [r, v] of Object.entries(d)) this.setDecision(w, r, v);
    }
    for (const [w, m] of state.manual) this.manualMap.set(w, m);
    this.ops = state.journal.map((o) => ({ ...o, entries: o.entries.map((e) => ({ ...e })) }));
    this.seq = state.seq;
    this.groupsCache = null;
    this.changed();
  }
}
