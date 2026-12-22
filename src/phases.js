// Aika — fasi dei progetti: in quale fase cade una entry.
// Una fase vale dal giorno `from` al giorno `to` (inclusi; vuoti = senza limite). Se più fasi coprono il giorno
// vince quella iniziata più di recente; una fase scelta a mano nella entry (`fase:`) vince sempre.
const low = s => String(s ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
export function phaseFor(phases, day, explicit) {
  if (!phases || !phases.length) return null;
  if (explicit != null && String(explicit).trim()) { const f = phases.find(p => low(p.name) === low(explicit)); if (f) return f; }
  let best = null;
  for (const p of phases) if ((!p.from || p.from <= day) && (!p.to || day <= p.to) && (!best || (p.from || '') > (best.from || ''))) best = p;
  return best;
}
// fasi in ordine di inizio (quelle senza data di inizio per prime)
export const sortPhases = ps => [...(ps || [])].sort((a, b) => (a.from || '').localeCompare(b.from || '') || (a.to || '\uffff').localeCompare(b.to || '\uffff'));
