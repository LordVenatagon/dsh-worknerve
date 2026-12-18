// Eligibility is assigned to concrete statements by the view. Intersection
// only controls their paint cost. In particular an offscreen reminder is
// still unread, and a visible reminder is not a read receipt.
export function trackAttention(root: HTMLElement) {
  const selector = '[data-attention]';
  const enabled = 'data-attention-visible';
  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting, intersectionRatio } of entries) {
      if (target.isConnected && target.matches(selector))
        target.toggleAttribute(enabled, isIntersecting && intersectionRatio >= .25);
    }
  }, { threshold: .25 });
  const register = (el: Element) => observer.observe(el);
  const forget = (el: Element) => {
    observer.unobserve(el);
    el.removeAttribute(enabled);
  };
  function walk(node: Node, callback: (el: Element) => void) {
    if (!(node instanceof Element)) return;
    if (node.matches(selector)) callback(node);
    node.querySelectorAll(selector).forEach(callback);
  }
  walk(root, register);
  const mount = new MutationObserver(records => {
    for (const r of records) {
      if (r.type === 'attributes') {
        const el = r.target as Element;
        if (el.matches(selector)) register(el);
        else forget(el);
      } else {
        r.removedNodes.forEach(node => walk(node, forget));
        r.addedNodes.forEach(node => walk(node, register));
      }
    }
  });
  mount.observe(root, { childList: true, subtree: true, attributeFilter: ['data-attention'] });
  return () => { mount.disconnect(); observer.disconnect(); };
}
