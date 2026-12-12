/** Restore Home sidebar hover on narrow desktop windows using the mounted native list. */
export function installSidebarPeek() {
  let active = null;
  let pending = null;
  let enterTimer = 0;
  let leaveTimer = 0;
  let suppressed = false;
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  const desktopPeek = window.matchMedia('(min-width: 768px)');
  const homeSelector = '[data-slate-sidebar-peek-area="home"]';
  const ownerSelector = '[data-overlay-owner="slate-sidebar"]';
  const closed = aside => aside?.closest('[data-app-shell-frame]')?.getAttribute('data-app-shell-sidebar-open') === 'false';
  const nativePeek = aside => aside.matches('[data-slate-sidebar-peeking]:not([data-slate-sidebar-peeking="false"])');
  const eligibleDrawer = aside => {
    if (!aside?.isConnected || !closed(aside) || nativePeek(aside) || !finePointer.matches || desktopPeek.matches) return null;
    // The navigation alone also exists in pinned layouts. Only enhance a
    // mounted drawer, never a replacement navigation or the native pin button.
    const drawer = aside.querySelector('[data-slate-sidebar-content]');
    const navigation = drawer?.querySelector('[data-sidebar-navigation-root].sidebar-navigation,[class*="_ConversationSidebar_"]');
    return navigation?.getBoundingClientRect().width > 0 ? drawer : null;
  };
  const within = node => node instanceof Element && (active?.aside.contains(node) || !!node.closest(ownerSelector));
  const cancelEnter = () => {clearTimeout(enterTimer); enterTimer = 0; pending = null;};
  const cancelLeave = () => {clearTimeout(leaveTimer); leaveTimer = 0;};
  const close = () => {
    cancelEnter(); cancelLeave();
    if (!active) return;
    const {aside, drawer, inert, hidden} = active;
    active = null;
    aside.removeAttribute('data-gem-v31-sidebar-peek');
    aside.style.removeProperty('--gem-v31-sidebar-peek-width');
    // A native pin/peek transition may already have made the list interactive.
    if (!drawer.isConnected || (closed(aside) && !nativePeek(aside))) {
      drawer.inert = inert;
      if (hidden) drawer.setAttribute('aria-hidden', 'true');
    }
  };
  const updateWidth = () => {
    if (!active) return;
    const r = active.drawer.getBoundingClientRect(), a = active.aside.getBoundingClientRect();
    const width = Math.min(Math.max(a.width + 176, r.right - a.left), window.innerWidth - a.left - 12);
    const value = Math.round(width) + 'px';
    if (active.aside.style.getPropertyValue('--gem-v31-sidebar-peek-width') !== value) {
      active.aside.style.setProperty('--gem-v31-sidebar-peek-width', value);
    }
  };
  const open = trigger => {
    const aside = trigger?.closest('aside.app-shell-left-panel');
    const drawer = eligibleDrawer(aside);
    if (suppressed || !drawer || !trigger.matches(homeSelector)) return;
    if (active?.drawer !== drawer) {
      close();
      active = {aside, drawer, trigger, inert: drawer.inert, hidden: drawer.getAttribute('aria-hidden') === 'true'};
      updateWidth();
      aside.setAttribute('data-gem-v31-sidebar-peek', 'true');
    }
    if (active.hidden) drawer.removeAttribute('aria-hidden');
    drawer.inert = false;
  };
  const enter = event => {
    if (event.pointerType === 'touch' || event.buttons) return;
    const target = event.target instanceof Element ? event.target : null;
    if (within(target)) cancelLeave();
    const trigger = target?.closest(homeSelector);
    if (!trigger) {
      if (target?.closest('[data-slate-sidebar-peek-area]')) close();
      return;
    }
    if (event.relatedTarget instanceof Node && trigger.contains(event.relatedTarget)) return;
    suppressed = false;
    if (!eligibleDrawer(trigger.closest('aside.app-shell-left-panel'))) return;
    cancelLeave();
    if (active || pending === trigger) return;
    cancelEnter(); pending = trigger;
    enterTimer = window.setTimeout(() => {pending = null; enterTimer = 0; open(trigger);}, 120);
  };
  const leave = event => {
    const next = event.relatedTarget;
    if (within(next) || (pending && next instanceof Node && pending.contains(next))) return;
    cancelEnter();
    if (active) {
      cancelLeave();
      leaveTimer = window.setTimeout(() => {
        // Do not make a tab-focused control or its portaled menu inert just
        // because the mouse moved away while the user was using the keyboard.
        const focused = document.activeElement;
        if (focused?.closest(ownerSelector) || (active?.drawer.contains(focused) && focused.matches(':focus-visible'))) return;
        close();
      }, 180);
    }
  };
  const dismissOutside = event => {
    if (!within(event.target)) close();
    else if (event.target instanceof Element && event.target.closest('[data-slate-sidebar-peek-area]:not(' + homeSelector + ')')) close();
  };
  const keyDown = event => {
    if (event.key !== 'Escape' || event.isComposing || (!active && !pending)) return;
    // A native menu owns the first Escape while it has keyboard focus.
    if (event.target instanceof Element && event.target.closest(ownerSelector + ',[role="menu"],[role="listbox"],[role="dialog"]')) return;
    const trigger = active?.drawer.contains(document.activeElement) ? active.trigger : null;
    suppressed = true;
    const control = 'button,[role="button"],[tabindex]';
    (trigger?.matches(control) ? trigger : trigger?.querySelector(control) || trigger?.closest(control))?.focus({preventScroll:true});
    close();
  };
  const sync = () => {
    if (active && (eligibleDrawer(active.aside) !== active.drawer || !active.aside.contains(active.trigger) ||
        !active.trigger.matches(homeSelector))) close();
    if (active) {active.drawer.inert = false; updateWidth();}
  };
  document.addEventListener('pointerover', enter, true);
  document.addEventListener('pointerout', leave, true);
  document.addEventListener('pointerdown', dismissOutside, true);
  document.addEventListener('focusin', dismissOutside, true);
  document.addEventListener('keydown', keyDown, true);
  window.addEventListener('blur', close);
  const hovered = document.querySelector(homeSelector + ':hover');
  if (hovered) open(hovered);
  return {
    sync,
    dispose() {
      close();
      document.removeEventListener('pointerover', enter, true);
      document.removeEventListener('pointerout', leave, true);
      document.removeEventListener('pointerdown', dismissOutside, true);
      document.removeEventListener('focusin', dismissOutside, true);
      document.removeEventListener('keydown', keyDown, true);
      window.removeEventListener('blur', close);
    }
  };
}
