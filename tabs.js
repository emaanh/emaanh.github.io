// The tabs thin the log down to one kind of entry, and text marked data-tab shows only on its own tab
// (data-tab="all", "experience", "projects" or "research"). Without this script everything shows.
// When the page changes, nothing jumps: note where everything is drawn, change the page, then animate
// each thing from where it was to where it now belongs. Because that starts from where things are
// drawn at that instant, a click in the middle of a move carries on from there.
(function () {
  const tabs = document.querySelector('.tabs'), links = Array.from(tabs.querySelectorAll('a'));
  const log = document.querySelector('ol'), entries = Array.from(log.querySelectorAll('li'));
  const blocks = Array.from(document.querySelectorAll('.page > [data-tab]'));                   // text that belongs to one tab
  const things = blocks.concat(entries, Array.from(document.querySelectorAll('.page > nav, footer')));   // what sits under the log moves with it
  const kinds = links.map(kindOf);
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  // the measures of motion are kept in the style sheet
  const css = getComputedStyle(document.documentElement);
  function measure(name) { return css.getPropertyValue(name).trim(); }
  const FAST = parseFloat(measure('--fast')) * 1000, MOVE = parseFloat(measure('--move')) * 1000;
  const OUT = measure('--out');
  const SPRING = window.CSS && CSS.supports('transition-timing-function', measure('--spring')) ? measure('--spring') : OUT;   // older browsers get a plain ease-out
  const SMALL = 'scale(.97)';   // what comes and goes is drawn a little smaller than it is

  let running = [];             // the animations under way
  const ghosts = new Map();     // copies of what has left, while they fade (see fadeAway)

  function kindOf(link) { return link.getAttribute('href').slice(1); }

  // the change itself: mark the chosen tab, hide every entry of another kind and every block of another tab
  function apply(kind) {
    links.forEach((link) => {
      if (kindOf(link) === kind) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    });
    entries.forEach((li) => { li.hidden = kind !== 'all' && li.dataset.kind !== kind; });
    blocks.forEach((block) => { block.hidden = block.dataset.tab !== kind; });
  }

  function cancelRunning() { running.forEach((animation) => { animation.cancel(); }); running = []; }
  function settle() {           // drop anything still in motion
    cancelRunning();
    ghosts.forEach((ghost) => { ghost.remove(); }); ghosts.clear();
  }

  function opacity(el) { return +getComputedStyle(el).opacity; }
  function whereDrawn(el) {     // where something is drawn right now, and how far faded in
    const { top, left, width, height } = el.getBoundingClientRect();
    return { top, left, width, height, opacity: opacity(el) };
  }
  function whereLine() {        // where the line down the left is drawn right now: its top and its length
    const m = getComputedStyle(log, '::before').transform, t = m && m !== 'none' ? new DOMMatrixReadOnly(m) : { d: 1, f: 0 };
    return { top: log.getBoundingClientRect().top + t.f, height: log.offsetHeight * t.d };
  }

  function moveLine(from) {
    const height = log.offsetHeight, shift = from.top - log.getBoundingClientRect().top;
    if (Math.abs(shift) <= .5 && Math.abs(from.height - height) <= .5) return;
    running.push(log.animate(
      { transform: ['translateY(' + shift + 'px) scaleY(' + from.height / height + ')', 'none'] },
      { pseudoElement: '::before', duration: MOVE, easing: SPRING }));
  }
  function move(el, from) {     // stayed on the page: travel from where it was
    const dy = from.top - el.getBoundingClientRect().top;
    if (Math.abs(dy) > .5) running.push(el.animate({ transform: ['translateY(' + dy + 'px)', 'none'] }, { duration: MOVE, easing: SPRING }));
    if (from.opacity < 1) running.push(el.animate({ opacity: [from.opacity, 1] }, { duration: FAST, easing: OUT }));
  }
  function arrive(el, ghost, seen) {   // new on the page: fade in once the others have mostly made room, or carry on at once from a ghost still fading out (seen: how much of it was left)
    const timing = { duration: 260, delay: ghost ? 0 : 140, easing: OUT, fill: 'backwards' }, inner = el.querySelector('.e');
    running.push(el.animate({ opacity: [seen, 1] }, timing));
    if (inner) running.push(inner.animate({ transform: [SMALL, 'none'] }, timing));
  }
  function fadeAway(el, from) {        // a copy of whatever leaves stays put and fades, so nothing just vanishes
    const inLog = el.parentNode === log, box = inLog ? log.getBoundingClientRect() : { top: -scrollY, left: -scrollX };
    const ghost = el.cloneNode(true), inner = ghost.querySelector('.e'), timing = { duration: FAST, easing: OUT, fill: 'forwards' };
    ghost.hidden = false; ghost.inert = true; ghost.setAttribute('aria-hidden', 'true');
    ghost.style.cssText = 'position:absolute;box-sizing:border-box;margin:0;pointer-events:none;top:' + (from.top - box.top) + 'px;left:' +
      (from.left - box.left - (inLog ? log.clientLeft : 0)) + 'px;width:' + from.width + 'px;height:' + from.height + 'px';
    if (inLog) log.insertBefore(ghost, log.firstChild); else log.parentNode.insertBefore(ghost, log);   // drawn underneath whatever moves over it
    ghosts.set(el, ghost);
    if (inner) inner.animate({ transform: ['none', SMALL] }, timing);
    ghost.animate({ opacity: [from.opacity, 0] }, timing)
      .finished.then(() => { ghost.remove(); if (ghosts.get(el) === ghost) ghosts.delete(el); }, () => {});
  }

  function show(kind, animate) {
    if (kinds.indexOf(kind) < 0) kind = 'all';
    if (!animate || still.matches || !log.animate) { settle(); apply(kind); return; }

    const was = new Map(), lineWas = whereLine();   // 1. where everything is drawn right now
    things.forEach((el) => { if (!el.hidden) was.set(el, whereDrawn(el)); });
    cancelRunning();

    apply(kind);                                    // 2. change the page

    moveLine(lineWas);                              // 3. animate the difference
    things.forEach((el) => {
      const from = was.get(el);
      if (el.hidden) { if (from) fadeAway(el, from); return; }
      const ghost = ghosts.get(el), seen = ghost ? opacity(ghost) : 0;
      if (ghost) { ghost.remove(); ghosts.delete(el); }
      if (from) move(el, from); else arrive(el, ghost, seen);
    });
  }

  function choose(e) {
    const link = e.target.closest('a');
    if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;   // a click with a key held opens the link the usual way
    e.preventDefault();
    const kind = kindOf(link);
    history.replaceState(null, '', kind === 'all' ? location.pathname : '#' + kind);
    show(kind, true);
  }
  function followAddress() { show(location.hash.slice(1), false); }

  tabs.hidden = false;
  tabs.addEventListener('click', choose);
  document.querySelector('h1 a').addEventListener('click', choose);          // the name leads back to All
  window.addEventListener('hashchange', followAddress);
  followAddress();
})();
