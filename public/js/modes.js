// Standard mode and Nepali mode: which categories belong to which, and word counts.
import { CATEGORIES, CUSTOM_ID } from './words.js';
import { cleanPairs } from './core.js';

export const LANG_KEY = 'impostor-lang';
/** 'ne' is what older versions saved. Anything else means standard mode. */
export const loadLang = (raw) => (raw === 'nepali' || raw === 'ne' ? 'nepali' : 'standard');
export const inLang = (category, lang) => (lang === 'nepali') === !!category.nepali;
export const idsFor = (lang) => CATEGORIES.filter((c) => inLang(c, lang)).map((c) => c.id);

/**
 * The picked categories, limited to the ones in this mode. If none of this mode's categories are left
 * (and no own words are picked), the whole mode is picked, so the game can always start.
 */
export function catsFor(cats, lang) {
  const here = idsFor(lang);
  const keep = [...cats].filter((id) => here.includes(id));
  const custom = cats.has(CUSTOM_ID);
  return new Set(keep.length || custom ? [...keep, ...(custom ? [CUSTOM_ID] : [])] : here);
}

/** What to remember: the new picks, plus the earlier picks of a mode that was not played this time. */
export function mergeCats(saved, cats) {
  const unplayed = ['standard', 'nepali'].map(idsFor).filter((ids) => !ids.some((id) => cats.has(id)));
  return [...cats, ...saved.filter((id) => unplayed.some((ids) => ids.includes(id)))];
}

/** How many words the picked categories (and the host's own words) hold. */
export function wordCount(cats, custom = []) {
  let n = cats.has(CUSTOM_ID) ? custom.length : 0;
  for (const c of CATEGORIES) if (cats.has(c.id)) n += c.pairs.length;
  return n;
}
export const modeWords = (lang) => wordCount(new Set(idsFor(lang)));
export const nf = (n) => n.toLocaleString('en');

export const SETUP_KEY = 'impostor-setup';
/** The saved game options and own words, cleaned. null if nothing usable was saved. */
export function parseSetup(raw) {
  try {
    const x = JSON.parse(raw);
    if (!x || typeof x !== 'object') return null;
    const custom = cleanPairs(x.custom);
    const useCustom = custom.length > 0 && x.useCustom === true;
    return { noWord: x.noWord === true, hideCategory: x.hideCategory === true, custom, useCustom, onlyCustom: useCustom && x.onlyCustom === true };
  } catch {
    return null;
  }
}
