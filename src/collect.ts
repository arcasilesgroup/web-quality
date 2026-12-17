// The measurement pass, as one function that runs inside the page.
//
// Everything a stylesheet declares is a claim; this returns what the browser actually
// laid out and painted. It is written to be shipped over the wire to a page, so it takes
// one plain argument and closes over nothing — no imports, no module constants.
//
// The browser only measures here. Thresholds that the standard fixes (WCAG 2.5.8's 24px)
// are applied in the page because they need the same numbers the measurement does; the
// wording of a finding is put together outside, where it is testable without a browser.

/** A rectangle in CSS pixels and document coordinates. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface LineRow extends Box {
  /** `1:0` — the child node index and the line-box index inside it. Stable across a fix. */
  readonly run: string;
}

export interface RunRow {
  readonly selector: string;
  /** A structural identity: `id` where the page gives one, `:nth-of-type` everywhere else. */
  readonly key: string;
  readonly text: string;
  /** The union of every line this element paints: what the contrast crop covers. */
  readonly box: Box;
  readonly lines: readonly LineRow[];
  /** `[r, g, b, a]` — the declared ink, normalised to sRGB bytes inside the page. */
  readonly ink: readonly [number, number, number, number];
  readonly fontSize: number;
  readonly fontWeight: number;
  /** A pinned element paints over the page and needs its own ground. */
  readonly fixed: boolean;
}

export interface OverlapRow {
  /** `<selector> "<text>"`, ready to quote in a finding. */
  readonly first: string;
  readonly second: string;
  readonly overlapW: number;
  readonly overlapH: number;
}

export interface SmallTargetRow {
  readonly selector: string;
  readonly text: string;
  readonly w: number;
  readonly h: number;
  readonly native: boolean;
}

export interface RowRow {
  readonly parent: string;
  readonly least: string;
  readonly most: string;
  readonly leastInk: number;
  readonly mostInk: number;
  readonly spread: number;
}

export interface ClippedRow {
  readonly selector: string;
  readonly hidden: number;
  readonly visible: number;
}

export interface LinkRow {
  readonly selector: string;
  /** The attribute as the page wrote it, for the finding to quote. */
  readonly href: string;
  /** The same link resolved against the page's own base: absolute, fragment included. */
  readonly url: string;
}

/** A colour the page paints as the browser resolved it, with its alpha kept truthfully. */
export interface PaintedColour {
  readonly hex: string;
  /** 0..1, rounded to four decimals. 1 is opaque. */
  readonly alpha: number;
}

export interface LayoutData {
  readonly url: string;
  readonly viewportWidth: number;
  readonly scrollWidth: number;
  readonly runs: readonly RunRow[];
  /** Text runs the ceiling left out of `runs`, and so out of every pass that reads it. */
  readonly unmeasuredRuns: number;
  readonly overlaps: readonly OverlapRow[];
  readonly smallTargets: readonly SmallTargetRow[];
  readonly misalignedRows: readonly RowRow[];
  readonly clipped: readonly ClippedRow[];
  readonly links: readonly LinkRow[];
  readonly ids: readonly string[];
  /** Every colour the page paints, with alpha, or empty unless it was asked for. */
  readonly colours: readonly PaintedColour[];
}

export interface CollectSettings {
  /** Whether to gather the page's own palette for the token check. */
  readonly colours: boolean;
  /** The most runs of text to store: what the pairwise overlap scan pays for, bounded. */
  readonly maxTextRuns: number;
}

/** The measurement pass for one page: what the browser actually laid out and painted. */
const COLLECT = (settings: CollectSettings): LayoutData => {
  const documentElement = document.documentElement;
  const viewportWidth = documentElement.clientWidth;

  const styleCache = new Map<Element, CSSStyleDeclaration>();
  const styleOf = (element: Element): CSSStyleDeclaration => {
    const cached = styleCache.get(element);
    if (cached) return cached;
    const style = getComputedStyle(element);
    styleCache.set(element, style);
    return style;
  };

  /* colour parsing ------------------------------------------------------ */
  // Computed colours are read as the CSS the browser serialised, not round-tripped through
  // an 8-bit canvas: canvas stores premultiplied pixels, so a translucent palette colour
  // (rgba(245, 245, 245, 0.18)) comes back as a neighbouring hex (#f4f4f4). Parsing the
  // sRGB forms keeps the exact channels and alpha; other CSS Color 4 spaces are painted
  // opaque through the canvas once, with alpha parsed separately.
  const clamp = (value: number, minimum: number, maximum: number): number =>
    Math.max(minimum, Math.min(maximum, value));
  const toByte = (value: number): number => Math.round(clamp(value, 0, 255));
  const parseFraction = (token: string): number => {
    const text = token.trim();
    const number = Number.parseFloat(text);
    if (!Number.isFinite(number)) return 1;
    return clamp(text.endsWith("%") ? number / 100 : number, 0, 1);
  };
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });

  interface ColourReading {
    readonly r: number;
    readonly g: number;
    readonly b: number;
    readonly alpha: number;
  }

  const readColour = (input: string): ColourReading => {
    const value = input.trim().toLowerCase();
    if (value === "" || value === "transparent") return { r: 0, g: 0, b: 0, alpha: 0 };
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(value);
    if (hex) {
      const digits = hex[1] ?? "";
      const expanded = digits.length === 3 ? digits.split("").map((digit) => digit + digit).join("") : digits;
      const channel = (offset: number): number => Number.parseInt(expanded.slice(offset, offset + 2), 16);
      return { r: channel(0), g: channel(2), b: channel(4), alpha: 1 };
    }
    const rgb = /^rgba?\(([^)]+)\)$/.exec(value);
    if (rgb) {
      const inner = rgb[1] ?? "";
      let channels: string[];
      let alphaToken: string | undefined;
      if (inner.includes(",")) {
        const parts = inner.split(",").map((part) => part.trim());
        channels = parts.slice(0, 3);
        alphaToken = parts[3];
      } else {
        const [colourPart, alphaPart] = inner.split("/");
        channels = (colourPart ?? "").trim().split(/\s+/);
        alphaToken = alphaPart?.trim();
      }
      const parsed = channels.slice(0, 3).map((part) => {
        const text = part.trim();
        const number = Number.parseFloat(text);
        if (!Number.isFinite(number)) return 0;
        return toByte(text.endsWith("%") ? number * 2.55 : number);
      });
      const alpha = alphaToken === undefined ? 1 : parseFraction(alphaToken);
      return { r: parsed[0] ?? 0, g: parsed[1] ?? 0, b: parsed[2] ?? 0, alpha: Math.round(alpha * 10_000) / 10_000 };
    }
    const srgb = /^color\(\s*srgb\s+([^)]+)\)$/.exec(value);
    if (srgb) {
      const inner = srgb[1] ?? "";
      const [colourPart, alphaPart] = inner.split("/");
      const parsed = (colourPart ?? "").trim().split(/\s+/).slice(0, 3).map((part) => {
        const text = part.trim();
        const number = Number.parseFloat(text);
        if (!Number.isFinite(number)) return 0;
        const component = text.endsWith("%") ? number / 100 : number;
        return toByte(clamp(component, 0, 1) * 255);
      });
      const alpha = alphaPart === undefined ? 1 : parseFraction(alphaPart.trim());
      return { r: parsed[0] ?? 0, g: parsed[1] ?? 0, b: parsed[2] ?? 0, alpha: Math.round(alpha * 10_000) / 10_000 };
    }
    // Any other colour space (oklch, lab, display-p3, ...): parse alpha, then ask the
    // canvas to convert the opaque colour to sRGB bytes. Alpha never enters that draw.
    let alpha = 1;
    const slash = /\/([^/()]+)\)\s*$/.exec(value);
    if (slash?.[1]) alpha = parseFraction(slash[1]);
    const opaque = value.replace(/\s*\/[^/()]+\)\s*$/, ")");
    if (!context) return { r: 0, g: 0, b: 0, alpha };
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = opaque;
    context.fillRect(0, 0, 1, 1);
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
    return { r: red ?? 0, g: green ?? 0, b: blue ?? 0, alpha: Math.round(alpha * 10_000) / 10_000 };
  };
  const toRgba = (value: string): [number, number, number, number] => {
    const colour = readColour(value);
    return [colour.r, colour.g, colour.b, Math.round(colour.alpha * 255)];
  };
  const hexOf = (colour: ColourReading): string =>
    `#${[colour.r, colour.g, colour.b].map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;

  /* visibility ---------------------------------------------------------- */
  const ariaHiddenCache = new Map<Element, boolean>();
  const isDecorative = (element: Element): boolean => {
    const cached = ariaHiddenCache.get(element);
    if (cached !== undefined) return cached;
    const hidden = element.getAttribute("aria-hidden") === "true" || (element.parentElement !== null && isDecorative(element.parentElement));
    ariaHiddenCache.set(element, hidden);
    return hidden;
  };

  const opacityCache = new Map<Element, number>();
  const effectiveOpacity = (element: Element): number => {
    const cached = opacityCache.get(element);
    if (cached !== undefined) return cached;
    const own = Number.parseFloat(styleOf(element).opacity);
    const value = (Number.isFinite(own) ? own : 1) * (element.parentElement ? effectiveOpacity(element.parentElement) : 1);
    opacityCache.set(element, value);
    return value;
  };

  /** The standard visually-hidden pattern: a 1px box that clips its own content away. */
  const visuallyHiddenCache = new Map<Element, boolean>();
  const isVisuallyHiddenPattern = (element: Element): boolean => {
    const cached = visuallyHiddenCache.get(element);
    if (cached !== undefined) return cached;
    let hidden = false;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 1 && rect.height <= 1) {
      const style = styleOf(element);
      const clipsVolume = style.overflowX !== "visible" || style.overflowY !== "visible";
      const clipsShape = style.clip !== "auto" || style.clipPath !== "none";
      if (clipsVolume || clipsShape) hidden = true;
    }
    if (!hidden && element.parentElement !== null) hidden = isVisuallyHiddenPattern(element.parentElement);
    visuallyHiddenCache.set(element, hidden);
    return hidden;
  };

  const hiddenByStyle = (element: Element): boolean => {
    for (let node: Element | null = element; node; node = node.parentElement) {
      const style = styleOf(node);
      if (style.display === "none" || style.contentVisibility === "hidden") return true;
    }
    const style = styleOf(element);
    if (style.visibility === "hidden" || style.visibility === "collapse") return true;
    return effectiveOpacity(element) < 0.05;
  };

  /** An element a reader can actually see: it has paint and it occupies a box. */
  const isShown = (element: Element): boolean => {
    if (hiddenByStyle(element) || isVisuallyHiddenPattern(element)) return false;
    const box = element.getBoundingClientRect();
    return box.width > 1 && box.height > 1;
  };

  /** An element the layout box still carries, whatever a paint-hiding wrapper does. */
  const isRendered = (element: Element): boolean => {
    const style = styleOf(element);
    if (style.display === "none" || style.visibility === "hidden") return false;
    const box = element.getBoundingClientRect();
    return box.width > 1 && box.height > 1;
  };

  /**
   * `<tag>.<class>`, plus `:nth-of-type` wherever the page has more than one sibling of
   * that tag: two identical cards are two different cards, and a finding that names the
   * same selector twice has not told anyone where to look.
   */
  const describe = (element: Element): string => {
    const tag = element.tagName.toLowerCase();
    const classes = typeof element.className === "string" && element.className.trim() !== ""
      ? `.${element.className.trim().split(/\s+/).slice(0, 2).join(".")}`
      : "";
    let position = 1;
    let sameTag = 1;
    for (let sibling = element.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
      if (sibling.tagName === element.tagName) position += 1;
    }
    for (let sibling = element.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
      if (sibling.tagName === element.tagName) sameTag += 1;
    }
    const suffix = position + sameTag > 2 ? `:nth-of-type(${position})` : "";
    return `${tag}${classes}${suffix}`;
  };

  /** An element and up to two of its ancestors: enough to find it, short enough to read. */
  const labelOf = (element: Element): string => {
    const parts = [describe(element)];
    for (let node = element.parentElement; node && node.tagName && node !== document.body && parts.length < 3; node = node.parentElement) {
      parts.unshift(describe(node));
    }
    return parts.join(" > ");
  };

  /**
   * A stable identity for a run of text across two runs of the audit: `id` where the
   * page gives one, `:nth-of-type` everywhere else. Classes are presentation and move.
   */
  const domKey = (element: Element): string => {
    const parts: string[] = [];
    for (let node: Element | null = element; node && node.tagName; node = node.parentElement) {
      if (node.id !== "") {
        parts.unshift(`#${node.id}`);
        break;
      }
      let position = 1;
      for (let sibling = node.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
        if (sibling.tagName === node.tagName) position += 1;
      }
      parts.unshift(`${node.tagName.toLowerCase()}:nth-of-type(${position})`);
      if (node === document.body) break;
    }
    return parts.join(">");
  };

  /** The text an element paints itself, not what its descendants paint. */
  const ownText = (element: Element): boolean =>
    [...element.childNodes].some((node) => node.nodeType === 3 && (node.textContent ?? "").trim().length > 1);

  /** Every line box this element's own text occupies, in document coordinates. A single
   *  glyph is ink a reader sees: a "7" heading a stat card is where that card starts. */
  const linesOf = (element: Element): LineRow[] => {
    const lines: LineRow[] = [];
    [...element.childNodes].forEach((node, nodeIndex) => {
      if (node.nodeType !== 3 || (node.textContent ?? "").trim() === "") return;
      const range = document.createRange();
      range.selectNode(node);
      let lineIndex = 0;
      for (const line of range.getClientRects()) {
        if (line.width > 3 && line.height > 3) {
          lines.push({
            x: line.left + scrollX,
            y: line.top + scrollY,
            w: line.width,
            h: line.height,
            run: `${nodeIndex}:${lineIndex}`,
          });
        }
        lineIndex += 1;
      }
    });
    return lines;
  };

  const walkedElements: Element[] = [document.body, ...document.querySelectorAll("body *")];

  const runs: RunRow[] = [];
  let unmeasuredRuns = 0;
  for (const element of walkedElements) {
    if (isDecorative(element) || !isShown(element) || !ownText(element)) continue;
    const lines = linesOf(element);
    if (lines.length === 0) continue;
    const style = getComputedStyle(element);
    // SVG glyphs paint with `fill`, not `color`; a paint server names no single colour.
    const svg = element instanceof SVGElement;
    if (svg && !CSS.supports("color", style.fill)) continue;
    if (runs.length >= settings.maxTextRuns) {
      unmeasuredRuns += 1;
      continue;
    }
    let top = Number.POSITIVE_INFINITY;
    let left = Number.POSITIVE_INFINITY;
    let bottom = Number.NEGATIVE_INFINITY;
    let right = Number.NEGATIVE_INFINITY;
    for (const line of lines) {
      top = Math.min(top, line.y);
      left = Math.min(left, line.x);
      bottom = Math.max(bottom, line.y + line.h);
      right = Math.max(right, line.x + line.w);
    }
    let fixed = false;
    for (let node: Element | null = element; node; node = node.parentElement) {
      if (getComputedStyle(node).position === "fixed") fixed = true;
    }
    runs.push({
      selector: labelOf(element),
      key: domKey(element),
      text: (element.textContent ?? "").trim().slice(0, 32),
      box: { x: left, y: top, w: right - left, h: bottom - top },
      lines,
      // `-webkit-text-fill-color` wins over `color` where both are set, and a gradient
      // headline declares its colour nowhere else.
      ink: toRgba(svg ? style.fill : style.webkitTextFillColor || style.color),
      fontSize: Number.parseFloat(style.fontSize),
      fontWeight: Number.parseInt(style.fontWeight, 10) || 400,
      fixed,
    });
  }

  /* overlap ------------------------------------------------------------- */
  // Element boxes overlap constantly and mean nothing: a card's box covers its own
  // children. Glyph rectangles are what a reader sees collide.
  const overlaps: OverlapRow[] = [];
  const seen = new Set<string>();
  for (let first = 0; first < runs.length; first += 1) {
    for (let second = first + 1; second < runs.length; second += 1) {
      const a = runs[first];
      const b = runs[second];
      if (!a || !b) continue;
      // Element identity, not its label: two classless spans share the label and are still
      // two different runs of text, and an element's own lines never collide with itself.
      if (a.key === b.key) continue;
      for (const lineA of a.lines) {
        for (const lineB of b.lines) {
          if (lineA.y > lineB.y + lineB.h || lineB.y > lineA.y + lineA.h) continue;
          const overlapW = Math.min(lineA.x + lineA.w, lineB.x + lineB.w) - Math.max(lineA.x, lineB.x);
          const overlapH = Math.min(lineA.y + lineA.h, lineB.y + lineB.h) - Math.max(lineA.y, lineB.y);
          // Two pixels in both directions: a sub-pixel touch is antialiasing, not a print.
          if (overlapW <= 2 || overlapH <= 2) continue;
          const key = `${a.key}|${b.key}|${Math.round(overlapW)}x${Math.round(overlapH)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          overlaps.push({
            first: `${a.selector} "${a.text.slice(0, 20)}"`,
            second: `${b.selector} "${b.text.slice(0, 20)}"`,
            overlapW: Math.round(overlapW),
            overlapH: Math.round(overlapH),
          });
        }
      }
    }
  }

  /* touch targets ------------------------------------------------------- */
  // WCAG 2.5.8: 24×24, with two exemptions: a target inline in a sentence, and an
  // undersized target whose 24px circle reaches no other target. An exempt target stays in
  // the pool: a circle still meets it. A native control under 24px is reported as a warning
  // to confirm, because the browser may have set a size the author never changed.
  const TARGET_SIZE = 24;
  const INLINE_LEVEL = new Set(["inline", "inline-block", "inline-flex", "inline-grid"]);
  const NATIVE_CONTROLS = new Set(["BUTTON", "INPUT", "SELECT", "TEXTAREA"]);

  /** Inline-level, with the block that carries it saying something around it. A control in
   *  a row of controls shares no text with its neighbours and is not in a sentence. */
  const isInSentence = (element: Element): boolean => {
    if (!INLINE_LEVEL.has(styleOf(element).display)) return false;
    let container = element.parentElement;
    while (container && INLINE_LEVEL.has(styleOf(container).display)) container = container.parentElement;
    if (!container) return false;
    return [...container.childNodes].some((node) => node.nodeType === 3 && (node.textContent ?? "").trim().length > 1);
  };

  interface TargetRow {
    readonly selector: string;
    readonly text: string;
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
    /** Exempt from being reported, but still a target the spacing test must clear. */
    readonly exempt: boolean;
    /** A native control, whose size the browser may have set: reported as a warning. */
    readonly native: boolean;
  }

  const targets: TargetRow[] = [];
  const controls = "a[href],button,summary,[role=button],input,select,textarea,label[for]";
  for (const element of document.querySelectorAll(controls)) {
    if (!isShown(element)) continue;
    const box = element.getBoundingClientRect();
    let left = box.left + scrollX;
    let top = box.top + scrollY;
    let width = box.width;
    let height = box.height;
    let stretched = false;
    // A stretched link owns its positioned ancestor: the ::after covers the card, so
    // the finger target is the card even though the anchor itself is one line of text.
    for (const pseudo of ["::after", "::before"]) {
      const style = getComputedStyle(element, pseudo);
      if (style.content === "none" || style.position !== "absolute") continue;
      if (Number.parseFloat(style.top) !== 0 || Number.parseFloat(style.left) !== 0) continue;
      let ancestor = element.parentElement;
      while (ancestor && styleOf(ancestor).position === "static") ancestor = ancestor.parentElement;
      if (!ancestor) continue;
      stretched = true;
      const ancestorBox = ancestor.getBoundingClientRect();
      if (ancestorBox.width >= width && ancestorBox.height >= height) {
        left = ancestorBox.left + scrollX;
        top = ancestorBox.top + scrollY;
        width = ancestorBox.width;
        height = ancestorBox.height;
      }
    }
    const exempt = !stretched && isInSentence(element);
    targets.push({
      selector: labelOf(element),
      text: (element.textContent ?? "").trim().slice(0, 32),
      left,
      top,
      width,
      height,
      exempt,
      native: NATIVE_CONTROLS.has(element.tagName),
    });
  }

  /** The spacing exemption, from the target's own 24px circle: it must reach no other
   *  target's box and no other undersized target's circle. */
  const hasRoom = (target: TargetRow, other: TargetRow): boolean => {
    const centreX = target.left + target.width / 2;
    const centreY = target.top + target.height / 2;
    if (other.width < TARGET_SIZE || other.height < TARGET_SIZE) {
      const otherX = other.left + other.width / 2;
      const otherY = other.top + other.height / 2;
      if (Math.hypot(centreX - otherX, centreY - otherY) < TARGET_SIZE) return false;
    }
    const nearestX = Math.min(Math.max(centreX, other.left), other.left + other.width);
    const nearestY = Math.min(Math.max(centreY, other.top), other.top + other.height);
    return Math.hypot(centreX - nearestX, centreY - nearestY) >= TARGET_SIZE / 2;
  };

  const smallTargets: SmallTargetRow[] = [];
  for (const target of targets) {
    if (target.exempt) continue;
    if (target.width >= TARGET_SIZE && target.height >= TARGET_SIZE) continue;
    if (targets.every((other) => other === target || hasRoom(target, other))) continue;
    smallTargets.push({
      selector: target.selector,
      text: target.text,
      w: Math.round(target.width * 10) / 10,
      h: Math.round(target.height * 10) / 10,
      native: target.native,
    });
  }

  /* alignment ----------------------------------------------------------- */
  // The first thing a container paints, measured from its own top edge. When like
  // containers sit in one row, those numbers have to agree or the row reads ragged.
  const firstInkTop = (element: Element, top: number): number | null => {
    let least = Number.POSITIVE_INFINITY;
    const consider = (node: Element): void => {
      const style = getComputedStyle(node);
      if (style.userSelect === "none" || style.pointerEvents === "none") return;
      for (const line of linesOf(node)) least = Math.min(least, line.y);
      if (/^(IMG|SVG|VIDEO|CANVAS|PICTURE)$/.test(node.tagName)) {
        least = Math.min(least, node.getBoundingClientRect().top + scrollY);
      }
    };
    if (!isDecorative(element)) consider(element);
    for (const run of element.querySelectorAll("*")) {
      if (isDecorative(run) || !isShown(run)) continue;
      consider(run);
    }
    return least === Number.POSITIVE_INFINITY ? null : least - top;
  };

  const signature = (element: Element): string =>
    `${element.tagName}|${typeof element.className === "string" ? element.className.trim().split(/\s+/).sort().join(".") : ""}`;

  const misalignedRows: RowRow[] = [];
  for (const parent of walkedElements) {
    if (!isShown(parent)) continue;
    const children = [...parent.children].filter(isShown);
    if (children.length < 2) continue;
    const groups = new Map<string, Element[]>();
    for (const child of children) {
      const key = signature(child);
      const group = groups.get(key) ?? [];
      group.push(child);
      groups.set(key, group);
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const framed: { element: Element; ink: number; box: DOMRect }[] = [];
      for (const child of group) {
        const style = getComputedStyle(child);
        if (Number.parseFloat(style.paddingTop) < 8 || Number.parseFloat(style.paddingLeft) < 8) continue;
        const box = child.getBoundingClientRect();
        if (box.width < 120 || box.height < 60) continue;
        if (Number.parseFloat(style.borderTopWidth) === 0 && style.backgroundColor === "rgba(0, 0, 0, 0)") continue;
        const ink = firstInkTop(child, box.top + scrollY);
        if (ink === null) continue;
        framed.push({ element: child, ink, box });
      }
      if (framed.length < 2) continue;
      // A row is the set of members whose boxes overlap vertically; a wrapped grid has
      // several of them, and a stacked pair has one per row. Each row is compared alone.
      const rows: { element: Element; ink: number; box: DOMRect }[][] = [];
      for (const member of framed) {
        const row = rows.find((candidate) =>
          candidate.some((other) => member.box.top < other.box.bottom && other.box.top < member.box.bottom),
        );
        if (row === undefined) rows.push([member]);
        else row.push(member);
      }
      for (const row of rows) {
        if (row.length < 2) continue;
        let least = row[0];
        let most = row[0];
        for (const member of row) {
          if (!least || member.ink < least.ink) least = member;
          if (!most || member.ink > most.ink) most = member;
        }
        if (!least || !most) continue;
        const spread = Math.round((most.ink - least.ink) * 10) / 10;
        if (spread <= 1) continue;
        misalignedRows.push({
          parent: labelOf(parent),
          least: labelOf(least.element),
          most: labelOf(most.element),
          leastInk: Math.round(least.ink * 10) / 10,
          mostInk: Math.round(most.ink * 10) / 10,
          spread,
        });
      }
    }
  }

  /* clipped under overflow ------------------------------------------------- */
  // A box that hides its own horizontal overflow and then overflows clips its text, and
  // the page never scrolls sideways, so the 320px check alone would call it clean. An
  // ellipsis is the deliberate version of the same thing and is left alone. Vertical
  // overflow is not measured: a box that crops a picture on purpose is far more common
  // than one that crops a line of text, and a finding nobody trusts is worse than none.
  const clipped: ClippedRow[] = [];
  for (const element of walkedElements) {
    const style = getComputedStyle(element);
    if (style.overflowX !== "hidden" && style.overflowX !== "clip") continue;
    if (!isShown(element) || isDecorative(element)) continue;
    if (style.textOverflow === "ellipsis") continue;
    const hidden = element.scrollWidth - element.clientWidth;
    if (hidden > 1) clipped.push({ selector: labelOf(element), hidden, visible: element.clientWidth });
  }

  /* painted colours ------------------------------------------------------ */
  // Only when a tokens file is configured: the palette the page paints, as the browser
  // resolved it, so a colour outside the tokens can be named exactly. Hidden and
  // visually-hidden subtrees are not paint, an element's own aria-hidden skips it, and an
  // unpainted border is not a colour the page paints.
  const colours: PaintedColour[] = [];
  if (settings.colours) {
    const seen = new Set<string>();
    const keep = (value: string): void => {
      const colour = readColour(value);
      if (colour.alpha <= 0) return;
      const hex = hexOf(colour);
      const key = `${hex}@${colour.alpha}`;
      if (seen.has(key)) return;
      seen.add(key);
      colours.push({ hex, alpha: colour.alpha });
    };
    for (const element of walkedElements) {
      if (element.getAttribute("aria-hidden") === "true" || !isShown(element)) continue;
      const style = styleOf(element);
      keep(style.color);
      keep(style.backgroundColor);
      const sides = ["top", "right", "bottom", "left"] as const;
      for (const side of sides) {
        const width = Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) || 0;
        const borderStyle = style.getPropertyValue(`border-${side}-style`);
        if (width <= 0 || borderStyle === "none" || borderStyle === "hidden") continue;
        keep(style.getPropertyValue(`border-${side}-color`));
      }
    }
  }

  /* links and anchors ----------------------------------------------------- */
  // Only what the browser itself resolved: a fragment is checked against this page,
  // and the caller checks a page link against the pages it was asked to measure.
  const links: LinkRow[] = [];
  for (const element of document.querySelectorAll("a[href], area[href]")) {
    if (element.getAttribute("aria-hidden") === "true" || !isRendered(element)) continue;
    links.push({
      selector: labelOf(element),
      href: element.getAttribute("href") ?? "",
      url: (element as HTMLAnchorElement | HTMLAreaElement).href,
    });
  }
  const ids: string[] = [];
  for (const element of document.querySelectorAll("[id]")) if (element.id !== "") ids.push(element.id);
  for (const anchor of document.querySelectorAll("a[name]")) {
    const name = anchor.getAttribute("name") ?? "";
    if (name !== "") ids.push(name);
  }

  return {
    url: location.href,
    viewportWidth,
    scrollWidth: documentElement.scrollWidth,
    runs,
    unmeasuredRuns,
    overlaps,
    smallTargets,
    misalignedRows,
    clipped,
    links,
    ids,
    colours,
  };
};

/** What the orchestrator hands to `page.evaluate`. */
export const collectLayout = COLLECT;
