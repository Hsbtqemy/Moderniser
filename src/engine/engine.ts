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
import { compileRule, formsOf, type CompiledRule, type RuleDef } from './rules';
import { EMPTY_LEXICON, type Lexicon } from './lexicon';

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
}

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
      if (doc.tokWord[i]) out += this.form(w++);
      else out += text.slice(doc.tokStart[i], i + 1 < t1 ? doc.tokStart[i + 1] : text.length);
    }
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
        if (r.off || dec?.has(r.id)) continue;
        if (this.plus(formId, dec, sig, i) !== base) totals[i] += free;
      }
    }
    this.compiled.forEach((r, i) => out.set(r.id, totals[i]));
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
    this.compiled.forEach((r, idx) => {
      if (r.off || dec?.has(r.id)) return;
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

  /** Mots qui ont au moins une proposition (dans l'ordre du texte). */
  wordsWithPropositions(scope: Scope = 'all'): number[] {
    const out: number[] = [];
    for (const words of this.groups().values()) {
      const w0 = words[0];
      const formId = this.doc.wordForm[w0];
      const dec = this.dec[w0];
      const sig = this.sig[w0];
      const before = this.compute(formId, dec, sig).w;
      let has = false;
      for (const r of this.compiled) {
        if (r.off || dec?.has(r.id)) continue;
        if (this.compute(formId, dec, sig, new Map([[r.id, 0]])).w !== before) {
          has = true;
          break;
        }
      }
      if (!has) continue;
      for (const w of words) if (!this.manualMap.has(w) && this.inScope(scope, w)) out.push(w);
    }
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
  }

  private setManualEntry(w: number, m: ManualEntry | undefined): void {
    if (m) this.manualMap.set(w, m);
    else this.manualMap.delete(w);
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
    const list: Array<{ w: number; vi: number }> = [];
    for (const it of result.items) {
      if (opts.excluded?.has(it.w)) continue;
      const chosen = opts.choices?.get(it.w);
      if (it.each && chosen === undefined) continue;
      list.push({ w: it.w, vi: chosen ?? 0 });
    }
    return this.apply(result.ruleId, list, { scopeLabel: opts.scopeLabel });
  }

  /** Corrige un mot à la main (ou retient une variante, ou conserve une forme). */
  setManual(w: number, text: string, kind: ManualEntry['kind'] = 'manual'): Op {
    const prevManual = this.manualMap.get(w);
    const manual: ManualEntry = { text, kind };
    this.setManualEntry(w, manual);
    return this.record({ type: 'manual', label: 'Correction manuelle', entries: [{ w, prevManual, manual }] });
  }

  /** Même correction sur plusieurs mots, en une seule opération du journal. */
  setManualMany(words: readonly number[], text: string, kind: ManualEntry['kind'] = 'manual', label = 'Correction manuelle'): Op {
    const entries: OpEntry[] = [];
    for (const w of words) {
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
   * Pour savoir si un changement mène à un mot connu.
   */
  tailForm(ruleId: string, s: string, orig: string, pending: readonly string[] = []): string {
    const i = this.rules.findIndex((r) => r.id === ruleId);
    for (let j = 0; j < i; j++) {
      const c = this.rules[j];
      if (!c.off && pending.includes(c.id)) s = c.fn(s, orig, 0);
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
    let restored = 0;
    let kept = 0;
    for (const e of [...op.entries].reverse()) {
      if (op.type === 'rule' && op.ruleId) {
        if (this.dec[e.w]?.get(op.ruleId) === e.vi) {
          this.setDecision(e.w, op.ruleId, e.prevVi);
          restored++;
        } else kept++;
      } else {
        const cur = this.manualMap.get(e.w);
        const same = cur === e.manual || (cur && e.manual && cur.text === e.manual.text && cur.kind === e.manual.kind);
        if (same) {
          this.setManualEntry(e.w, e.prevManual);
          restored++;
        } else kept++;
      }
    }
    op.undone = true;
    return { restored, kept };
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
  }
}
