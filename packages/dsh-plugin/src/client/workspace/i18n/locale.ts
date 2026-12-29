import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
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

// Neutral Chinese copy overrides so existing keys across the workspace surface
// zero-jargon "业务平台 / 数据源 / 接入数据源" copy without breaking callers.
const zhCopyOverrides: Partial<Record<Message, string>> = {
  '接入你的企业研发空间': '接入你的业务空间',
  '首次使用只需启用本机工作区，随后即可通过对话探索并接入你的企业研发空间。': '首次使用只需启用本机工作区，随后即可通过对话探索并接入你的业务平台。',
  '开始连接你的企业研发空间': '开始接入你的业务平台',
  '未在本机检测到已登录的研发 CLI 凭据或可达本地服务，可直接输入公司平台地址或试用基础模板。': '未在本机检测到已登录的本机工具凭据或可达服务，可直接输入业务平台地址或试用基础模板。',
  '本机已检测到的研发平台': '本机已检测到的业务平台',
  '打开 Adapter 工作坊工作区': '接入数据源',
  '前往 Adapter 工作坊': '接入数据源',
  'WorkNerve Adapter 工作坊': '接入数据源',
  '打开工作坊工作区': '接入数据源',
  'Adapter 初始化引导': '数据源接入引导',
  '编排 Adapter 配置': '配置数据源映射',
  '工作台用于日常跟踪需求与风险；进入专属「Adapter 工作坊」工作区后，直接用自然语言接入或改造平台即可。': '工作台用于日常跟踪需求与风险；进入「接入数据源」专属工作区后，直接用自然语言接入或调整业务平台即可。',
  '工作台用于日常跟踪需求、风险与上下文；首次接入或改造平台请在独立的「Adapter 工作坊」完成。': '工作台用于日常跟踪需求、风险与上下文；首次接入或调整数据源请在「接入数据源」工作区完成。',
  '尚未配置企业平台连接，请在专属「Adapter 工作坊」工作区中直接用自然语言探索、构建并启用。': '尚未配置业务平台连接，点击「接入数据源」即可通过对话探索、配置并启用。',
  '尚未配置企业平台连接，请在独立的「Adapter 工作坊」中探索、构建并启用。': '尚未配置业务平台连接，点击「接入数据源」即可探索、配置并启用。'
};

// Only call this at authored UI strings. Never translate the rendered DOM,
// source titles, evidence, names or arbitrary fallback strings.
export function msg(key: Message): string {
  if (current.language === 'en') return english[key];
  return zhCopyOverrides[key] ?? key;
}

// Enum captions are workbench-owned, even when several keys share a label.
export function term(key: string): string {
  return Object.hasOwn(english, key) ? msg(key as Message) : key;
}
// Inline bilingual authored string, for text that has no catalog key.
export const tr = (zh: string, en: string) => (language() === 'en' ? en : zh);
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
