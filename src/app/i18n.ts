import { signal } from '@angular/core';
import { HR } from './i18n-hr';

export type Lang = 'en' | 'hr';
export const LANGS: { value: Lang; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'hr', label: 'Hrvatski' },
];

const KEY = 'rm-lang';

function initial(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'en' || saved === 'hr') return saved;
  } catch {
    /* no storage: fall through to the phone's language */
  }
  return (navigator.language ?? '').toLowerCase().startsWith('hr') ? 'hr' : 'en';
}

/** The language the app is shown in. Everything on screen reads it, so switching is instant. */
export const lang = signal<Lang>(initial());
document.documentElement.lang = lang();

export function setLang(next: Lang): void {
  lang.set(next);
  document.documentElement.lang = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* not remembered, still switched */
  }
}

/**
 * Text in the current language. The English text is the key; i18n-hr.ts holds the Croatian for
 * each one. `{name}` placeholders are filled from `values`.
 */
export function t(text: string, values?: Record<string, string | number>): string {
  let out = lang() === 'hr' ? (HR[text] ?? text) : text;
  if (values) for (const [key, value] of Object.entries(values)) out = out.replaceAll(`{${key}}`, String(value));
  return out;
}

/** Words that are counted, as [one, many] in English and [1, 2-4, 5+] in Croatian. */
const NOUNS = {
  thing: { en: ['thing', 'things'], hr: ['stvar', 'stvari', 'stvari'] },
  'ticked item': { en: ['ticked item', 'ticked items'], hr: ['označenu stavku', 'označene stavke', 'označenih stavki'] },
  person: { en: ['person', 'people'], hr: ['osoba', 'osobe', 'osoba'] },
} as const;

/** 1 → "1 thing", 3 → "3 things" (Croatian: 1 stvar, 3 stvari, 5 stvari). */
export function count(n: number, noun: keyof typeof NOUNS): string {
  if (lang() === 'hr') {
    const forms = NOUNS[noun].hr;
    const last = n % 10;
    const teens = n % 100 >= 11 && n % 100 <= 14;
    return `${n} ${last === 1 && !teens ? forms[0] : last >= 2 && last <= 4 && !teens ? forms[1] : forms[2]}`;
  }
  return `${n} ${NOUNS[noun].en[n === 1 ? 0 : 1]}`;
}

/**
 * "Ana added Milk", "You bought Milk". Croatian needs a helper verb that differs for "you", and
 * the app does not know anyone's gender, so both endings are shown: "Ana je kupio/la Mlijeko".
 */
export function did(kind: 'added' | 'bought' | 'finished' | 'nudged', me: boolean): string {
  if (lang() !== 'hr') return kind === 'nudged' ? 'notified everybody to check the list' : kind;
  if (kind === 'nudged') return me ? 'javljaš svima da pogledaju popis' : 'javlja svima da pogledaju popis';
  const verb = kind === 'added' ? 'dodao/la' : kind === 'bought' ? 'kupio/la' : 'riješio/la';
  return `${me ? 'si' : 'je'} ${verb}`;
}
