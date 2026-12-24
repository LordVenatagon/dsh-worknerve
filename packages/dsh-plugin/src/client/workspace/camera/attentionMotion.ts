// Eligibility is assigned to concrete statements by the view. Intersection
// only controls their paint cost. In particular an offscreen reminder is
// still unread, and a visible reminder is not a read receipt.
// Cap concurrent perpetual pulses per viewport to at most 2 highest-priority
// reminders (complete > overdue > due soon) to prevent alert fatigue.
const MAX_CONCURRENT_PULSES = 2;

function priorityOf(el: Element) {
  const kind = el.getAttribute('data-attention');
  if (kind === 'complete') return 3;
  if (kind === 'overdue') return 2;
  return 1;
}

export function trackAttention(root: HTMLElement) {
  const selector = '[data-attention]';
  const enabled = 'data-attention-visible';
  const intersecting = new Set<Element>();
  const sync = () => {
    for (const el of [...intersecting]) {
      if (!el.isConnected || !el.matches(selector)) {
        intersecting.delete(el);
        el.removeAttribute(enabled);
      }
    }
    const ranked = [...intersecting].sort((a, b) => {
      const diff = priorityOf(b) - priorityOf(a);
      if (diff !== 0) return diff;
      const pos = a.compareDocumentPosition(b);
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
      if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
      return 0;
    });
    const winners = new Set(ranked.slice(0, MAX_CONCURRENT_PULSES));
    for (const el of ranked) el.toggleAttribute(enabled, winners.has(el));
  };
  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting, intersectionRatio } of entries) {
      if (target.isConnected && target.matches(selector) && isIntersecting && intersectionRatio >= .25) {
        intersecting.add(target);
      } else {
        intersecting.delete(target);
        target.removeAttribute(enabled);
      }
    }
    sync();
  }, { threshold: .25 });
  const register = (el: Element) => observer.observe(el);
  const forget = (el: Element) => {
    observer.unobserve(el);
    intersecting.delete(el);
    el.removeAttribute(enabled);
  };
  function walk(node: Node, callback: (el: Element) => void) {
    if (!(node instanceof Element)) return;
    if (node.matches(selector)) callback(node);
    node.querySelectorAll(selector).forEach(callback);
  }
  walk(root, register);
  const mount = new MutationObserver(records => {
    let changed = false;
    for (const r of records) {
      if (r.type === 'attributes') {
        const el = r.target as Element;
        if (el.matches(selector)) register(el);
        else forget(el);
        changed = true;
      } else {
        r.removedNodes.forEach(node => { walk(node, forget); changed = true; });
        r.addedNodes.forEach(node => { walk(node, register); changed = true; });
      }
    }
    if (changed) sync();
  });
  mount.observe(root, { childList: true, subtree: true, attributeFilter: ['data-attention'] });
  return () => { mount.disconnect(); observer.disconnect(); intersecting.clear(); };
}
