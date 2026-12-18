import { clamp } from './geometry.ts';

export type Callout = { id: string; x: number; width: number; priority?: number };

/** Each marker stays at its actual date. Move only captions, in chronological
 * order. Pool adjacent collisions around their mean, then respect both edges.
 * When the row is full the remaining marks still lead to the complete list. */
export function packCaptions(items: Callout[], width: number, gap = 6, pad = 8) {
  const placed = new Map<string, number>();
  let remaining = width - pad * 2 + gap;
  const visible = [...items].filter(i => i.x >= 0 && i.x <= width && i.width > 0)
    .sort((a,b) => (b.priority ?? 0) - (a.priority ?? 0))
    .filter(i => {
      if (i.width + gap > remaining) return false;
      remaining -= i.width + gap;
      return true;
    }).sort((a,b) => a.x - b.x);
  const blocks: { start: number; count: number; mean: number }[] = [];
  let offset = pad;
  const centers = visible.map((item, index) => {
    const at = offset + item.width / 2;
    offset += item.width + gap;
    const last = { start: index, count: 1, mean: item.x - at };
    while (blocks.length && blocks.at(-1)!.mean > last.mean) {
      const prior = blocks.pop()!;
      last.start = prior.start;
      last.mean = (prior.mean * prior.count + last.mean * last.count) / (prior.count + last.count);
      last.count += prior.count;
    }
    blocks.push(last);
    return at;
  });
  for (const block of blocks) {
    const shift = clamp(block.mean, 0, remaining);
    for (let i = block.start; i < block.start + block.count; i++) placed.set(visible[i].id, centers[i] + shift);
  }
  return placed;
}

export const captionWidth = (text: string, size = 13) => Math.ceil([...text].reduce((w, c) =>
  w + (c.charCodeAt(0) > 127 ? 1.03 : /[ilI .]/.test(c) ? .34 : .64), 0) * size) + 18;
