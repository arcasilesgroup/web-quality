// The measurement pass, as one function that runs inside the page.
//
// Everything a stylesheet declares is a claim; this returns what the browser actually
// laid out and painted. It is written to be shipped over the wire to a page, so it takes
// one plain argument and closes over nothing — no imports, no module constants.
//
// The browser only measures here. Thresholds that the standard fixes (WCAG 2.5.8's 24px)
// are applied in the page because they need the same numbers the measurement does; the
// wording of a finding is put together outside, where it is testable without a browser.

// `import type` is erased: the function shipped to the page still closes over nothing.
import type { DesignException, DesignRule } from "./types.ts";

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
  /** Which scroller bands this run for contrast: the window, the chosen page-level inner
   *  scroller, or none when a nested or non-chosen vertical scroll container owns it. */
  readonly contrastBand: "window" | "inner" | "none";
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

/** A capitals finding: capitals on styled text, typed all-capitals, or a zero-padded 01 number. */
export interface CapitalsRow {
  readonly rule: "capitals";
  readonly selector: string;
  readonly kind: "styled" | "typed" | "number";
  readonly text: string;
}

export interface LabelOverHeadingRow {
  readonly rule: "capitals";
  readonly selector: string;
  readonly kind: "label";
  readonly text: string;
  readonly heading: string;
}

export interface SeparatorRow {
  readonly rule: "separators";
  readonly selector: string;
  readonly text: string;
  readonly separator: string;
}

export interface NestedBordersRow {
  readonly rule: "nested-borders";
  readonly selector: string;
  /** The bordered ancestor box, described so a reader can find it. */
  readonly outer: string;
}

export interface SideStripeRow {
  readonly rule: "side-stripe";
  readonly selector: string;
  readonly side: "left" | "right";
}

export interface DecorationRow {
  readonly rule: "decoration";
  readonly selector: string;
  /** Motion that shows a live state is reported apart from decoration. */
  readonly kind: "gradient" | "glow" | "motion-decoration" | "motion-live";
  readonly detail: string;
}

export interface HeadingSpacingRow {
  readonly rule: "heading-spacing";
  readonly selector: string;
  readonly text: string;
  readonly above: number;
  readonly below: number;
}

export interface ControlHeightsRow {
  readonly rule: "control-heights";
  readonly selector: string;
  readonly heights: readonly number[];
  readonly labels: readonly string[];
}

export interface SelectionWeightRow {
  readonly rule: "selection-weight";
  readonly selector: string;
  readonly text: string;
  readonly resting: number;
  readonly selected: number;
}

export interface FilledButtonsRow {
  readonly rule: "filled-buttons";
  readonly selector: string;
  readonly count: number;
  readonly labels: readonly string[];
}

/** One observation of the opt-in design pass: what was seen, never whether it is good. */
export type DesignRow =
  | CapitalsRow
  | LabelOverHeadingRow
  | SeparatorRow
  | NestedBordersRow
  | SideStripeRow
  | DecorationRow
  | HeadingSpacingRow
  | ControlHeightsRow
  | SelectionWeightRow
  | FilledButtonsRow;

/** The design pass's settings, sent to the page only when the pass is on. */
export interface DesignSettings {
  /** Allowed places from web-floor.config: the check and the selector; the reason stays on the config record. */
  readonly exceptions: readonly DesignException[];
}

/** The page's scrolling container: the window, or a page-level inner scroller. */
export interface ScrollBox {
  readonly inner: boolean;
  /** Document Y where the scroller's own visible content starts. */
  readonly contentTop: number;
  /** Height of one capture band inside the scroller. */
  readonly bandHeight: number;
  /** Height of the scroller's whole scrollable content. */
  readonly scrollHeight: number;
}

export interface LayoutData {
  readonly url: string;
  readonly viewportWidth: number;
  readonly scrollWidth: number;
  /** The scroller the contrast pass bands and scrolls. */
  readonly scroller: ScrollBox;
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
  /** What the design pass saw, or empty when the pass is off. */
  readonly design: readonly DesignRow[];
}

export interface CollectSettings {
  /** Whether to gather the page's own palette for the token check. */
  readonly colours: boolean;
  /** The most runs of text to store: what the pairwise overlap scan pays for, bounded. */
  readonly maxTextRuns: number;
  /** Resolve the page-level scroller only, returning empty measurements. */
  readonly selectionOnly?: boolean;
  /** The opt-in design pass's exceptions, or absent/null when the pass is off. */
  readonly design?: DesignSettings | null;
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
      // Legacy `clip` only applies to absolutely positioned boxes; a static box declaring
      // `clip: rect(0 0 0 0)` is still painted.
      const positioned = style.position === "absolute" || style.position === "fixed";
      const clipsShape = style.clipPath !== "none" || (positioned && style.clip !== "auto");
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

  /* clipping ------------------------------------------------------------ */
  // A box that hides its overflow or draws a clip-path hides what its descendants paint
  // outside the shape. The walk stops at the element's containing block: an absolutely
  // positioned box inside a non-positioned overflow box paints outside it, and a fixed box
  // escapes every ancestor unless one establishes its containing block.
  interface Extent {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
  }
  const extentOf = (rect: DOMRect): Extent => ({
    left: rect.left + scrollX,
    top: rect.top + scrollY,
    right: rect.right + scrollX,
    bottom: rect.bottom + scrollY,
  });
  const intersect = (first: Extent, second: Extent): Extent => ({
    left: Math.max(first.left, second.left),
    top: Math.max(first.top, second.top),
    right: Math.min(first.right, second.right),
    bottom: Math.min(first.bottom, second.bottom),
  });
  const isEmptyExtent = (extent: Extent): boolean => extent.right - extent.left <= 1 || extent.bottom - extent.top <= 1;

  /** Lengths and percentages as the browser resolved them; an unrecognised token is null. */
  const parseLength = (token: string, basis: number): number | null => {
    const text = token.trim();
    if (text === "") return null;
    if (text.endsWith("%")) {
      const number = Number.parseFloat(text);
      return Number.isFinite(number) ? (number / 100) * basis : null;
    }
    const number = Number.parseFloat(text);
    return Number.isFinite(number) ? number : null;
  };

  /** Legacy `clip: rect(t, r, b, l)` clips only positioned boxes. */
  const legacyClip = (element: Element, extent: Extent, box: Extent): Extent => {
    const style = styleOf(element);
    if (style.position !== "absolute" && style.position !== "fixed") return extent;
    const clip = style.clip.trim();
    if (clip === "" || clip === "auto") return extent;
    const match = /^rect\(([^)]+)\)$/.exec(clip);
    if (!match?.[1]) return extent;
    const parts = match[1].split(/[\s,]+/).filter(Boolean);
    if (parts.length !== 4) return extent;
    const width = box.right - box.left;
    const height = box.bottom - box.top;
    const edge = (token: string | undefined, basis: number, auto: number): number | null => {
      if (token === undefined) return null;
      if (token === "auto") return auto;
      return parseLength(token, basis);
    };
    const top = edge(parts[0], height, 0);
    const right = edge(parts[1], width, width);
    const bottom = edge(parts[2], height, height);
    const left = edge(parts[3], width, 0);
    if (top === null || right === null || bottom === null || left === null) return extent;
    return intersect(extent, { left: box.left + left, top: box.top + top, right: box.left + right, bottom: box.top + bottom });
  };

  /** One axis of a `<position>` inside `at ...`: a keyword or a resolved length. */
  const positionLength = (token: string | undefined, basis: number, near: string, far: string): number | null => {
    if (token === undefined) return basis / 2;
    if (token === near) return 0;
    if (token === far) return basis;
    if (token === "center") return basis / 2;
    return parseLength(token, basis);
  };

  const parseShapePosition = (tokens: readonly string[], width: number, height: number): { readonly x: number; readonly y: number } => {
    if (tokens.length === 0) return { x: width / 2, y: height / 2 };
    const first = tokens[0] ?? "center";
    if (tokens.length === 1) {
      if (first === "top") return { x: width / 2, y: 0 };
      if (first === "bottom") return { x: width / 2, y: height };
      if (first === "left") return { x: 0, y: height / 2 };
      if (first === "right") return { x: width, y: height / 2 };
      return { x: positionLength(first, width, "left", "right") ?? width / 2, y: height / 2 };
    }
    const second = tokens[1] ?? "center";
    const verticalFirst = first === "top" || first === "bottom";
    const horizontalSecond = second === "left" || second === "right";
    const xToken = verticalFirst && horizontalSecond ? second : first;
    const yToken = verticalFirst && horizontalSecond ? first : second;
    return {
      x: positionLength(xToken, width, "left", "right") ?? width / 2,
      y: positionLength(yToken, height, "top", "bottom") ?? height / 2,
    };
  };

  /** A circle/ellipse radius token: closest-side and farthest-side are measured from the centre. */
  const shapeRadius = (token: string | undefined, basis: number, near: number, far: number): number | null => {
    if (token === undefined || token === "closest-side") return near;
    if (token === "farthest-side") return far;
    return parseLength(token, basis);
  };

  /** The element's own legacy clip and clip-path, applied to an extent in document space. */
  const applyClipPath = (element: Element, extent: Extent, box: Extent): Extent => {
    let out = legacyClip(element, extent, box);
    if (isEmptyExtent(out)) return out;
    const clipPath = styleOf(element).clipPath.trim();
    const open = clipPath.indexOf("(");
    if (clipPath === "" || clipPath === "none" || open < 0) return out;
    const name = clipPath.slice(0, open).trim().toLowerCase();
    const inner = clipPath.slice(open + 1, clipPath.lastIndexOf(")")).trim();
    const width = box.right - box.left;
    const height = box.bottom - box.top;
    if (name === "inset") {
      const withoutRound = inner.replace(/\bround\b[\s\S]*$/, "").trim();
      const raw = withoutRound.split(/\s+/).filter(Boolean);
      const topRaw = raw[0];
      const rightRaw = raw[1] ?? topRaw;
      const bottomRaw = raw[2] ?? topRaw;
      const leftRaw = raw[3] ?? rightRaw;
      if (topRaw === undefined || rightRaw === undefined || bottomRaw === undefined || leftRaw === undefined) return out;
      const top = parseLength(topRaw, height);
      const right = parseLength(rightRaw, width);
      const bottom = parseLength(bottomRaw, height);
      const left = parseLength(leftRaw, width);
      if (top === null || right === null || bottom === null || left === null) return out;
      return intersect(out, { left: box.left + left, top: box.top + top, right: box.right - right, bottom: box.bottom - bottom });
    }
    if (name === "circle" || name === "ellipse") {
      const [radiusPart = "", positionPart] = inner.split(/\bat\b/);
      const radii = radiusPart.trim().split(/\s+/).filter(Boolean);
      const centre = parseShapePosition((positionPart ?? "").trim().split(/\s+/).filter(Boolean), width, height);
      const centreX = box.left + centre.x;
      const centreY = box.top + centre.y;
      const nearX = Math.min(centre.x, width - centre.x);
      const farX = Math.max(centre.x, width - centre.x);
      const nearY = Math.min(centre.y, height - centre.y);
      const farY = Math.max(centre.y, height - centre.y);
      if (name === "circle") {
        const radius = shapeRadius(radii[0], Math.hypot(width, height) / Math.SQRT2, Math.min(nearX, nearY), Math.max(farX, farY));
        if (radius === null) return out;
        return intersect(out, {
          left: centreX - radius,
          top: centreY - radius,
          right: centreX + radius,
          bottom: centreY + radius,
        });
      }
      const radiusX = shapeRadius(radii[0], width, nearX, farX);
      const radiusY = shapeRadius(radii[1] ?? radii[0], height, nearY, farY);
      if (radiusX === null || radiusY === null) return out;
      return intersect(out, {
        left: centreX - radiusX,
        top: centreY - radiusY,
        right: centreX + radiusX,
        bottom: centreY + radiusY,
      });
    }
    if (name === "polygon") {
      const body = inner.replace(/^(nonzero|evenodd)\s*/, "");
      const points = body.split(",").map((point) => point.trim().split(/\s+/).filter(Boolean));
      let left = Number.POSITIVE_INFINITY;
      let top = Number.POSITIVE_INFINITY;
      let right = Number.NEGATIVE_INFINITY;
      let bottom = Number.NEGATIVE_INFINITY;
      for (const pair of points) {
        if (pair.length < 2) continue;
        const x = parseLength(pair[0] ?? "", width);
        const y = parseLength(pair[1] ?? "", height);
        if (x === null || y === null) continue;
        left = Math.min(left, box.left + x);
        top = Math.min(top, box.top + y);
        right = Math.max(right, box.left + x);
        bottom = Math.max(bottom, box.top + y);
      }
      if (Number.isFinite(left) && Number.isFinite(top) && Number.isFinite(right) && Number.isFinite(bottom)) {
        return intersect(out, { left, top, right, bottom });
      }
    }
    return out;
  };

  const rootPropagatesBodyOverflow = (): boolean => {
    const root = styleOf(documentElement);
    return root.overflowX === "visible" && root.overflowY === "visible";
  };

  /** Overflow that hides content rather than letting a reader scroll to it. */
  const clipsOverflow = (element: Element): { readonly x: boolean; readonly y: boolean } => {
    if (element === documentElement) return { x: false, y: false };
    if (element === document.body && rootPropagatesBodyOverflow()) return { x: false, y: false };
    const style = styleOf(element);
    const clips = (value: string): boolean => value === "hidden" || value === "clip";
    let x = clips(style.overflowX);
    let y = clips(style.overflowY);
    if (/\b(paint|content|strict)\b/.test(style.contain)) {
      x = true;
      y = true;
    }
    return { x, y };
  };

  const contentBox = (element: Element): Extent => {
    const rect = element.getBoundingClientRect();
    const width = element.clientWidth > 0 ? element.clientWidth : rect.width;
    const height = element.clientHeight > 0 ? element.clientHeight : rect.height;
    const left = rect.left + element.clientLeft;
    const top = rect.top + element.clientTop;
    return { left: left + scrollX, top: top + scrollY, right: left + width + scrollX, bottom: top + height + scrollY };
  };

  const clipToOverflow = (element: Element, extent: Extent): Extent => {
    const clip = clipsOverflow(element);
    if (!clip.x && !clip.y) return extent;
    const inner = contentBox(element);
    return {
      left: clip.x ? Math.max(extent.left, inner.left) : extent.left,
      right: clip.x ? Math.min(extent.right, inner.right) : extent.right,
      top: clip.y ? Math.max(extent.top, inner.top) : extent.top,
      bottom: clip.y ? Math.min(extent.bottom, inner.bottom) : extent.bottom,
    };
  };

  /** An ancestor that makes a fixed-position descendant position and clip against itself. */
  const establishesFixedContainingBlock = (element: Element): boolean => {
    const style = styleOf(element);
    if (style.transform !== "none" && style.transform !== "") return true;
    if (style.perspective !== "none" && style.perspective !== "") return true;
    if (style.filter !== "none" && style.filter !== "") return true;
    const backdrop = style.getPropertyValue("backdrop-filter");
    if (backdrop !== "" && backdrop !== "none") return true;
    if (/\b(paint|layout|strict|content)\b/.test(style.contain)) return true;
    return /\b(transform|perspective|filter|backdrop-filter|contain)\b/.test(style.willChange);
  };

  /** The element that is this positioned box's containing block, or null for the viewport. */
  const containingBlockOf = (element: Element): Element | null => {
    const position = styleOf(element).position;
    for (let node = element.parentElement; node; node = node.parentElement) {
      if (position === "fixed") {
        if (establishesFixedContainingBlock(node)) return node;
        continue;
      }
      if (styleOf(node).position !== "static" || establishesFixedContainingBlock(node)) return node;
    }
    return null;
  };

  let scrollerElement: Element | null = null;

  const scrollsVertically = (element: Element): boolean => {
    const overflow = styleOf(element).overflowY;
    if (overflow !== "auto" && overflow !== "scroll" && overflow !== "overlay") return false;
    return element.clientHeight > 0 && element.scrollHeight > element.clientHeight + 1;
  };

  /** Every ancestor whose clipping and scrolling reaches this element, nearest first. */
  const containingAncestors = (element: Element): Element[] => {
    const chain: Element[] = [];
    let current: Element | null = element;
    while (current !== null) {
      const position: string = styleOf(current).position;
      const node: Element | null = position === "absolute" || position === "fixed" ? containingBlockOf(current) : current.parentElement;
      if (node === null) break;
      chain.push(node);
      current = node;
    }
    return chain;
  };

  /** Clip an extent by every ancestor whose clipping actually reaches this element. */
  const clipByAncestors = (element: Element, extent: Extent, scroller: Element | null): Extent => {
    let out = extent;
    for (let node = element.parentElement; node; node = node.parentElement) {
      if (node === scroller) break;
      out = applyClipPath(node, out, extentOf(node.getBoundingClientRect()));
      if (isEmptyExtent(out)) return out;
    }
    for (const node of containingAncestors(element)) {
      out = clipToOverflow(node, out);
      if (isEmptyExtent(out)) return out;
      if (node === scroller) return out;
    }
    return out;
  };

  /** The part of an element's own content (its text lines) that is not clipped away. */
  const clipContent = (element: Element, extent: Extent, scroller: Element | null): Extent => {
    // The chosen page-level scroller's own clip-path/legacy clip moves with its viewport,
    // not with the content its scroll brings into view, so it is ignored for that content
    // just as clipByAncestors already ignores it for the scroller's descendants.
    let out = element === scroller ? extent : applyClipPath(element, extent, extentOf(element.getBoundingClientRect()));
    if (isEmptyExtent(out)) return out;
    out = clipToOverflow(element, out);
    if (isEmptyExtent(out)) return out;
    if (element === scroller) return out;
    return clipByAncestors(element, out, scroller);
  };

  /** The part of an element's own box (background and border) that is not clipped away. */
  const paintedExtent = (element: Element, extent: Extent, scroller: Element | null): Extent => {
    const out = applyClipPath(element, extent, extentOf(element.getBoundingClientRect()));
    if (isEmptyExtent(out)) return out;
    return clipByAncestors(element, out, scroller);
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
          const raw: Extent = {
            left: line.left + scrollX,
            top: line.top + scrollY,
            right: line.right + scrollX,
            bottom: line.bottom + scrollY,
          };
          const visible = clipContent(element, raw, scrollerElement);
          const width = visible.right - visible.left;
          const height = visible.bottom - visible.top;
          if (width > 1 && height > 1) {
            lines.push({ x: visible.left, y: visible.top, w: width, h: height, run: `${nodeIndex}:${lineIndex}` });
          }
        }
        lineIndex += 1;
      }
    });
    return lines;
  };

  const walkedElements: Element[] = [document.body, ...document.querySelectorAll("body *")];

  /* scrolling ------------------------------------------------------------ */
  const viewportHeight = window.innerHeight;
  const nestedInScroller = (element: Element): boolean => {
    for (let node = element.parentElement; node && node !== documentElement; node = node.parentElement) {
      if (scrollsVertically(node)) return true;
    }
    return false;
  };
  const anchoredToViewport = (element: Element): boolean => {
    const rect = element.getBoundingClientRect();
    if (rect.left < -0.5 || rect.top < -0.5 || rect.right > viewportWidth + 0.5 || rect.bottom > viewportHeight + 0.5) return false;
    const edges =
      (Math.abs(rect.left) <= 0.5 ? 1 : 0) +
      (Math.abs(rect.top) <= 0.5 ? 1 : 0) +
      (Math.abs(rect.right - viewportWidth) <= 0.5 ? 1 : 0) +
      (Math.abs(rect.bottom - viewportHeight) <= 0.5 ? 1 : 0);
    return edges >= 2;
  };
  const scrollingRoot = document.scrollingElement ?? documentElement;
  const windowScrolls = scrollingRoot.scrollHeight > scrollingRoot.clientHeight + 1;
  const windowState = window as unknown as { __webFloorScroller?: Element | null };
  if (!windowScrolls) {
    if (scrollsVertically(document.body)) {
      scrollerElement = document.body;
    } else {
      let largestArea = 0;
      for (const element of document.querySelectorAll("body *")) {
        if (!scrollsVertically(element) || nestedInScroller(element) || !anchoredToViewport(element)) continue;
        const rect = element.getBoundingClientRect();
        const area = rect.width * rect.height;
        if (scrollerElement === null || area > largestArea) {
          scrollerElement = element;
          largestArea = area;
        }
      }
    }
  }
  if (scrollerElement !== null) {
    if (scrollerElement instanceof HTMLElement) scrollerElement.style.setProperty("scroll-behavior", "auto", "important");
    scrollerElement.scrollTop = 0;
  }
  windowState.__webFloorScroller = scrollerElement;
  const scroller: ScrollBox =
    scrollerElement === null
      ? { inner: false, contentTop: 0, bandHeight: viewportHeight, scrollHeight: scrollingRoot.scrollHeight }
      : {
          inner: true,
          contentTop: scrollerElement.getBoundingClientRect().top + scrollY + scrollerElement.clientTop,
          bandHeight: Math.max(1, Math.min(viewportHeight, scrollerElement.clientHeight)),
          scrollHeight: scrollerElement.scrollHeight,
        };
  const nearestScrollContainer = (element: Element): Element | null => {
    if (scrollsVertically(element)) return element;
    for (const node of containingAncestors(element)) {
      if (scrollsVertically(node)) return node;
    }
    return null;
  };
  const contrastBandOf = (element: Element): RunRow["contrastBand"] => {
    const owner = nearestScrollContainer(element);
    if (owner === null) return "window";
    return owner === scrollerElement ? "inner" : "none";
  };
  if (settings.selectionOnly === true) {
    return {
      url: location.href,
      viewportWidth,
      scrollWidth: documentElement.scrollWidth,
      scroller,
      runs: [],
      unmeasuredRuns: 0,
      overlaps: [],
      smallTargets: [],
      misalignedRows: [],
      clipped: [],
      links: [],
      ids: [],
      colours: [],
      design: [],
    };
  }

  const runs: RunRow[] = [];
  const sources: Element[] = [];
  let unmeasuredRuns = 0;
  for (const element of walkedElements) {
    if (isDecorative(element) || !isShown(element) || !ownText(element)) continue;
    // A closed `<details>` hides its answer in the UA `::details-content` box, not an
    // element ancestor. Only text runs skip it: overlap and contrast measure painted text,
    // while the other checks measure the layout a closed details still lays out.
    if (!element.checkVisibility()) continue;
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
      contrastBand: contrastBandOf(element),
    });
    sources.push(element);
  }

  /* overlap ------------------------------------------------------------- */
  interface GlyphInk {
    readonly fontAscent: number;
    readonly fontDescent: number;
    readonly inkAscent: number;
    readonly inkDescent: number;
  }

  /**
   * The ink a character paints, from the font the element asks for. `getClientRects()`
   * returns the font box, and with a line height under 1 those boxes overlap even when the
   * glyphs do not; canvas returns the glyph bounds inside the font box.
   */
  const glyphInk = (style: CSSStyleDeclaration, display: string): GlyphInk | null => {
    if (!context || display.trim() === "") return null;
    const font = style.font !== "" ? style.font : `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    // An invalid canvas font shorthand is ignored silently and keeps the previous font.
    context.font = "1px serif";
    context.font = font;
    if (context.font === "1px serif") return null;
    const measured = context.measureText(display);
    const fontAscent = measured.fontBoundingBoxAscent;
    const fontDescent = measured.fontBoundingBoxDescent;
    const inkAscent = measured.actualBoundingBoxAscent;
    const inkDescent = measured.actualBoundingBoxDescent;
    if (![fontAscent, fontDescent, inkAscent, inkDescent].every((value) => Number.isFinite(value))) return null;
    if (fontAscent <= 0 || fontDescent < 0) return null;
    return {
      fontAscent,
      fontDescent,
      inkAscent: Math.max(0, Math.min(inkAscent, fontAscent)),
      inkDescent: Math.max(0, Math.min(inkDescent, fontDescent)),
    };
  };

  /** The character a grapheme renders as under the element's text transform. */
  const displayChar = (value: string, previous: string, transform: string): string => {
    if (transform === "uppercase") return value.toUpperCase();
    if (transform === "lowercase") return value.toLowerCase();
    if (transform === "capitalize" && (previous === "" || previous.trim() === "")) {
      return value.replace(/\p{L}/u, (letter) => letter.toUpperCase());
    }
    return value;
  };

  // Grapheme clusters keep an accented letter or a joined emoji whole for its ink.
  const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

  const uprightCache = new WeakMap<Element, boolean>();
  /**
   * Whether font metrics can be mapped onto this element's range rectangle: text must run
   * horizontally, upright, and outside SVG. Vertical or rotated text keeps its whole line
   * box for overlap, because trimming its font metrics along a sideways rectangle would
   * drop ink at the ends.
   */
  const isUprightHorizontal = (element: Element): boolean => {
    const cached = uprightCache.get(element);
    if (cached !== undefined) return cached;
    let upright = !(element instanceof SVGElement);
    if (upright) {
      const writingMode = styleOf(element).writingMode;
      if (writingMode !== "" && !writingMode.startsWith("horizontal")) upright = false;
    }
    for (let node: Element | null = upright ? element : null; node; node = node.parentElement) {
      const style = styleOf(node);
      const rotate = style.getPropertyValue("rotate").trim();
      const scale = style.getPropertyValue("scale").trim();
      if ((rotate !== "" && rotate !== "none") || scale.startsWith("-")) {
        upright = false;
        break;
      }
      const transform = style.transform.trim();
      if (transform === "" || transform === "none") continue;
      const match = /^matrix\(([^)]+)\)$/.exec(transform);
      const parts = match?.[1]?.split(",").map((part) => Number(part.trim()));
      const [a, b, c, d] = parts ?? [];
      if (
        a === undefined || b === undefined || c === undefined || d === undefined ||
        Math.abs(b) > 0.001 || Math.abs(c) > 0.001 || a <= 0 || d <= 0
      ) {
        upright = false;
        break;
      }
    }
    uprightCache.set(element, upright);
    return upright;
  };

  const charsCache = new Map<string, Extent[] | null>();

  const measureLineChars = (runIndex: number, line: LineRow): Extent[] | null => {
    const element = sources[runIndex];
    if (!element || !isUprightHorizontal(element)) return null;
    const match = /^(\d+):(\d+)$/.exec(line.run);
    const node = match?.[1] === undefined ? undefined : element.childNodes[Number(match[1])];
    const rawIndex = match?.[2] === undefined ? -1 : Number(match[2]);
    if (!node || node.nodeType !== 3 || rawIndex < 0) return null;
    const text = node.textContent ?? "";
    const style = styleOf(element);
    const range = document.createRange();
    range.selectNode(node);
    const rawLine = [...range.getClientRects()][rawIndex];
    if (!rawLine) return null;
    const lineDoc = extentOf(rawLine);
    const chars: Extent[] = [];
    let previous = "";
    for (const { segment, index } of segmenter.segment(text)) {
      const display = displayChar(segment, previous, style.textTransform);
      previous = segment;
      if (segment.trim() === "") continue;
      range.setStart(node, index);
      range.setEnd(node, index + segment.length);
      const rects = [...range.getClientRects()].filter((rect) =>
        Math.abs(rect.top - rawLine.top) <= 1 && rect.width > 0.5 && rect.height > 0.5,
      );
      if (rects.length === 0) continue;
      const ink = glyphInk(style, display);
      if (ink === null) return null;
      const scale = (lineDoc.bottom - lineDoc.top) / (ink.fontAscent + ink.fontDescent);
      const inkTop = lineDoc.top + (ink.fontAscent - ink.inkAscent) * scale;
      const inkBottom = lineDoc.bottom - (ink.fontDescent - ink.inkDescent) * scale;
      if (inkBottom - inkTop <= 1) continue;
      for (const rect of rects) {
        const box = extentOf(rect);
        const visible = clipContent(element, { left: box.left, top: inkTop, right: box.right, bottom: inkBottom }, scrollerElement);
        if (isEmptyExtent(visible)) continue;
        chars.push(visible);
      }
    }
    return chars;
  };

  const charsOfLine = (runIndex: number, line: LineRow): Extent[] | null => {
    const key = `${runIndex}\u0000${line.run}`;
    if (charsCache.has(key)) return charsCache.get(key) ?? null;
    const measured = measureLineChars(runIndex, line);
    charsCache.set(key, measured);
    return measured;
  };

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
          const boxW = Math.min(lineA.x + lineA.w, lineB.x + lineB.w) - Math.max(lineA.x, lineB.x);
          const boxH = Math.min(lineA.y + lineA.h, lineB.y + lineB.h) - Math.max(lineA.y, lineB.y);
          // Two pixels in both directions: a sub-pixel touch is antialiasing, not a print.
          if (boxW <= 2 || boxH <= 2) continue;
          const charsA = charsOfLine(first, lineA);
          const charsB = charsOfLine(second, lineB);
          if (charsA !== null && charsB !== null) {
            // Line boxes touching is not ink touching: require a pair of characters sharing
            // horizontal space whose ink also shares vertical space. The reported size is the
            // line-box intersection: it shows how much of the two lines collides.
            const meets = charsA.some((charA) =>
              charsB.some((charB) =>
                Math.min(charA.right, charB.right) - Math.max(charA.left, charB.left) > 2 &&
                Math.min(charA.bottom, charB.bottom) - Math.max(charA.top, charB.top) > 2,
              ),
            );
            if (!meets) continue;
          }
          const key = `${a.key}|${b.key}|${Math.round(boxW)}x${Math.round(boxH)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          overlaps.push({
            first: `${a.selector} "${a.text.slice(0, 20)}"`,
            second: `${b.selector} "${b.text.slice(0, 20)}"`,
            overlapW: Math.round(boxW),
            overlapH: Math.round(boxH),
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
  // resolved it, so a colour outside the tokens can be named exactly. Hidden, clipped and
  // visually-hidden subtrees are not paint, an element's own aria-hidden skips it, an
  // unpainted border is not a colour the page paints, and a colour the browser drew for an
  // unstyled element is the browser's palette rather than the page's.
  const colours: PaintedColour[] = [];
  if (settings.colours) {
    interface UserAgentDefault {
      readonly color: string;
      readonly backgroundColor: string;
      readonly borderColors: readonly [string, string, string, string];
      readonly borderWidths: readonly [number, number, number, number];
      readonly borderStyles: readonly [string, string, string, string];
    }
    // Elements the browser paints itself when the page leaves them alone. The baseline is
    // measured in an empty iframe with no page stylesheet, mirroring the element's state
    // attributes and used colour scheme so the same user-agent rules apply.
    const UA_PAINTED = new Set(["INPUT", "TEXTAREA", "SELECT", "OPTION", "OPTGROUP", "BUTTON", "FIELDSET", "HR", "DIALOG", "MARK"]);
    const defaultCache = new Map<string, UserAgentDefault | null>();
    let probeFrame: HTMLIFrameElement | null = null;
    let probeDocument: Document | null = null;
    let probeWindow: Window | null = null;
    const userAgentDefault = (element: Element, style: CSSStyleDeclaration): UserAgentDefault | null => {
      const tag = element.tagName;
      if (!UA_PAINTED.has(tag)) return null;
      const type = tag === "INPUT" ? (element.getAttribute("type") ?? "text").toLowerCase() : "";
      // `:disabled` inherits from a disabled fieldset, which the attribute alone misses.
      const disabled = element.matches(":disabled");
      const readOnly = (tag === "INPUT" || tag === "TEXTAREA") && element.hasAttribute("readonly");
      const multiple = tag === "SELECT" && element.hasAttribute("multiple");
      const size = tag === "SELECT" ? (element.getAttribute("size") ?? "") : "";
      const open = tag === "DIALOG" && element.hasAttribute("open");
      const colorScheme = style.getPropertyValue("color-scheme") || "normal";
      const key = [tag, type, disabled ? "disabled" : "", readOnly ? "readonly" : "", multiple ? "multiple" : "", size, open ? "open" : "", colorScheme].join("|");
      if (defaultCache.has(key)) return defaultCache.get(key) ?? null;
      if (!probeDocument) {
        probeFrame = document.createElement("iframe");
        probeFrame.setAttribute("aria-hidden", "true");
        probeFrame.style.cssText = "position:absolute;left:-99999px;top:0;width:1px;height:1px;border:0;visibility:hidden";
        documentElement.append(probeFrame);
        probeDocument = probeFrame.contentDocument;
        probeWindow = probeFrame.contentWindow;
        if (probeDocument) {
          probeDocument.open();
          probeDocument.write("<!doctype html><html><body></body></html>");
          probeDocument.close();
        }
      }
      if (!probeDocument || !probeWindow) {
        defaultCache.set(key, null);
        return null;
      }
      probeDocument.documentElement.style.setProperty("color-scheme", colorScheme);
      const probe = probeDocument.createElement(tag);
      if (tag === "INPUT" && type !== "") probe.setAttribute("type", type);
      if (disabled) probe.setAttribute("disabled", "");
      if (readOnly) probe.setAttribute("readonly", "");
      if (multiple) probe.setAttribute("multiple", "");
      if (size !== "") probe.setAttribute("size", size);
      if (open) probe.setAttribute("open", "");
      probeDocument.body.append(probe);
      const computed = probeWindow.getComputedStyle(probe);
      const value: UserAgentDefault = {
        color: computed.color,
        backgroundColor: computed.backgroundColor,
        borderColors: [computed.borderTopColor, computed.borderRightColor, computed.borderBottomColor, computed.borderLeftColor],
        borderWidths: [
          Number.parseFloat(computed.borderTopWidth) || 0,
          Number.parseFloat(computed.borderRightWidth) || 0,
          Number.parseFloat(computed.borderBottomWidth) || 0,
          Number.parseFloat(computed.borderLeftWidth) || 0,
        ],
        borderStyles: [computed.borderTopStyle, computed.borderRightStyle, computed.borderBottomStyle, computed.borderLeftStyle],
      };
      probe.remove();
      defaultCache.set(key, value);
      return value;
    };
    const sameColour = (first: string, second: string): boolean => {
      const a = toRgba(first);
      const b = toRgba(second);
      return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
    };
    const borderIsUserAgentDefault = (defaults: UserAgentDefault, side: string, index: number, style: CSSStyleDeclaration): boolean => {
      const width = Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) || 0;
      const borderStyle = style.getPropertyValue(`border-${side}-style`);
      const color = style.getPropertyValue(`border-${side}-color`);
      return (
        Math.abs((defaults.borderWidths[index] ?? 0) - width) < 0.01 &&
        (defaults.borderStyles[index] ?? "") === borderStyle &&
        sameColour(defaults.borderColors[index] ?? "transparent", color)
      );
    };
    const seenColours = new Set<string>();
    const keep = (value: string): void => {
      const colour = readColour(value);
      if (colour.alpha <= 0) return;
      const hex = hexOf(colour);
      const key = `${hex}@${colour.alpha}`;
      if (seenColours.has(key)) return;
      seenColours.add(key);
      colours.push({ hex, alpha: colour.alpha });
    };
    const sides = ["top", "right", "bottom", "left"] as const;
    for (const element of walkedElements) {
      if (element.getAttribute("aria-hidden") === "true" || !isShown(element)) continue;
      if (isEmptyExtent(paintedExtent(element, extentOf(element.getBoundingClientRect()), scrollerElement))) continue;
      const style = styleOf(element);
      const defaults = userAgentDefault(element, style);
      if (!defaults || !sameColour(defaults.color, style.color)) keep(style.color);
      if (!defaults || !sameColour(defaults.backgroundColor, style.backgroundColor)) keep(style.backgroundColor);
      for (const [index, side] of sides.entries()) {
        const width = Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) || 0;
        const borderStyle = style.getPropertyValue(`border-${side}-style`);
        if (width <= 0 || borderStyle === "none" || borderStyle === "hidden") continue;
        if (defaults && borderIsUserAgentDefault(defaults, side, index, style)) continue;
        keep(style.getPropertyValue(`border-${side}-color`));
      }
    }
    if (probeFrame) (probeFrame as HTMLIFrameElement).remove();
  }

  /* design pass ----------------------------------------------------------- */
  // The opt-in design pass: nine checks about what the page looks like. The page applies the
  // project's exceptions and reports what it saw; the wording is built outside, in rules.ts.
  const designRows: DesignRow[] = [];
  const designSettings = settings.design ?? null;
  if (designSettings !== null) {
    const exceptions = designSettings.exceptions;
    // An element parked out of the page (a skip link at top: -64px) shares no screen with anything.
    const shownElements = walkedElements.filter((element) => {
      if (!isShown(element)) return false;
      const box = element.getBoundingClientRect();
      return box.right + window.scrollX > 0 && box.bottom + window.scrollY > 0;
    });
    const visibleElements = shownElements.filter((element) => !isDecorative(element));
    const shownSet = new Set(shownElements);

    /* shared helpers ---------------------------------------------------- */
    const classTokensOf = (element: Element): string[] =>
      (typeof element.className === "string" ? element.className : element.getAttribute("class") ?? "")
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    const exempt = (rule: DesignRule, element: Element | null): boolean => {
      if (element === null) return false;
      for (const exception of exceptions) {
        if (exception.check !== rule) continue;
        if (element.closest(exception.place) !== null) return true;
      }
      return false;
    };
    const ownTextOf = (element: Element): string =>
      [...element.childNodes]
        .filter((node) => node.nodeType === 3)
        .map((node) => node.textContent ?? "")
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
    const inSvg = (element: Element): boolean => element.closest("svg") !== null;
    const inCode = (element: Element): boolean => element.closest("code, pre, kbd, samp") !== null;
    const inHeading = (element: Element): boolean => element.closest("h1, h2, h3, h4, h5, h6") !== null;
    const truncate = (value: string, limit: number): string => (value.length > limit ? `${value.slice(0, limit - 1)}…` : value);
    const chromaOf = (value: string): number => {
      const colour = readColour(value);
      return Math.max(colour.r, colour.g, colour.b) - Math.min(colour.r, colour.g, colour.b);
    };
    const isVivid = (value: string): boolean => readColour(value).alpha > 0.1 && chromaOf(value) > 40;
    const luminanceOf = (value: string): number => {
      const { r, g, b } = readColour(value);
      const channel = (byte: number): number => {
        const fraction = byte / 255;
        return fraction <= 0.03928 ? fraction / 12.92 : ((fraction + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };
    const contrastAgainst = (fill: string, ground: string): number => {
      const first = luminanceOf(fill);
      const second = luminanceOf(ground);
      return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
    };
    const samePainted = (first: string, second: string): boolean => {
      const a = readColour(first);
      const b = readColour(second);
      return a.r === b.r && a.g === b.g && a.b === b.b && Math.round(a.alpha * 1000) === Math.round(b.alpha * 1000);
    };
    const borderSides = (element: Element): boolean[] => {
      const style = styleOf(element);
      return (["top", "right", "bottom", "left"] as const).map((side) => {
        const width = Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) || 0;
        const line = style.getPropertyValue(`border-${side}-style`);
        const colour = style.getPropertyValue(`border-${side}-color`);
        return width >= 0.5 && line !== "none" && line !== "hidden" && readColour(colour).alpha > 0.05;
      });
    };
    const fourBorders = (element: Element): boolean => borderSides(element).every(Boolean);
    const boxOf = (element: Element): DOMRect => element.getBoundingClientRect();
    const isControl = (element: Element): boolean =>
      element.matches("button, input, select, textarea, a, summary, label, [role=button], [role=tab], [role=checkbox], [role=radio], [role=switch]");
    const isKeycap = (element: Element): boolean =>
      element.closest("kbd") !== null || classTokensOf(element).some((token) => /(?:^|[-_])(kbd|keycap)$/i.test(token));
    const CHART_CLASS = /(?:^|[-_])(chart|charts|graph|graphs)(?:[-_]|$)/i;
    const isChartNamed = (element: Element): boolean =>
      element.matches("svg, canvas, [role='img'], [data-chart]") ||
      classTokensOf(element).some((token) => CHART_CLASS.test(token)) ||
      (element.tagName === "FIGURE" && element.querySelector("svg, canvas") !== null);
    const inChart = (element: Element): boolean => {
      for (let node: Element | null = element; node !== null; node = node.parentElement) {
        if (isChartNamed(node)) return true;
      }
      return false;
    };
    const hasMask = (style: CSSStyleDeclaration): boolean => {
      const image = style.getPropertyValue("mask-image");
      const webkit = style.getPropertyValue("-webkit-mask-image");
      return (image !== "" && image !== "none") || (webkit !== "" && webkit !== "none");
    };
    interface ShadowPart {
      readonly inset: boolean;
      readonly colour: string;
      readonly dx: number;
      readonly dy: number;
      readonly blur: number;
      readonly raw: string;
    }
    // Colour syntaxes kept as written by the browser: lab and lch included, as readColour reads them.
    const COLOUR_FUNCTION = "(?:rgba?|color|oklch|oklab|hsla?|lab|lch)\\([^)]*\\)";
    const shadowParts = (shadow: string): ShadowPart[] =>
      shadow === "none" || shadow === ""
        ? []
        : shadow.split(/,(?![^(]*\))/).map((part) => {
            const colour = new RegExp(COLOUR_FUNCTION, "i").exec(part)?.[0] ?? "";
            const lengths = colour === "" ? [] : (part.replace(colour, "").match(/-?[\d.]+px/g) ?? []).map(Number.parseFloat);
            return {
              inset: /\binset\b/.test(part),
              colour,
              dx: lengths[0] ?? 0,
              dy: lengths[1] ?? 0,
              blur: lengths[2] ?? 0,
              raw: part.trim(),
            };
          });
    const paintedPseudo = (style: CSSStyleDeclaration): boolean =>
      style.content !== "none" &&
      style.content !== "normal" &&
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      Number.parseFloat(style.opacity || "1") > 0.05;
    const photos = shownElements
      .filter((element) => /^(?:img|video|picture|canvas)$/i.test(element.tagName) || /url\(/i.test(styleOf(element).backgroundImage))
      .map((element) => boxOf(element));
    const photoAt = (box: DOMRect): boolean =>
      photos.some((photo) => {
        const w = Math.min(box.right, photo.right) - Math.max(box.left, photo.left);
        const h = Math.min(box.bottom, photo.bottom) - Math.max(box.top, photo.top);
        return w > 0 && h > 0 && w * h > 0.3 * box.width * box.height;
      });
    const gradientStops = (image: string): string[] =>
      [...image.matchAll(new RegExp(`${COLOUR_FUNCTION}|#[0-9a-f]{3,8}`, "gi"))].map((match) => match[0]);
    const distinctStops = (image: string): number => {
      const colours = new Set(
        gradientStops(image).map((stop) => {
          const colour = readColour(stop);
          return `${colour.r},${colour.g},${colour.b},${Math.round(colour.alpha * 1000)}`;
        }),
      );
      return colours.size;
    };
    const plainGradient = (image: string): boolean => /gradient\(/i.test(image) && !/url\(/i.test(image) && distinctStops(image) >= 2;
    // Only a see-through gradient is a veil over a photo: an opaque gradient stays decoration.
    const photoVeil = (image: string, box: DOMRect): boolean =>
      photoAt(box) && gradientStops(image).some((stop) => readColour(stop).alpha < 0.95);
    const inkElements = visibleElements
      .map((element) => {
        const own = ownTextOf(element);
        return {
          element,
          own,
          full: (element.textContent ?? "").trim(),
          box: boxOf(element),
          hasInk: own !== "" || /^(?:img|input|button|video)$/i.test(element.tagName),
        };
      })
      .filter((entry) => entry.hasInk);

    /* 1. capitals, zero-padded numbers and labels over headings -------- */
    // A word made of initials is not a style choice: ACID, CI/CD and HTTP are typed capitals.
    const acronymOnly = (value: string): boolean => {
      const tokens = value.split(/\s+/).filter((token) => /\p{L}/u.test(token));
      return (
        tokens.length > 0 &&
        tokens.every((token) => {
          const bare = token.replace(/[^\p{L}\p{N}]/gu, "");
          return bare.length >= 1 && bare.length <= 5 && bare === bare.toUpperCase() && bare !== bare.toLowerCase();
        })
      );
    };
    const typedControlLike = (element: Element, text: string): boolean => {
      if (
        element.closest(
          "button, label, th, summary, dt, legend, option, [role=button], [role=tab], [role=checkbox], [role=radio], [role=switch], [role=menuitem]",
        ) !== null
      ) {
        return true;
      }
      const anchor = element.closest("a");
      return anchor === element && ownTextOf(anchor) === text;
    };
    const labelRows = (): DesignRow[] => {
      const rows: DesignRow[] = [];
      for (const heading of visibleElements) {
        if (!/^h[1-3]$/i.test(heading.tagName) || inSvg(heading) || inCode(heading)) continue;
        const ownHeading = ownTextOf(heading);
        if (ownHeading === "") continue;
        const headingBox = boxOf(heading);
        const headingSize = Number.parseFloat(styleOf(heading).fontSize);
        const root = heading.closest("section, article, main, li, [role=dialog]") ?? document.body;
        const above = inkElements
          .filter((entry) => entry.own !== "" && entry.element !== heading && !heading.contains(entry.element) && !entry.element.contains(heading))
          .filter((entry) => root.contains(entry.element) && entry.element.closest("nav, button, a") === null)
          .filter(({ box }) => box.bottom <= headingBox.top + 4 && headingBox.top - box.bottom < 40 && Math.abs(box.left - headingBox.left) < 60)
          .filter((entry) => entry.full.length > 0 && entry.full.length <= 48 && Number.parseFloat(styleOf(entry.element).fontSize) <= headingSize * 0.6)
          .pop();
        if (above === undefined) continue;
        if (exempt("capitals", above.element) || exempt("capitals", heading)) continue;
        rows.push({
          rule: "capitals",
          selector: labelOf(above.element),
          kind: "label",
          text: truncate(above.full, 48),
          heading: truncate(ownHeading, 48),
        });
      }
      return rows;
    };
    const capitalRows = (): DesignRow[] => {
      const rows: DesignRow[] = [];
      for (const element of visibleElements) {
        if (inSvg(element) || inCode(element)) continue;
        const text = ownTextOf(element);
        if (text === "") continue;
        const upperStyle = styleOf(element).textTransform === "uppercase";
        const letters = text.replace(/[^\p{L}]/gu, "");
        if (upperStyle) {
          // Styled capitals are a choice whenever the author typed any lowercase letter.
          if (/\p{Ll}/u.test(text) && !exempt("capitals", element)) {
            rows.push({ rule: "capitals", selector: labelOf(element), kind: "styled", text: truncate(text, 48) });
          }
        } else if (letters.length >= 4 && letters === letters.toUpperCase() && letters !== letters.toLowerCase() && !acronymOnly(text)) {
          const words = text.split(/\s+/).filter((word) => /\p{L}/u.test(word));
          if ((words.length === 1 || typedControlLike(element, text)) && !exempt("capitals", element)) {
            rows.push({ rule: "capitals", selector: labelOf(element), kind: "typed", text: truncate(text, 48) });
          }
        }
        if (/^0\d[.)]?$/.test(text) && !exempt("capitals", element)) {
          rows.push({ rule: "capitals", selector: labelOf(element), kind: "number", text });
        }
      }
      rows.push(...labelRows());
      return rows;
    };

    /* 2. separator characters between words ---------------------------- */
    const separatorRows = (): DesignRow[] => {
      const rows: DesignRow[] = [];
      for (const element of visibleElements) {
        if (inSvg(element) || inCode(element)) continue;
        const own = ownTextOf(element);
        const separator = /[·|•]/.exec(own)?.[0];
        if (separator === undefined) continue;
        // A line built of links has its separators in this element's own text and its words in its
        // children; a separator inside a child element (a code command) is not between words, and
        // a comment node is markup the page never shows.
        const tested = [...element.childNodes]
          .filter((node) => node.nodeType === 3 || node.nodeType === 1)
          .map((node) => (node.nodeType === 3 ? (node.textContent ?? "") : (node.textContent ?? "").replace(/[·|•]/g, " ")))
          .join(" ")
          .replace(/\s+/g, " ")
          .trim();
        if (!/\S\s*[·|•]\s*\S/.test(tested) && !/^[·|•]$/.test(tested)) continue;
        if (inHeading(element)) {
          const parts = tested.split(/[·|•]/).map((part) => part.trim()).filter(Boolean);
          if (parts.length >= 2 && parts.every((part) => part.split(/\s+/).filter(Boolean).length >= 2)) continue;
        }
        if (exempt("separators", element)) continue;
        rows.push({ rule: "separators", selector: labelOf(element), text: truncate(tested, 64), separator });
      }
      return rows;
    };

    /* 3. a border inside a border -------------------------------------- */
    const nestedBorderRows = (): DesignRow[] => {
      const rows: DesignRow[] = [];
      const bordered = new Set<Element>(
        shownElements.filter(
          (element) =>
            element !== document.body &&
            element !== documentElement &&
            !inSvg(element) &&
            !isKeycap(element) &&
            !inCode(element) &&
            !inChart(element) &&
            !/^(?:td|th|tr|thead|tbody|tfoot)$/i.test(element.tagName) &&
            boxOf(element).height >= 16 &&
            fourBorders(element),
        ),
      );
      for (const element of bordered) {
        // A control's own face (a drawn checkbox inside its label) is not a border inside a border.
        if (isControl(element) || element.closest("button, label") !== null) continue;
        let outer: Element | null = element.parentElement;
        while (outer !== null && !bordered.has(outer)) outer = outer.parentElement;
        if (outer === null) continue;
        if (exempt("nested-borders", element)) continue;
        rows.push({ rule: "nested-borders", selector: labelOf(element), outer: describe(outer) });
      }
      return rows;
    };

    /* 4. a coloured stripe along one side of a row --------------------- */
    const sideStripeRows = (): DesignRow[] => {
      const rows: DesignRow[] = [];
      const stripeSides = new Map<Element, Set<string>>();
      const addStripe = (element: Element, side: "left" | "right"): void => {
        const seen = stripeSides.get(element) ?? new Set<string>();
        if (seen.has(side)) return;
        seen.add(side);
        stripeSides.set(element, seen);
        if (exempt("side-stripe", element)) return;
        rows.push({ rule: "side-stripe", selector: labelOf(element), side });
      };
      for (const element of shownElements) {
        if (inSvg(element) || inChart(element) || inCode(element)) continue;
        const box = boxOf(element);
        if (box.width <= 60 || box.height < 24) continue;
        const style = styleOf(element);
        const sides = borderSides(element);
        const leftWidth = Number.parseFloat(style.borderLeftWidth) || 0;
        const rightWidth = Number.parseFloat(style.borderRightWidth) || 0;
        if (sides[3] && leftWidth >= 2 && leftWidth > rightWidth && isVivid(style.borderLeftColor)) addStripe(element, "left");
        if (sides[1] && rightWidth >= 2 && rightWidth > leftWidth && isVivid(style.borderRightColor)) addStripe(element, "right");
        for (const pseudo of ["::before", "::after"] as const) {
          const pseudoStyle = getComputedStyle(element, pseudo);
          if (!paintedPseudo(pseudoStyle) || pseudoStyle.position !== "absolute") continue;
          const pseudoWidth = Number.parseFloat(pseudoStyle.width) || 0;
          const pseudoHeight = Number.parseFloat(pseudoStyle.height) || 0;
          if (pseudoWidth < 2 || pseudoWidth > 6 || pseudoHeight < box.height * 0.5) continue;
          if (!isVivid(pseudoStyle.backgroundColor)) continue;
          const left = Number.parseFloat(pseudoStyle.left);
          const right = Number.parseFloat(pseudoStyle.right);
          if (Number.isFinite(left) && left <= 2) addStripe(element, "left");
          else if (Number.isFinite(right) && right <= 2) addStripe(element, "right");
        }
        for (const part of shadowParts(style.boxShadow)) {
          if (!part.inset || part.colour === "" || !isVivid(part.colour)) continue;
          if (part.blur > 0 || Math.abs(part.dy) >= 1 || Math.abs(part.dx) < 2) continue;
          addStripe(element, part.dx > 0 ? "left" : "right");
        }
      }
      // A thin box pinned to a side of its row is the same stripe, drawn as a child.
      for (const element of shownElements) {
        if (inSvg(element) || inChart(element) || inCode(element)) continue;
        if (styleOf(element).position !== "absolute") continue;
        const parent = element.parentElement;
        if (parent === null || !shownSet.has(parent)) continue;
        const childBox = boxOf(element);
        const parentBox = boxOf(parent);
        if (parentBox.width <= 60 || parentBox.height < 24 || parentBox.height >= 400) continue;
        if (childBox.width < 2 || childBox.width > 6 || childBox.height < parentBox.height * 0.5) continue;
        if (ownTextOf(element) !== "" || !isVivid(styleOf(element).backgroundColor)) continue;
        if (exempt("side-stripe", element)) continue;
        if (Math.abs(childBox.left - parentBox.left) <= 2) addStripe(parent, "left");
        if (Math.abs(childBox.right - parentBox.right) <= 2) addStripe(parent, "right");
      }
      return rows;
    };

    /* 5. gradients, glows and endless motion (decorative part) --------- */
    const decorationRows = (): DesignRow[] => {
      const rows: DesignRow[] = [];
      for (const element of shownElements) {
        if (inSvg(element) || inCode(element) || inChart(element) || isKeycap(element)) continue;
        const style = styleOf(element);
        const box = boxOf(element);
        if (plainGradient(style.backgroundImage) && !element.matches("select") && !hasMask(style) && !photoVeil(style.backgroundImage, box) && !exempt("decoration", element)) {
          rows.push({ rule: "decoration", selector: labelOf(element), kind: "gradient", detail: truncate(style.backgroundImage, 80) });
        }
        for (const pseudo of ["::before", "::after"] as const) {
          const pseudoStyle = getComputedStyle(element, pseudo);
          if (!paintedPseudo(pseudoStyle) || hasMask(pseudoStyle)) continue;
          if (plainGradient(pseudoStyle.backgroundImage) && !photoVeil(pseudoStyle.backgroundImage, box) && !exempt("decoration", element)) {
            rows.push({ rule: "decoration", selector: labelOf(element), kind: "gradient", detail: truncate(`${pseudo} ${pseudoStyle.backgroundImage}`, 80) });
          }
        }
        for (const shadow of [style.boxShadow, style.textShadow]) {
          for (const part of shadowParts(shadow)) {
            if (part.colour === "" || !isVivid(part.colour)) continue;
            if (part.blur < 6 || Math.abs(part.dx) >= 1 || Math.abs(part.dy) >= 1) continue;
            if (exempt("decoration", element)) continue;
            rows.push({ rule: "decoration", selector: labelOf(element), kind: "glow", detail: truncate(part.raw, 80) });
          }
        }
      }
      return rows;
    };

    /* 6. a heading nearer the text above than its own ------------------ */
    const headingSpacingRows = (): DesignRow[] => {
      const rows: DesignRow[] = [];
      for (const heading of visibleElements) {
        if (!/^h[23]$/i.test(heading.tagName) || inSvg(heading) || inCode(heading)) continue;
        const ownHeading = ownTextOf(heading);
        if (ownHeading === "") continue;
        const headingBox = boxOf(heading);
        const root = heading.closest("section, article, main, [role=dialog]") ?? document.body;
        let before = Number.POSITIVE_INFINITY;
        let after = Number.POSITIVE_INFINITY;
        for (const entry of inkElements) {
          if (entry.element === heading || entry.element.contains(heading) || heading.contains(entry.element) || !root.contains(entry.element)) continue;
          if (entry.box.right <= headingBox.left || entry.box.left >= headingBox.right) continue;
          if (entry.box.bottom <= headingBox.top + 1) before = Math.min(before, headingBox.top - entry.box.bottom);
          if (entry.box.top >= headingBox.bottom - 1) after = Math.min(after, entry.box.top - headingBox.bottom);
        }
        if (!Number.isFinite(before) || !Number.isFinite(after) || after <= 8) continue;
        if (before >= after * 1.5 - 1) continue;
        if (exempt("heading-spacing", heading)) continue;
        rows.push({
          rule: "heading-spacing",
          selector: labelOf(heading),
          text: truncate(ownHeading, 40),
          above: Math.round(before),
          below: Math.round(after),
        });
      }
      return rows;
    };

    /* 7. unequal heights of neighbouring controls ---------------------- */
    const CONTROL_SURFACE = "button, a, input, select, textarea, [role=button], [role=tab]";
    const controlHeightRows = (): DesignRow[] => {
      const rows: DesignRow[] = [];
      for (const parent of visibleElements) {
        if (inSvg(parent) || inCode(parent)) continue;
        const kids = [...parent.children].filter(
          (child) => child.matches(CONTROL_SURFACE) && shownSet.has(child) && !exempt("control-heights", child),
        );
        if (kids.length < 2) continue;
        const surfaced = kids.filter((child) => {
          const style = styleOf(child);
          return readColour(style.backgroundColor).alpha > 0.02 || fourBorders(child);
        });
        if (surfaced.length < 2) continue;
        const first = surfaced[0];
        if (first === undefined) continue;
        const firstBox = boxOf(first);
        const row = surfaced.filter((child) => {
          const box = boxOf(child);
          return Math.abs((box.top + box.bottom) / 2 - (firstBox.top + firstBox.bottom) / 2) < 6;
        });
        if (row.length < 2) continue;
        const heights = row.map((child) => Math.round(boxOf(child).height * 10) / 10);
        if (Math.max(...heights) - Math.min(...heights) <= 1) continue;
        rows.push({
          rule: "control-heights",
          selector: labelOf(parent),
          heights,
          labels: row.map((child) => truncate((child.textContent ?? "").trim() || child.getAttribute("aria-label") || child.tagName.toLowerCase(), 24)),
        });
      }
      return rows;
    };

    /* 8. weight change on selection ------------------------------------ */
    const SELECTED =
      '[aria-selected="true"], [aria-current]:not([aria-current="false"]), [aria-pressed="true"], [aria-checked="true"], [data-state="active"], [data-state="selected"], [data-selected="true"], :checked';
    const selectionWeightRows = (): DesignRow[] => {
      const rows: DesignRow[] = [];
      const restingPeer = (element: Element): Element | undefined => {
        const unselected = (candidates: Element[]): Element | undefined =>
          candidates.find(
            (candidate) =>
              candidate !== element && candidate.tagName === element.tagName && isShown(candidate) && !candidate.matches(SELECTED),
          );
        const parent = element.parentElement;
        if (parent === null) return undefined;
        const direct = unselected([...parent.children]);
        if (direct !== undefined) return direct;
        for (const neighbour of [parent.previousElementSibling, parent.nextElementSibling]) {
          // Only an item beside its own kind (an li beside an li) holds the peer: a logo link
          // beside a menu has no unselected sibling.
          if (neighbour === null || neighbour.tagName !== parent.tagName) continue;
          const found = unselected([...neighbour.querySelectorAll(element.tagName)]);
          if (found !== undefined) return found;
        }
        return undefined;
      };
      for (const element of visibleElements) {
        if (inSvg(element) || inCode(element)) continue;
        if (!element.matches(SELECTED) || exempt("selection-weight", element)) continue;
        const sibling = restingPeer(element);
        if (sibling === undefined) continue;
        const resting = Number.parseInt(styleOf(sibling).fontWeight, 10) || 400;
        const chosen = Number.parseInt(styleOf(element).fontWeight, 10) || 400;
        if (resting === chosen) continue;
        rows.push({
          rule: "selection-weight",
          selector: labelOf(element),
          text: truncate(ownTextOf(element) || (element.textContent ?? "").trim(), 40),
          resting,
          selected: chosen,
        });
      }
      return rows;
    };

    /* 9. more than one filled button per screen ------------------------ */
    const FILLED_CONTROL = "button, a, [role=button], input[type=button], input[type=submit], input[type=reset]";
    interface FilledButton {
      readonly element: Element;
      readonly box: DOMRect;
      readonly text: string;
      readonly colour: string;
    }
    const groundOf = (element: Element): string => {
      for (let node: Element | null = element.parentElement; node !== null; node = node.parentElement) {
        const background = styleOf(node).backgroundColor;
        if (readColour(background).alpha > 0.9) return background;
      }
      return "rgb(255, 255, 255)";
    };
    const filledButtonRows = (): DesignRow[] => {
      const rows: DesignRow[] = [];
      const filled: FilledButton[] = [];
      for (const element of visibleElements) {
        if (!element.matches(FILLED_CONTROL) || inSvg(element) || inCode(element)) continue;
        if (inHeading(element) || element.querySelector("h1, h2, h3, h4, h5, h6") !== null) continue;
        const style = styleOf(element);
        if (Number.parseFloat(style.fontSize) >= 24) continue;
        const raw = (element.textContent ?? "").trim() || (element instanceof HTMLInputElement ? element.value.trim() : "");
        if (raw === "") continue;
        const background = style.backgroundColor;
        if (readColour(background).alpha <= 0.9) continue;
        const ground = groundOf(element);
        if (samePainted(background, ground)) continue;
        // A filled button is a primary one: a vivid fill, or one that stands out against its ground.
        if (!isVivid(background) && contrastAgainst(background, ground) < 3) continue;
        if (exempt("filled-buttons", element)) continue;
        const box = boxOf(element);
        if (box.height < 24 || box.height >= 90) continue;
        if (isEmptyExtent(paintedExtent(element, extentOf(box), scrollerElement))) continue;
        const colour = readColour(background);
        filled.push({
          element,
          box,
          text: truncate(raw, 24),
          colour: `${colour.r},${colour.g},${colour.b},${Math.round(colour.alpha * 1000)}`,
        });
      }
      const byColour = new Map<string, FilledButton[]>();
      for (const item of filled) {
        const group = byColour.get(item.colour) ?? [];
        group.push(item);
        byColour.set(item.colour, group);
      }
      for (const group of byColour.values()) {
        if (group.length < 2) continue;
        const sorted = [...group].sort((first, second) => first.box.top - second.box.top);
        let cluster: typeof sorted = [];
        let clusterTop = 0;
        let clusterBottom = 0;
        const flush = (): void => {
          const head = cluster[0];
          if (cluster.length > 1 && head !== undefined) {
            rows.push({
              rule: "filled-buttons",
              selector: labelOf(head.element),
              count: cluster.length,
              labels: cluster.map((item) => item.text),
            });
          }
          cluster = [];
        };
        for (const item of sorted) {
          if (cluster.length === 0) {
            cluster = [item];
            clusterTop = item.box.top;
            clusterBottom = item.box.bottom;
            continue;
          }
          const nextBottom = Math.max(clusterBottom, item.box.bottom);
          if (nextBottom - clusterTop <= viewportHeight) {
            cluster.push(item);
            clusterBottom = nextBottom;
          } else {
            flush();
            cluster = [item];
            clusterTop = item.box.top;
            clusterBottom = item.box.bottom;
          }
        }
        flush();
      }
      return rows;
    };

    designRows.push(
      ...capitalRows(),
      ...separatorRows(),
      ...nestedBorderRows(),
      ...sideStripeRows(),
      ...decorationRows(),
      ...headingSpacingRows(),
      ...controlHeightRows(),
      ...selectionWeightRows(),
      ...filledButtonRows(),
    );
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
    scroller,
    runs,
    unmeasuredRuns,
    overlaps,
    smallTargets,
    misalignedRows,
    clipped,
    links,
    ids,
    colours,
    design: designRows,
  };
};

/** What the orchestrator hands to `page.evaluate`. */
export const collectLayout = COLLECT;

/**
 * The motion half of the design pass, read under normal motion preferences: an endless
 * animation gated behind `prefers-reduced-motion: no-preference` is invisible under the
 * reduced preference the rest of the measurement uses, and still an endless animation.
 * An endless animation that shows a live state is reported apart from decoration.
 */
export const collectDesignMotion = (settings: DesignSettings): DesignRow[] => {
  const rows: DesignRow[] = [];
  const exceptions = settings.exceptions;
  const classTokensOf = (element: Element): string[] =>
    (typeof element.className === "string" ? element.className : element.getAttribute("class") ?? "")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
  const exempt = (element: Element): boolean => {
    for (const exception of exceptions) {
      if (exception.check !== "decoration") continue;
      if (element.closest(exception.place) !== null) return true;
    }
    return false;
  };
  const describeTarget = (element: Element): string => {
    const tag = element.tagName.toLowerCase();
    const tokens = classTokensOf(element).slice(0, 2);
    return tokens.length === 0 ? tag : `${tag}.${tokens.join(".")}`;
  };
  const motionLabel = (element: Element): string => {
    const parts = [describeTarget(element)];
    for (let node = element.parentElement; node && node !== document.body && node !== document.documentElement && parts.length < 3; node = node.parentElement) {
      parts.unshift(describeTarget(node));
    }
    return parts.join(" > ");
  };
  const motionShown = (element: Element): boolean => {
    const box = element.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) return false;
    for (let node: Element | null = element; node && node !== document.documentElement; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden" || Number.parseFloat(style.opacity) < 0.05) return false;
    }
    return true;
  };
  const LIVE_CONTAINER = '[role="status"], [role="progressbar"], [role="alert"], [aria-live], [aria-busy="true"], progress, output';
  const LIVE_CLASS = /(?:^|[-_])(live|recording|spinner|loader|loading|progress|pending|busy|status)(?:[-_]|$)/i;
  const showsLiveState = (target: Element): boolean => {
    if (target.closest(LIVE_CONTAINER) !== null) return true;
    for (let node: Element | null = target, depth = 0; node !== null && depth < 3; node = node.parentElement, depth += 1) {
      if (classTokensOf(node).some((token) => LIVE_CLASS.test(token))) return true;
    }
    return false;
  };
  const animations = typeof document.getAnimations === "function" ? document.getAnimations() : [];
  for (const animation of animations) {
    if (animation.playState !== "running") continue;
    // `Animation.effect` is typed as AnimationEffect; only KeyframeEffect carries its target.
    const effect = animation.effect as (AnimationEffect & { target?: Element | null }) | null;
    const timing = effect?.getComputedTiming?.();
    if (!timing || timing.iterations !== Infinity) continue;
    const target = effect?.target ?? null;
    if (!(target instanceof Element)) continue;
    // SVG internals are decoration inside their own drawing; the drawing itself is reported.
    const drawing = target.closest("svg");
    if (drawing !== null && drawing !== target) continue;
    if (!motionShown(target)) continue;
    const named = animation as { animationName?: string; id?: string };
    const name =
      typeof named.animationName === "string" && named.animationName !== ""
        ? named.animationName
        : named.id !== undefined && named.id !== ""
          ? named.id
          : "script";
    if (exempt(target)) continue;
    rows.push({
      rule: "decoration",
      selector: motionLabel(target),
      kind: showsLiveState(target) ? "motion-live" : "motion-decoration",
      detail: name,
    });
  }
  return rows;
};
