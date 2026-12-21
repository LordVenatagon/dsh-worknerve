import type { WorkbenchReact } from '../atlas/WorkbenchApp.ts';
import { english } from './messages.en.ts';

export type Language = 'zh-CN' | 'en';
export type LanguageChoice = Language | 'auto';
type Message = keyof typeof english;

// Language belongs to the workbench in this tab. Never change the host's
// document language or persist business data with display preferences.
const storageKey = 'worknerve.ui.language';
const listeners = new Set<() => void>();
function initialChoice(): LanguageChoice {
  try {
    const value = window.sessionStorage.getItem(storageKey);
    if (value === 'zh-CN' || value === 'en') return value;
  } catch { /* Storage may be unavailable in embedded or private contexts. */ }
  return 'auto';
}
export function deviceLanguage(tag: string): Language {
  return /^zh(?:-|$)/i.test(tag) ? 'zh-CN' : 'en';
}
function resolve(choice: LanguageChoice) {
  const device = typeof window === 'undefined' ? 'zh-CN' : window.navigator.language;
  return { choice, language: choice === 'auto' ? deviceLanguage(device) : choice };
}
let current = resolve(initialChoice());
export const language = () => current.language;
function update(choice: LanguageChoice) {
  const next = resolve(choice);
  if (next.language === current.language && next.choice === current.choice) return;
  current = next;
  for (const listener of [...listeners]) listener();
}
export function chooseLanguage(choice: LanguageChoice) {
  try {
    if (choice === 'auto') window.sessionStorage.removeItem(storageKey);
    else window.sessionStorage.setItem(storageKey, choice);
  } catch { /* In-memory selection still works. */ }
  update(choice);
}
const onLanguage = () => update(current.choice);
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    window.addEventListener('languagechange', onLanguage);
    onLanguage();
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener('languagechange', onLanguage);
  };
}
export function useLanguage(React: WorkbenchReact) {
  return React.useSyncExternalStore(subscribe, () => current);
}

// Only call this at authored UI strings. Never translate the rendered DOM,
// source titles, evidence, names or arbitrary fallback strings.
export function msg(key: Message): string {
  return current.language === 'en' ? english[key] : key;
}

// Enum captions are workbench-owned, even when several keys share a label.
export function term(key: string): string {
  return Object.hasOwn(english, key) ? msg(key as Message) : key;
}
export function dayCount(n: number) {
  return language() === 'en' && n === 1 ? '1 day' : n + msg(' 天');
}
export function runCount(n: number) {
  return language() === 'en' ? n + (n === 1 ? ' run' : ' runs') : n + ' 轮';
}
export function weekday(index: number, short = false) {
  return language() === 'en' ? ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][index]
    : (short ? '' : '周') + '日一二三四五六'[index];
}
export function calendarMonth(iso: string, year = false) {
  const month = +iso.slice(5, 7);
  if (language() === 'zh-CN') return (year ? iso.slice(0, 4) + ' 年 ' : '') + month + ' 月';
  const name = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][month - 1];
  return name + (year ? ' ' + iso.slice(0, 4) : '');
}
export function languagePicker(h: WorkbenchReact['createElement'], choice: LanguageChoice) {
  const label = language() === 'en' ? 'Language' : '界面语言';
  return h('label', { className: 'wn-language', title: label },
    h('span', { 'aria-hidden': true }, '文/A'),
    h('select', { 'aria-label': label, value: choice, 'data-language': '',
      onChange: (event: Event) => chooseLanguage((event.target as HTMLSelectElement).value as LanguageChoice) },
      h('option', { value: 'auto' }, language() === 'en' ? 'System' : '跟随系统'),
      h('option', { value: 'zh-CN', lang: 'zh-CN' }, '中文'),
      h('option', { value: 'en', lang: 'en' }, 'English')));
}
