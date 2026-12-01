/// A list that opens from a control in the panel, in place of a <select>:
/// the colormaps, drawn as ramps, and the bands. The list sits outside the
/// panel (fixed position), so the panel's scroll container cannot clip it,
/// and a transparent backdrop takes the click that closes it so that click
/// does not also reach the map and open the cell inspector.

export interface MenuItem {
  id: string;
  label: string;
}

export interface ListMenuConfig {
  /// The button the menu opens from.
  anchor: HTMLButtonElement;
  /// The element the menu takes its left edge and width from (the anchor
  /// unless given).
  alignTo?: HTMLElement;
  menu: HTMLElement;
  /// The role="listbox" element the options are drawn into.
  list: HTMLElement;
  /// Shared by every menu; only one is open at a time.
  backdrop: HTMLElement;
  items(): MenuItem[];
  selected(): string;
  /// Fill an option's button; the menu sets its role, id and selection.
  renderOption(button: HTMLButtonElement, item: MenuItem): void;
  onSelect(id: string): void;
  /// After the options are drawn, to bring anything else in the menu up to date.
  onRender?(): void;
}

export interface ListMenu {
  open(): void;
  close(focusAnchor?: boolean): void;
  isOpen(): boolean;
  /// Redraw the options in place (the selection or their look changed).
  render(): void;
}

/// Gap between the anchor and the menu, and the menu and the window edge.
const GAP = 6;
const MARGIN = 8;

export function createListMenu(c: ListMenuConfig): ListMenu {
  const options = () =>
    [...c.list.querySelectorAll<HTMLButtonElement>('[role="option"]')];

  function render(): void {
    const scroll = c.list.scrollTop;
    c.list.textContent = "";
    const selected = c.selected();
    for (const item of c.items()) {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "option");
      b.dataset.id = item.id;
      b.setAttribute("aria-selected", String(item.id === selected));
      // Roving tabindex: Tab enters the list once, the arrow keys move in it.
      b.tabIndex = item.id === selected ? 0 : -1;
      c.renderOption(b, item);
      b.addEventListener("click", () => {
        c.onSelect(item.id);
        close(true);
      });
      c.list.append(b);
    }
    c.list.scrollTop = scroll;
    c.onRender?.();
  }

  /// Below the anchor and as wide as `alignTo`; above when the window is too
  /// short below, and scrolling when it is too short either way.
  function place(): void {
    const r = c.anchor.getBoundingClientRect();
    const a = (c.alignTo ?? c.anchor).getBoundingClientRect();
    const m = c.menu.style;
    m.left = `${a.left}px`;
    m.width = `${a.width}px`;
    m.maxHeight = "";
    const h = c.menu.offsetHeight;
    const below = window.innerHeight - r.bottom - GAP - MARGIN;
    const above = r.top - GAP - MARGIN;
    if (h <= below || below >= above) {
      m.top = `${r.bottom + GAP}px`;
      if (h > below) m.maxHeight = `${Math.max(0, below)}px`;
    } else {
      m.top = `${Math.max(MARGIN, r.top - GAP - h)}px`;
      if (h > above) m.maxHeight = `${Math.max(0, above)}px`;
    }
  }

  function open(): void {
    if (isOpen()) return;
    c.list.scrollTop = 0;
    render();
    c.menu.classList.remove("hidden");
    c.backdrop.classList.remove("hidden");
    c.anchor.setAttribute("aria-expanded", "true");
    place();
    const current = options().find((o) => o.tabIndex === 0) ?? options()[0];
    current?.focus();
    current?.scrollIntoView?.({ block: "nearest" });
  }

  function close(focusAnchor = false): void {
    if (!isOpen()) return;
    c.menu.classList.add("hidden");
    c.backdrop.classList.add("hidden");
    c.anchor.setAttribute("aria-expanded", "false");
    if (focusAnchor) c.anchor.focus();
  }

  function isOpen(): boolean {
    return !c.menu.classList.contains("hidden");
  }

  function moveFocus(from: HTMLElement, key: string): void {
    const all = options();
    if (!all.length) return;
    const i = all.indexOf(from as HTMLButtonElement);
    let next: number;
    if (key === "Home") next = 0;
    else if (key === "End") next = all.length - 1;
    else if (key === "ArrowDown") next = i < 0 ? 0 : Math.min(all.length - 1, i + 1);
    else next = i < 0 ? all.length - 1 : Math.max(0, i - 1);
    for (const o of all) o.tabIndex = -1;
    all[next].tabIndex = 0;
    all[next].focus();
  }

  c.anchor.setAttribute("aria-haspopup", "listbox");
  c.anchor.setAttribute("aria-expanded", "false");
  c.anchor.addEventListener("click", () => (isOpen() ? close() : open()));
  c.anchor.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      open();
    }
  });

  c.list.addEventListener("keydown", (e) => {
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      moveFocus(e.target as HTMLElement, e.key);
    }
  });

  c.menu.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close(true);
    }
  });

  // Keyboard focus leaving the menu closes it. A click on the backdrop
  // moves no focus (relatedTarget is null), so it is handled there.
  c.menu.addEventListener("focusout", (e) => {
    const to = e.relatedTarget as Node | null;
    if (to && !c.menu.contains(to)) close();
  });

  // On click, not pointerdown: closing on pointerdown would hide the backdrop
  // before the pointer is released, and the release would land on the map.
  c.backdrop.addEventListener("click", () => close(true));

  window.addEventListener("resize", () => close());

  return { open, close, isOpen, render };
}
