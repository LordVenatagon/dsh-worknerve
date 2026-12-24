// Atlas entry point for the shared WorkNerve icon library (24x24 grid, 1.75 stroke).
// The glyph registry lives in workspace/icons so Atlas and the workbench never drift apart.
import { renderIcon } from '../workspace/icons/index.ts';

export type AtlasH = (type: any, props: any, ...children: any[]) => any;

export function atlasIcon(h: AtlasH, name: string, size = 16, extra: Record<string, any> = {}) {
  return renderIcon(h, name, size, extra);
}
