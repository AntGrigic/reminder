import { lang, t } from './i18n';
import type { Repeat } from './models';

const MONTHS = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  // Croatian dates use the "of" form of the month: 7. prosinca.
  hr: ['siječnja', 'veljače', 'ožujka', 'travnja', 'svibnja', 'lipnja', 'srpnja', 'kolovoza', 'rujna', 'listopada', 'studenoga', 'prosinca'],
};
const MONTH_NAMES_HR = ['Siječanj', 'Veljača', 'Ožujak', 'Travanj', 'Svibanj', 'Lipanj', 'Srpanj', 'Kolovoz', 'Rujan', 'Listopad', 'Studeni', 'Prosinac'];
const MONTHS_SHORT_HR = ['sij', 'velj', 'ožu', 'tra', 'svi', 'lip', 'srp', 'kol', 'ruj', 'lis', 'stu', 'pro'];
const DAYS = {
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  hr: ['Nedjelja', 'Ponedjeljak', 'Utorak', 'Srijeda', 'Četvrtak', 'Petak', 'Subota'],
};
const DAYS_SHORT_HR = ['ned', 'pon', 'uto', 'sri', 'čet', 'pet', 'sub'];

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function dateStr(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayStr(): string {
  return dateStr(new Date());
}

/** "2026-12-07" → that day at 00:00, local time. */
export function parseDate(date: string): Date {
  return new Date(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10));
}

export function addDays(date: string, days: number): string {
  const d = parseDate(date);
  d.setDate(d.getDate() + days);
  return dateStr(d);
}

/** The coming Saturday (today, when today is Saturday). */
export function weekend(today: string): string {
  const day = parseDate(today).getDay();
  return addDays(today, (6 - day + 7) % 7);
}

/** Monday 00:00 of the week `today` is in, in milliseconds. */
export function weekStart(today: string): number {
  const d = parseDate(today);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

/** When the current day / week / month began: a repeating item ticked before that is open again. */
export function periodStart(repeat: Repeat, today: string): number {
  if (repeat === 'weekly') return weekStart(today);
  if (repeat === 'monthly') return parseDate(`${today.slice(0, 7)}-01`).getTime();
  return parseDate(today).getTime();
}

/** Milliseconds → "2026-12", the month a tick is counted in. */
export function monthKey(ms: number): string {
  return dateStr(new Date(ms)).slice(0, 7);
}

/** "2026-12" moved by a number of months ("2026-12", -1 → "2026-11"). */
export function addMonths(month: string, months: number): string {
  const d = new Date(+month.slice(0, 4), +month.slice(5, 7) - 1 + months, 1);
  return dateStr(d).slice(0, 7);
}

/** "2026-12" → "December 2026" / "Prosinac 2026." */
export function monthLabel(month: string): string {
  const index = +month.slice(5, 7) - 1;
  const year = month.slice(0, 4);
  return lang() === 'hr' ? `${MONTH_NAMES_HR[index]} ${year}.` : `${MONTHS.en[index]} ${year}`;
}

/** "2026-12-07" → "Monday, 7 December" / "Ponedjeljak, 7. prosinca" */
export function headerDate(date: string): string {
  const d = parseDate(date);
  const l = lang();
  return l === 'hr'
    ? `${DAYS.hr[d.getDay()]}, ${d.getDate()}. ${MONTHS.hr[d.getMonth()]}`
    : `${DAYS.en[d.getDay()]}, ${d.getDate()} ${MONTHS.en[d.getMonth()]}`;
}

/** "Today" / "Tomorrow" / "Yesterday" / "Sat 12 Dec" (with the year when it differs). */
export function dayLabel(date: string, today: string): string {
  if (date === today) return t('Today');
  if (date === addDays(today, 1)) return t('Tomorrow');
  if (date === addDays(today, -1)) return t('Yesterday');
  const d = parseDate(date);
  const sameYear = date.slice(0, 4) === today.slice(0, 4);
  if (lang() === 'hr') {
    const label = `${DAYS_SHORT_HR[d.getDay()]} ${d.getDate()}. ${MONTHS_SHORT_HR[d.getMonth()]}`;
    return sameYear ? label : `${label} ${date.slice(0, 4)}.`;
  }
  const label = `${DAYS.en[d.getDay()].slice(0, 3)} ${d.getDate()} ${MONTHS.en[d.getMonth()].slice(0, 3)}`;
  return sameYear ? label : `${label} ${date.slice(0, 4)}`;
}

/** Milliseconds → "14:02" */
export function timeLabel(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Milliseconds → "14:02" when it was today, otherwise "Yesterday" / "Sat 12 Dec". */
export function whenLabel(ms: number, today: string): string {
  const date = dateStr(new Date(ms));
  return date === today ? timeLabel(ms) : dayLabel(date, today);
}

/** When a reminder rings: "14:35" today, otherwise "Tomorrow 09:00" / "Sat 12 Dec 09:00". */
export function remindLabel(ms: number, today: string): string {
  const date = dateStr(new Date(ms));
  return date === today ? timeLabel(ms) : `${dayLabel(date, today)} ${timeLabel(ms)}`;
}

/** Milliseconds → "2026-12-07T14:35", the value a date-and-time field works with (local time). */
export function localDateTime(ms: number): string {
  return `${dateStr(new Date(ms))}T${timeLabel(ms)}`;
}

/** 90 → "1 h 30 min" */
export function minutesLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
}

export function repeatLabel(repeat: Repeat): string {
  if (repeat === 'daily') return t('Every day');
  if (repeat === 'weekly') return t('Every week');
  if (repeat === 'monthly') return t('Every month');
  return '';
}

/** 3.5 → "€3.50" / "3,50 €" */
export function money(amount: number): string {
  const text = amount.toFixed(2);
  return lang() === 'hr' ? `${text.replace('.', ',')} €` : `€${text}`;
}

/** What was typed in a price field → a number of euros (0 when it is not a price). Accepts "3,5" and "3.5". */
export function parsePrice(text: string): number {
  const value = Number(text.trim().replace(',', '.'));
  return Number.isFinite(value) && value > 0 ? Math.min(Math.round(value * 100) / 100, 99999) : 0;
}

export function initial(name: string): string {
  return (name.trim().charAt(0) || '?').toUpperCase();
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || t('Someone');
}

export function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/** Letters and digits that are hard to mix up when read aloud or typed (no 0/O, 1/I). */
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 8;

export function newCode(): string {
  const bytes = new Uint8Array(CODE_LENGTH);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
}

/** Whatever was typed or pasted → the bare code ("4k2p-hr7q " → "4K2PHR7Q"). */
export function cleanCode(text: string): string {
  return text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
}

/** "4K2PHR7Q" → "4K2P-HR7Q" */
export function showCode(code: string): string {
  return code.length > 4 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}
