import type { ThemeBridge, WorkbenchReact } from '../../atlas/WorkbenchApp.ts';

// Only a deliberate press of the theme button can change DSH's own chrome.
// Do not poll MediaQueryList.matches on animation frames. An intermediate
// read during style recalculation can consume a pending change in Chromium.
export function useColorScheme(React: WorkbenchReact, theme?: ThemeBridge) {
  const hostDark = () => theme?.getTheme()?.active?.colorScheme === 'dark';
  const initial = React.useRef<{ media?: MediaQueryList; dark: boolean } | null>(null);
  if (!initial.current) {
    const media = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-color-scheme: dark)') : undefined;
    initial.current = { media, dark: media?.matches ?? hostDark() };
  }
  const [dark, setDark] = React.useState(initial.current.dark);
  React.useEffect(() => {
    const media = initial.current?.media;
    const follow = (e: MediaQueryListEvent) => setDark(e.matches);
    media?.addEventListener('change', follow);
    const off = theme?.subscribe(() => setDark(hostDark()));
    setDark(media?.matches ?? hostDark());
    return () => {
      media?.removeEventListener('change', follow);
      off?.();
    };
  }, [theme]);
  return { dark, switchTheme: () => {
    theme?.setTheme(dark ? 'light' : 'dark');
    setDark(!dark);
  } };
}
