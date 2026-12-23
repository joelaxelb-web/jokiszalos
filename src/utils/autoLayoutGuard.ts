/**
 * Automatic UI text & layout self-repair engine.
 *
 * Continuously watches rendered layouts inside <main> and automatically repairs:
 * 1. Crushed horizontal flex rows where a meaningful text block is squeezed into
 *    a narrow vertical column (including 1-character-per-line collapses caused
 *    by flex-1 + min-w-0 beside shrink-0 buttons).
 * 2. Orphaned middot separators (· / •) stranded at the start or end of a
 *    wrapped visual line.
 *
 * Hysteresis keeps resizing flicker-free: when a container widens significantly
 * beyond the width where it was stacked, normal horizontal layout is restored.
 */

const SKIP_ANCESTOR_SELECTOR = [
  'header',
  'nav',
  'table',
  'thead',
  'tbody',
  'tr',
  'svg',
  'canvas',
  'pre',
  'code',
  '.qv-ticker-viewport',
  '.qv-ticker-track',
  '.tv-lightweight-charts',
  '[data-chart-root]',
  '[data-qv-no-autostack]',
].join(',');

const TEXT_BLOCK_SELECTOR =
  'h1, h2, h3, h4, p, span, a, label, div';

const MIDDOT_REGEX = /^[·•|]$/;

const stackedAtWidth = new WeakMap<HTMLElement, number>();
const trackedStacked = new Set<HTMLElement>();
const hiddenDots = new Set<HTMLElement>();
const fittedElements = new Set<HTMLElement>();
const wrappedRows = new Set<HTMLElement>();
const MOBILE_OVERFLOW_MAX_WIDTH = 768;

function isIgnoredElement(el: HTMLElement): boolean {
  if (!el || !el.isConnected) return true;
  if (el.closest(SKIP_ANCESTOR_SELECTOR)) return true;
  const tag = el.tagName;
  if (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    tag === 'BUTTON' ||
    tag === 'OPTION' ||
    tag === 'IMG' ||
    tag === 'SVG' ||
    tag === 'CANVAS' ||
    tag === 'TD' ||
    tag === 'TH'
  ) {
    return true;
  }
  return false;
}

function isVisibleElement(el: HTMLElement): boolean {
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  if (style.position === 'absolute' || style.position === 'fixed') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function getEffectiveLineHeight(el: HTMLElement): number {
  const cs = window.getComputedStyle(el);
  const parsed = parseFloat(cs.lineHeight);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  const fs = parseFloat(cs.fontSize);
  return Number.isFinite(fs) && fs > 0 ? fs * 1.35 : 18;
}

function countMeaningfulChars(el: HTMLElement): number {
  const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
  return txt.length;
}

function hasControlSibling(row: HTMLElement, target: HTMLElement): boolean {
  let sibCount = 0;
  let sibTotalWidth = 0;
  for (const child of Array.from(row.children)) {
    if (!(child instanceof HTMLElement) || child === target) continue;
    if (!isVisibleElement(child)) continue;
    const rect = child.getBoundingClientRect();
    sibCount += 1;
    sibTotalWidth += rect.width;
  }
  if (sibCount === 0) return false;
  const rowWidth = row.getBoundingClientRect().width;
  return rowWidth > 0 && sibTotalWidth >= rowWidth * 0.25;
}

function isCrushedTextChild(row: HTMLElement, child: HTMLElement): boolean {
  if (isIgnoredElement(child)) return false;
  if (child.tagName === 'A' && child.getAttribute('href')) return false;

  const text = (child.textContent || '').replace(/\s+/g, ' ').trim();
  // Skip tiny labels, tickers, numbers, prices, and short badges
  if (text.length < 12) return false;
  if (/^[$+\-−0-9.,%:/\s()KMBT]+$/i.test(text)) return false;

  const rowRect = row.getBoundingClientRect();
  const childRect = child.getBoundingClientRect();
  if (rowRect.width < 220) return false;
  if (childRect.width <= 0 || childRect.height <= 0) return false;

  // Must share the horizontal row with substantial sibling content (buttons, badges, etc.)
  if (!hasControlSibling(row, child)) return false;

  const lh = getEffectiveLineHeight(child);
  const lineCount = childRect.height / lh;

  // Case 1: Classic 1-character or 1-word-per-line vertical tower
  const avgCharsPerLine = lineCount >= 2 ? text.length / lineCount : text.length;
  if (lineCount >= 4 && childRect.width < Math.min(200, rowRect.width * 0.42)) {
    return true;
  }
  if (lineCount >= 5 && avgCharsPerLine < 10) {
    return true;
  }

  // Case 2: Text container collapsed far too narrow beside wide button controls
  if (childRect.width < 110 && lineCount >= 2.6 && rowRect.width >= 260) {
    return true;
  }

  // Case 3: Check direct inner text spans/headings inside this flex child
  const nestedTexts = child.querySelectorAll<HTMLElement>('h1, h2, h3, h4, p, span');
  for (let i = 0; i < nestedTexts.length && i < 12; i++) {
    const node = nestedTexts[i];
    if (isIgnoredElement(node)) continue;
    if (node.tagName === 'A' || node.closest('button, a')) continue;
    const nText = (node.textContent || '').replace(/\s+/g, ' ').trim();
    if (nText.length < 10) continue;
    const nRect = node.getBoundingClientRect();
    if (nRect.width <= 0 || nRect.height <= 0) continue;
    const nLh = getEffectiveLineHeight(node);
    const nLines = nRect.height / nLh;
    if (nRect.width < 52 && nLines >= 3.5) {
      return true;
    }
    if (nLines >= 6 && nText.length / nLines < 6.5) {
      return true;
    }
  }

  return false;
}

function findNearestFlexRow(el: HTMLElement, root: HTMLElement): HTMLElement | null {
  let curr: HTMLElement | null = el.parentElement;
  let hops = 0;
  while (curr && curr !== root && hops < 6) {
    if (!isIgnoredElement(curr)) {
      const cs = window.getComputedStyle(curr);
      if (
        (cs.display === 'flex' || cs.display === 'inline-flex') &&
        (cs.flexDirection === 'row' || cs.flexDirection === 'row-reverse')
      ) {
        const visibleChildren = Array.from(curr.children).filter(
          (c): c is HTMLElement => c instanceof HTMLElement && isVisibleElement(c)
        );
        if (visibleChildren.length >= 2) {
          return curr;
        }
      }
    }
    curr = curr.parentElement;
    hops += 1;
  }
  return null;
}

function stackRow(row: HTMLElement): void {
  if (row.getAttribute('data-qv-auto-stack') === 'true') return;
  const width = Math.round(row.getBoundingClientRect().width);
  if (width <= 0) return;
  stackedAtWidth.set(row, width);
  trackedStacked.add(row);
  row.setAttribute('data-qv-auto-stack', 'true');
}

function releaseWidenedStacks(): void {
  for (const row of Array.from(trackedStacked)) {
    if (!row.isConnected) {
      trackedStacked.delete(row);
      continue;
    }
    const savedW = stackedAtWidth.get(row) ?? 0;
    const parentW = row.parentElement
      ? row.parentElement.getBoundingClientRect().width
      : row.getBoundingClientRect().width;
    if (parentW > savedW + 90) {
      row.removeAttribute('data-qv-auto-stack');
      stackedAtWidth.delete(row);
      trackedStacked.delete(row);
    }
  }
}

function repairOrphanedMiddots(root: HTMLElement): void {
  // Restore previously hidden dots first when container widens, then re-evaluate
  for (const dot of Array.from(hiddenDots)) {
    if (!dot.isConnected) {
      hiddenDots.delete(dot);
      continue;
    }
    dot.removeAttribute('data-qv-hide-dot');
    hiddenDots.delete(dot);
  }

  const candidates = root.querySelectorAll<HTMLElement>('span[aria-hidden="true"]');
  for (let i = 0; i < candidates.length; i++) {
    const dot = candidates[i];
    if (isIgnoredElement(dot)) continue;
    const txt = (dot.textContent || '').trim();
    if (!MIDDOT_REGEX.test(txt)) continue;
    const parent = dot.parentElement;
    if (!parent) continue;
    const cs = window.getComputedStyle(parent);
    if (cs.display !== 'flex' || cs.flexWrap === 'nowrap') continue;

    const dotRect = dot.getBoundingClientRect();
    if (dotRect.width === 0 || dotRect.height === 0) continue;
    const dotMidY = dotRect.top + dotRect.height / 2;

    // Find immediate previous & next visible sibling elements
    let prev: HTMLElement | null = null;
    let next: HTMLElement | null = null;
    let p = dot.previousElementSibling;
    while (p) {
      if (p instanceof HTMLElement && isVisibleElement(p)) {
        prev = p;
        break;
      }
      p = p.previousElementSibling;
    }
    let n = dot.nextElementSibling;
    while (n) {
      if (n instanceof HTMLElement && isVisibleElement(n)) {
        next = n;
        break;
      }
      n = n.nextElementSibling;
    }

    const sameLineAsPrev = prev
      ? Math.abs(prev.getBoundingClientRect().top + prev.getBoundingClientRect().height / 2 - dotMidY) <
        12
      : false;
    const sameLineAsNext = next
      ? Math.abs(next.getBoundingClientRect().top + next.getBoundingClientRect().height / 2 - dotMidY) <
        12
      : false;

    if (!sameLineAsPrev || !sameLineAsNext) {
      dot.setAttribute('data-qv-hide-dot', 'true');
      hiddenDots.add(dot);
    }
  }
}

function isInsideHorizontalScrollContainer(el: HTMLElement): boolean {
  let curr: HTMLElement | null = el.parentElement;
  let hops = 0;
  while (curr && hops < 6) {
    const cs = window.getComputedStyle(curr);
    if (
      (cs.overflowX === 'auto' || cs.overflowX === 'scroll') &&
      curr.scrollWidth > curr.clientWidth + 1
    ) {
      return true;
    }
    curr = curr.parentElement;
    hops += 1;
  }
  return false;
}

function findNearestOverflowBoundary(el: HTMLElement, root: HTMLElement): HTMLElement {
  let curr: HTMLElement | null = el.parentElement;
  let hops = 0;
  while (curr && curr !== root && hops < 6) {
    const cs = window.getComputedStyle(curr);
    const rect = curr.getBoundingClientRect();
    const isBoundedBlock =
      rect.width >= 120 &&
      (cs.display === 'block' ||
        cs.display === 'flex' ||
        cs.display === 'grid' ||
        parseFloat(cs.borderLeftWidth) > 0 ||
        parseFloat(cs.borderRightWidth) > 0);
    if (isBoundedBlock && cs.overflowX !== 'auto' && cs.overflowX !== 'scroll') {
      // Stop at a card-like or padded container
      if (
        parseFloat(cs.borderRightWidth) > 0 ||
        parseFloat(cs.paddingRight) >= 8 ||
        curr.classList.contains('rounded-xl') ||
        curr.classList.contains('rounded-2xl')
      ) {
        return curr;
      }
    }
    curr = curr.parentElement;
    hops += 1;
  }
  return root;
}

function clearMobileOverflowFixes(): void {
  for (const el of Array.from(fittedElements)) {
    if (!el.isConnected) {
      fittedElements.delete(el);
      continue;
    }
    el.removeAttribute('data-qv-auto-fit');
    fittedElements.delete(el);
  }
  for (const row of Array.from(wrappedRows)) {
    if (!row.isConnected) {
      wrappedRows.delete(row);
      continue;
    }
    row.removeAttribute('data-qv-auto-wrap');
    wrappedRows.delete(row);
  }
}

function repairMobileOverflowingElements(root: HTMLElement): void {
  const vw = window.innerWidth || document.documentElement.clientWidth || 0;
  if (vw <= 0 || vw > MOBILE_OVERFLOW_MAX_WIDTH) {
    return;
  }
  const viewportRight = vw - 4;
  const candidates = root.querySelectorAll<HTMLElement>(
    'a, button, span.rounded, div.rounded-lg, div.rounded-xl, div.rounded-2xl'
  );
  const maxScan = Math.min(candidates.length, 2200);

  for (let i = 0; i < maxScan; i++) {
    const el = candidates[i];
    if (!el.isConnected) continue;
    if (el.closest(SKIP_ANCESTOR_SELECTOR)) continue;
    if (el.hasAttribute('data-qv-no-autofix')) continue;
    if (el.hasAttribute('data-qv-auto-fit')) continue;
    if (isInsideHorizontalScrollContainer(el)) continue;

    const cs = window.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    if (cs.position === 'fixed' || cs.position === 'absolute') continue;

    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;

    const boundary = findNearestOverflowBoundary(el, root);
    const bRect = boundary.getBoundingClientRect();
    const bStyle = window.getComputedStyle(boundary);
    const padRight = parseFloat(bStyle.paddingRight) || 0;
    const boundRight = Math.min(viewportRight, bRect.right - padRight + 1);

    const overflowsRight = rect.right > boundRight + 2;
    const overflowsSelf =
      cs.whiteSpace === 'nowrap' &&
      el.scrollWidth > el.clientWidth + 3 &&
      (el.tagName === 'A' || el.tagName === 'BUTTON' || rect.width >= vw * 0.65);

    if (overflowsRight || overflowsSelf) {
      el.setAttribute('data-qv-auto-fit', 'true');
      fittedElements.add(el);

      const parent = el.parentElement;
      if (parent && parent !== root && !parent.closest(SKIP_ANCESTOR_SELECTOR)) {
        const pStyle = window.getComputedStyle(parent);
        if (
          (pStyle.display === 'flex' || pStyle.display === 'inline-flex') &&
          pStyle.flexDirection.startsWith('row') &&
          pStyle.flexWrap === 'nowrap'
        ) {
          parent.setAttribute('data-qv-auto-wrap', 'true');
          wrappedRows.add(parent);
        }
      }
    }
  }
}

function getLayoutGuardRoots(explicitRoot?: HTMLElement | null): HTMLElement[] {
  if (explicitRoot) return [explicitRoot];
  const roots: HTMLElement[] = [];
  const mainEl = document.querySelector<HTMLElement>('main');
  if (mainEl) roots.push(mainEl);
  const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"]');
  for (let i = 0; i < dialogs.length; i++) {
    const dlg = dialogs[i];
    if (dlg && !roots.includes(dlg)) {
      roots.push(dlg);
    }
  }
  if (roots.length === 0 && document.body) {
    roots.push(document.body);
  }
  return roots;
}

export function runAutoLayoutRepairPass(rootEl?: HTMLElement | null): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const roots = getLayoutGuardRoots(rootEl);
  if (roots.length === 0) return;

  releaseWidenedStacks();

  const vw = window.innerWidth || document.documentElement.clientWidth || 0;
  if (vw > MOBILE_OVERFLOW_MAX_WIDTH) {
    clearMobileOverflowFixes();
  }

  for (const root of roots) {
    // Pass 1: Detect any crushed horizontal flex container directly
    const nodes = root.querySelectorAll<HTMLElement>('div, section, article, form');
    const maxNodes = Math.min(nodes.length, 2200);
    for (let i = 0; i < maxNodes; i++) {
      const el = nodes[i];
      if (isIgnoredElement(el)) continue;
      if (el.getAttribute('data-qv-auto-stack') === 'true') continue;
      const cs = window.getComputedStyle(el);
      if (
        (cs.display !== 'flex' && cs.display !== 'inline-flex') ||
        (cs.flexDirection !== 'row' && cs.flexDirection !== 'row-reverse')
      ) {
        continue;
      }
      const children = el.children;
      if (children.length < 2) continue;

      for (let j = 0; j < children.length; j++) {
        const child = children[j];
        if (!(child instanceof HTMLElement)) continue;
        if (isCrushedTextChild(el, child)) {
          stackRow(el);
          break;
        }
      }
    }

    // Pass 2: Catch any ultra-narrow vertical text node missed above (e.g. nested inside a wrapper)
    const textEls = root.querySelectorAll<HTMLElement>(TEXT_BLOCK_SELECTOR);
    const maxText = Math.min(textEls.length, 2400);
    for (let i = 0; i < maxText; i++) {
      const el = textEls[i];
      if (isIgnoredElement(el)) continue;
      if (el.hasAttribute('data-qv-auto-unwrap')) continue;
      if (el.closest('[data-qv-auto-stack="true"]')) continue;
      // Skip wrappers with many element children; target leaf/near-leaf text blocks
      if (el.children.length > 4) continue;
      const charCount = countMeaningfulChars(el);
      if (charCount < 10) continue;
      if (el.tagName === 'A' || el.closest('button, a')) continue;
      if (!isVisibleElement(el)) continue;

      const rect = el.getBoundingClientRect();
      const lh = getEffectiveLineHeight(el);
      const lines = rect.height / lh;
      if (rect.width < 46 && lines >= 3.5) {
        el.setAttribute('data-qv-auto-unwrap', 'true');
        const flexParent = findNearestFlexRow(el, root);
        if (flexParent) {
          stackRow(flexParent);
        }
      }
    }

    // Pass 3: Hide orphaned middot separators stranded alone on wrapped lines
    repairOrphanedMiddots(root);

    // Pass 4: Mobile-only horizontal overflow ("opsite") automatic self-repair
    repairMobileOverflowingElements(root);
  }
}

/**
 * Installs automatic layout repair observers and returns a cleanup function.
 */
export function installAutoLayoutGuard(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  let rafId = 0;
  let debounceTimer = 0;

  const schedulePass = (delayMs = 120) => {
    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(() => {
      window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        runAutoLayoutRepairPass();
      });
    }, delayMs);
  };

  // Run promptly on initial mount and once web fonts settle
  schedulePass(80);
  if ('fonts' in document) {
    void (document as Document & { fonts?: { ready: Promise<unknown> } }).fonts?.ready
      .then(() => schedulePass(60))
      .catch(() => {});
  }

  const onResize = () => schedulePass(140);
  window.addEventListener('resize', onResize, { passive: true });
  window.addEventListener('orientationchange', onResize, { passive: true });

  const resizeObserver =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => schedulePass(150))
      : null;
  const mainEl = document.querySelector<HTMLElement>('main');
  if (resizeObserver && mainEl) {
    resizeObserver.observe(mainEl);
  }

  const mutationObserver =
    typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => schedulePass(180))
      : null;
  if (mutationObserver) {
    mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  return () => {
    window.clearTimeout(debounceTimer);
    window.cancelAnimationFrame(rafId);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('orientationchange', onResize);
    resizeObserver?.disconnect();
    mutationObserver?.disconnect();
  };
}
