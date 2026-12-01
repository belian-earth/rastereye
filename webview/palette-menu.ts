/// Colormap picker: clicking the ramp in the control panel opens a list of
/// colormaps, each drawn as its own ramp, in place of a <select>. The list
/// sits outside the panel (fixed position), so the panel's scroll container
/// cannot clip it, and a transparent backdrop takes the click that closes it
/// so that click does not also reach the map and open the cell inspector.

export interface MenuItem {
  id: string;
  label: string;
}

export interface PaletteMenuConfig {
  /// The ramp button the menu opens from and aligns to.
  anchor: HTMLButtonElement;
  menu: HTMLElement;
  /// The role="listbox" element the options are drawn into.
  list: HTMLElement;
  backdrop: HTMLElement;
  reverse: HTMLInputElement;
  items(): MenuItem[];
  selected(): string;
  reversed(): boolean;
  /// False for an item with no direction (the file's own palette).
  reversible(id: string): boolean;
  drawSwatch(canvas: HTMLCanvasElement, id: string, reversed: boolean): void;
  onSelect(id: string): void;
  onReverse(reversed: boolean): void;
}

export interface PaletteMenu {
  open(): void;
  close(focusAnchor?: boolean): void;
  isOpen(): boolean;
}

/// Gap between the ramp and the menu, and the menu and the window edge.
const GAP = 6;
const MARGIN = 8;

export function createPaletteMenu(c: PaletteMenuConfig): PaletteMenu {
  const options = () =>
    [...c.list.querySelectorAll<HTMLButtonElement>('[role="option"]')];

  function render(): void {
    c.list.textContent = "";
    const selected = c.selected();
    const reversed = c.reversed();
    for (const item of c.items()) {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "option");
      b.dataset.id = item.id;
      b.setAttribute("aria-selected", String(item.id === selected));
      // Roving tabindex: Tab enters the list once, the arrow keys move in it.
      b.tabIndex = item.id === selected ? 0 : -1;
      const swatch = document.createElement("canvas");
      swatch.className = "swatch";
      swatch.width = 256;
      swatch.height = 1;
      c.drawSwatch(swatch, item.id, reversed && c.reversible(item.id));
      const name = document.createElement("span");
      name.textContent = item.label;
      b.append(swatch, name);
      b.addEventListener("click", () => {
        c.onSelect(item.id);
        close(true);
      });
      c.list.append(b);
    }
    c.reverse.checked = reversed;
    c.reverse.disabled = !c.reversible(selected);
  }

  /// Below the ramp and as wide as it; above when the window is too short
  /// below, and scrolling when it is too short either way.
  function place(): void {
    const r = c.anchor.getBoundingClientRect();
    const m = c.menu.style;
    m.left = `${r.left}px`;
    m.width = `${r.width}px`;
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

  c.reverse.addEventListener("change", () => {
    c.onReverse(c.reverse.checked);
    // Redraw the swatches in the new direction, keeping focus on the toggle.
    render();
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

  return { open, close, isOpen };
}
