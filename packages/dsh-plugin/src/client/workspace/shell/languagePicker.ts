import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
import { chooseLanguage, deviceLanguage, msg, type LanguageChoice } from '../i18n/locale.ts';

export function createLanguagePicker(React: WorkbenchReact) {
  const h = React.createElement;
  const layout = React.useLayoutEffect ?? React.useEffect;
  const glyph = h('svg', { width: 19, height: 19, viewBox: '0 0 24 24', fill: 'none',
    stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
    h('path', { d: 'M2 5h13M8.5 2v3M12 5C11 11 7.5 15 2 17M5 8c1 3 3 5 6 7M12 21l5-13 5 13M14 17h6' }));
  const tick = () => h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true },
    h('path', { d: 'M3 8l3 3 7-7', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }));

  return function LanguagePicker({ choice, inline = false }: { choice: LanguageChoice; inline?: boolean }) {
    const [expanded, setExpanded] = React.useState(false);
    const wrap = React.useRef<HTMLElement | null>(null);
    const trigger = React.useRef<HTMLButtonElement | null>(null);
    const label = msg('界面语言');
    const device = typeof window === 'undefined' ? 'zh-CN' : deviceLanguage(window.navigator.language);
    const choices: [LanguageChoice, string][] = [['auto', msg('跟随系统')], ['zh-CN', '简体中文'], ['en', 'English']];
    const close = (restore = false) => {
      setExpanded(false);
      if (restore) trigger.current?.focus({ preventScroll: true });
    };
    layout(() => {
      if (!expanded) return;
      wrap.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
      const away = (event: Event) => {
        if (!wrap.current?.contains(event.target as Node)) close();
      };
      document.addEventListener('pointerdown', away, true);
      document.addEventListener('focusin', away, true);
      return () => {
        document.removeEventListener('pointerdown', away, true);
        document.removeEventListener('focusin', away, true);
      };
    }, [expanded]);
    const keys = (event: KeyboardEvent) => {
      const key = event.key;
      if (key === 'Escape' && expanded) close(true);
      else if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End') {
        if (!expanded) setExpanded(true);
        else {
          const items = [...wrap.current!.querySelectorAll<HTMLElement>('[data-language-option]')];
          const i = items.indexOf(document.activeElement as HTMLElement);
          const next = key === 'Home' ? 0 : key === 'End' ? items.length - 1 :
            (i + (key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
          items[next].focus();
        }
      } else return;
      event.stopPropagation();
      event.preventDefault();
    };
    const options = choices.map(([id, name]) => h('button', {
      key: id, type: 'button', lang: id === 'auto' ? undefined : id, 'data-language-option': id,
      ...(inline ? { 'aria-pressed': choice === id } : { role: 'menuitemradio', 'aria-checked': choice === id, tabIndex: -1 }),
      onClick: () => { if (!inline) close(true); chooseLanguage(id); }
    }, name, !inline && id === 'auto' && h('small', { lang: device }, device === 'en' ? 'English' : '中文'),
    !inline && choice === id && tick()));
    if (inline) return h('div', { className: 'wn-language-row', role: 'group', 'aria-label': label },
      h('span', null, glyph, label), h('div', null, options));
    return h('div', { ref: wrap, className: 'wn-language', onKeyDown: keys },
      h('button', { type: 'button', ref: trigger, 'data-language': choice, className: 'wn-ctl', 'aria-label': label,
        'data-tip': label, 'aria-haspopup': 'menu', 'aria-expanded': expanded, onClick: () => setExpanded(!expanded) }, glyph),
      expanded && h('div', { className: 'wn-language-options', role: 'menu', 'aria-label': label },
        h('strong', null, label), options));
  };
}
