// Aika — unione di due versioni dello stesso file .md cambiate su due dispositivi.
//
// Si confrontano le due versioni con l'ultima sincronizzata (base), proprietà per proprietà:
// - una proprietà cambiata da una parte sola prende la modifica;
// - le sessioni di tempo si confrontano una per una (per orario di inizio): una sessione chiusa
//   vale più della stessa sessione ancora aperta, così uno stop non si perde mai;
// - i tag aggiunti o tolti da una parte si applicano;
// - il testo vale come una proprietà: se cambia da tutte e due le parti in modo diverso è un conflitto.
// Se resta anche un solo conflitto vero la funzione restituisce null e si torna alla copia in conflitto.
// Senza base (non più disponibile su Dropbox) si uniscono solo le sessioni e i tag; il resto deve coincidere.
import { parseMd, writeMd, parseTime, fdur } from './format.js';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const has = (o, k) => o && Object.prototype.hasOwnProperty.call(o, k);

// sessioni come mappa: inizio (ms) -> { a: testo inizio, b: testo fine | null, end: ms | null }
function sessMap(v) {
  const m = new Map();
  for (const s of Array.isArray(v) ? v : []) {
    let a, b;
    if (Array.isArray(s)) [a, b] = s;
    else if (s && typeof s === 'object') { a = s.inizio; b = s.fine; }
    else [a, b] = String(s ?? '').split(/\s*(?:\/|→|–)\s*/);
    const x = parseTime(a); if (x == null) continue;
    const y = b == null || b === '' ? null : parseTime(b);
    m.set(x, { a, b: y == null ? null : b, end: y });
  }
  return m;
}
function mergeSessions(B, L, R) {
  const b = B ? sessMap(B) : null, l = sessMap(L), r = sessMap(R), out = [];
  for (const k of new Set([...l.keys(), ...r.keys()])) {
    const x = l.get(k), y = r.get(k), z = b && b.get(k);
    if (x && y) {
      if (x.end === y.end) out.push([k, x]);
      else if (x.end == null) out.push([k, y]);           // fermata altrove
      else if (y.end == null) out.push([k, x]);           // fermata qui
      else if (z && z.end === x.end) out.push([k, y]);    // fine spostata altrove
      else if (z && z.end === y.end) out.push([k, x]);    // fine spostata qui
      else return null;                                   // fine cambiata in modo diverso da tutte e due
    } else {
      const s = x || y;
      if (!z) { out.push([k, s]); continue; }             // sessione nuova da una parte
      if (z.end === s.end) continue;                      // tolta dall'altra parte e qui invariata
      return null;                                        // tolta da una parte, cambiata dall'altra
    }
  }
  out.sort((p, q) => p[0] - q[0]);
  return out.map(([, s]) => (s.b == null ? [s.a] : [s.a, s.b]));
}
function mergeList(B, L, R) {
  const arr = v => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]).map(String);
  const l = arr(L), r = arr(R);
  if (B === undefined) return [...new Set([...l, ...r])];
  const b = new Set(arr(B)), drop = new Set([...b].filter(t => !l.includes(t) || !r.includes(t)));
  return [...new Set([...l, ...r])].filter(t => !drop.has(t));
}

export function mergeMd(baseText, mineText, theirsText) {
  const FM = /^﻿?---\r?\n/;
  if (!FM.test(mineText) || !FM.test(theirsText)) return null;
  const B = baseText != null && FM.test(baseText) ? parseMd(baseText) : null;
  const L = parseMd(mineText), R = parseMd(theirsText);
  const fm = {};
  // ordine delle proprietà: quello della versione di Dropbox, poi quelle nuove di questo dispositivo
  const keys = [...new Set([...Object.keys(R.fm), ...Object.keys(L.fm), ...(B ? Object.keys(B.fm) : [])])];
  for (const k of keys) {
    if (k === 'durata') continue; // ricavata dalle sessioni, si ricalcola
    const l = L.fm[k], r = R.fm[k], b = B ? B.fm[k] : undefined, inL = has(L.fm, k), inR = has(R.fm, k), inB = B && has(B.fm, k);
    let v;
    if (k === 'sessioni') { v = mergeSessions(B ? b : null, l, r); if (v === null) return null; }
    else if (k === 'tag' || k === 'tags') v = mergeList(B ? b : undefined, l, r);
    else if (inL === inR && same(l, r)) v = r;
    else if (B && inL === inB && same(l, b)) v = r;         // cambiata solo su Dropbox
    else if (B && inR === inB && same(r, b)) v = l;         // cambiata solo qui
    else return null;
    if (v !== undefined) fm[k] = v;
  }
  // durata: si scrive solo se tutte le sessioni sono chiuse
  if (Array.isArray(fm.sessioni) && fm.sessioni.length && fm.sessioni.every(s => s.length === 2)) {
    const tot = fm.sessioni.reduce((t, [a, b]) => t + Math.max(0, parseTime(b) - parseTime(a)), 0);
    const pos = Object.keys(fm).indexOf('sessioni') + 1, ent = Object.entries(fm);
    ent.splice(pos, 0, ['durata', fdur(tot)]);
    Object.keys(fm).forEach(k => delete fm[k]); ent.forEach(([k, v]) => { fm[k] = v; });
  }
  const t = s => String(s || '').trim();
  let body;
  if (t(L.body) === t(R.body)) body = R.body;
  else if (B && t(L.body) === t(B.body)) body = R.body;
  else if (B && t(R.body) === t(B.body)) body = L.body;
  else return null;
  return writeMd(fm, body);
}
