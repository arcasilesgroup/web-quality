// What a measurement means, in words. No browser here: each function takes numbers and
// returns findings, so the wording and the standards it applies are asserted directly.

import { describe, expect, test } from "bun:test";
import type { DesignRow, LayoutData } from "../src/collect.ts";
import {
  alignmentFindings,
  designFindings,
  isPageLink,
  linkFindings,
  overlapFindings,
  reflowFindings,
  targetFindings,
  tokenFindings,
  withoutFragment,
} from "../src/rules.ts";

const where = { page: "/pricing", width: 390 };

/** A page measurement with nothing on it, so each test adds only what it is about. */
function layout(overrides: Partial<LayoutData>): LayoutData {
  return {
    url: "https://example.test/pricing",
    viewportWidth: 390,
    scrollWidth: 390,
    scroller: { inner: false, contentTop: 0, bandHeight: 900, scrollHeight: 0 },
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
    ...overrides,
  };
}

function link(href: string, selector = "a.cta"): { selector: string; href: string; url: string } {
  return { selector, href, url: new URL(href, "https://example.test/pricing").href };
}

describe("which links the floor resolves", () => {
  test("a page is resolved: a bare path, a directory and an .html file", () => {
    for (const url of ["https://a.test/", "https://a.test/about/", "https://a.test/about.html"]) {
      expect(isPageLink(new URL(url))).toBe(true);
    }
  });

  test("an asset, another protocol and a mailto are not pages", () => {
    expect(isPageLink(new URL("https://a.test/logo.png"))).toBe(false);
    expect(isPageLink(new URL("mailto:team@a.test"))).toBe(false);
  });

  test("the fragment is dropped, because it is never requested", () => {
    expect(withoutFragment("https://a.test/pricing#plans")).toBe("https://a.test/pricing");
  });
});

describe("broken links", () => {
  test("an HTTP 4xx that is not a protected route is a finding naming the answer", () => {
    const page = layout({ links: [link("/gone")] });
    const answers = new Map([["https://example.test/gone", 404]]);
    const findings = linkFindings(page, answers, where);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toBe('a.cta links to "/gone", which answered HTTP 404');
  });

  test("a protected 401 or 403 counts as existing: the page is there, the probe is not allowed", () => {
    const page = layout({ links: [link("/admin"), link("/members")] });
    const answers = new Map([
      ["https://example.test/admin", 401],
      ["https://example.test/members", 403],
    ]);
    expect(linkFindings(page, answers, where)).toEqual([]);
  });

  test("a link that did not answer at all says so, rather than reading as clean", () => {
    const page = layout({ links: [link("/slow")] });
    const findings = linkFindings(page, new Map([["https://example.test/slow", null]]), where);
    expect(findings[0]?.message).toBe('a.cta links to "/slow", which did not answer');
  });

  test("a fragment no element carries is a finding; a carried one is not", () => {
    const page = layout({ links: [link("/pricing#plans")], ids: ["features"] });
    const findings = linkFindings(page, new Map([["https://example.test/pricing", 200]]), where);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toContain("no element on this page carries that anchor");

    const carried = layout({ links: [link("/pricing#plans")], ids: ["plans"] });
    expect(linkFindings(carried, new Map([["https://example.test/pricing", 200]]), where)).toEqual([]);
  });

  test("another origin is never reported: the floor measures the pages it was given", () => {
    const page = layout({ links: [link("https://elsewhere.test/"), link("/logo.png")] });
    expect(linkFindings(page, new Map(), where)).toEqual([]);
  });

  test("a local file that is not there is named as a missing file, not as an HTTP answer", () => {
    const page = layout({
      url: "file:///tmp/site/index.html",
      links: [{ selector: "a.doc", href: "missing.html", url: "file:///tmp/site/missing.html" }],
    });
    const findings = linkFindings(page, new Map([["file:///tmp/site/missing.html", 404]]), where);
    expect(findings[0]?.message).toBe('a.doc links to "missing.html", which is not a file on disk');
  });
});

describe("colours the token file does not define", () => {
  test("each one is reported once, with the tokens file as the reference", () => {
    const findings = tokenFindings(
      [{ hex: "#ff0000", alpha: 1 }, { hex: "#00ff00", alpha: 1 }],
      new Set(["#00ff00"]),
      where,
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toBe("#ff0000 is painted on the page and is not in the tokens file");
  });

  test("a translucent derivation of a declared token is allowed, and the alpha is kept in the finding", () => {
    const tokens = new Set(["#272727", "#f5f5f5"]);
    expect(tokenFindings([{ hex: "#272727", alpha: 0.16 }, { hex: "#f5f5f5", alpha: 0.05 }], tokens, where)).toEqual([]);
    const missing = tokenFindings([{ hex: "#010203", alpha: 0.16 }], tokens, where);
    expect(missing[0]?.message).toBe("rgba(1, 2, 3, 0.16) is painted on the page and is not in the tokens file");
  });
});

describe("controls a finger cannot hit", () => {
  test("an authored target names its box and the floor it missed", () => {
    const page = layout({ smallTargets: [{ selector: "button.close", text: "Close", w: 16, h: 16, native: false }] });
    const findings = targetFindings(page, where);
    expect(findings[0]?.severity).toBeUndefined();
    expect(findings[0]?.message).toBe('button.close "Close" measures 16×16px; the floor is 24×24px');
  });

  test("a native control is a warning to confirm: the browser may have sized it", () => {
    const page = layout({ smallTargets: [{ selector: "input[type=checkbox]", text: "", w: 13, h: 13, native: true }] });
    const findings = targetFindings(page, where);
    expect(findings[0]?.severity).toBe("warning");
    expect(findings[0]?.message).toContain("native control under 24px: confirm the browser default is unstyled");
  });
});

describe("like containers in one row", () => {
  test("the one that starts lower is named against the one that starts higher, with the gap", () => {
    const page = layout({
      misalignedRows: [
        { parent: ".cards", least: ".card:first", most: ".card:last", leastInk: 12, mostInk: 20, spread: 8 },
      ],
    });
    expect(alignmentFindings(page, where)[0]?.message).toBe(
      ".card:last starts its first line 8px lower than .card:first (20px vs 12px from their own top edge, siblings in .cards)",
    );
  });
});

describe("text printed over text", () => {
  test("the finding quotes both runs and the paper they share", () => {
    const page = layout({ overlaps: [{ first: 'h1 "Title"', second: 'p.lead "Lead"', overlapW: 120, overlapH: 18 }] });
    expect(overlapFindings(page, where)[0]?.message).toBe('h1 "Title" prints over p.lead "Lead" (120×18px shared)');
  });
});

describe("reflow at 320px", () => {
  test("a page that scrolls sideways is a finding, with the width it happened at", () => {
    const findings = reflowFindings({ scrollsSideways: true, scrollsWithTextSpacing: false, clipped: [] }, where);
    expect(findings[0]?.message).toBe("the page scrolls sideways at 390px");
  });

  test("a page that only scrolls once the reader applies text spacing is a different finding", () => {
    const findings = reflowFindings({ scrollsSideways: false, scrollsWithTextSpacing: true, clipped: [] }, where);
    expect(findings[0]?.message).toBe(
      "the page scrolls sideways at 390px once the reader applies WCAG 1.4.12 text spacing",
    );
  });

  test("a box that hides its own overflow never scrolls the page, and is still reported", () => {
    const findings = reflowFindings({
      scrollsSideways: false,
      scrollsWithTextSpacing: false,
      clipped: [{ selector: ".caption", hidden: 40, visible: 60 }],
    }, where);
    expect(findings[0]?.message).toBe(".caption hides 40px of its own content under overflow:hidden (60px visible)");
  });

  test("a page that survives both is clean", () => {
    expect(reflowFindings({ scrollsSideways: false, scrollsWithTextSpacing: false, clipped: [] }, where)).toEqual([]);
  });
});

describe("the nine design checks in words", () => {
  const one = (row: DesignRow) => designFindings([row], where);

  test("each finding is a warning of the design pass, on the page and width measured", () => {
    const finding = one({ rule: "separators", selector: "p.meta", text: "Free search · No account", separator: "·" })[0];
    expect(finding).toMatchObject({ check: "design", page: "/pricing", width: 390, severity: "warning" });
  });

  test("capitals: styled, typed, zero-padded numbers and a label over a heading", () => {
    expect(one({ rule: "capitals", selector: "span.badge", kind: "styled", text: "New" })[0]?.message).toBe(
      'capitals: span.badge shows "New" in capitals (text-transform: uppercase)',
    );
    expect(one({ rule: "capitals", selector: "button.save", kind: "typed", text: "SAVE CHANGES" })[0]?.message).toBe(
      'capitals: button.save has "SAVE CHANGES" typed in capitals',
    );
    expect(one({ rule: "capitals", selector: "ol.steps > li", kind: "number", text: "01" })[0]?.message).toBe(
      'capitals: ol.steps > li shows the zero-padded number "01"',
    );
    expect(
      one({ rule: "capitals", selector: "p.eyebrow", kind: "label", text: "Overview", heading: "Pricing" })[0]?.message,
    ).toBe('capitals: p.eyebrow shows "Overview" as a label above the heading "Pricing"');
  });

  test("separators, nested borders and a side stripe", () => {
    expect(one({ rule: "separators", selector: "p.meta", text: "Free search · No account", separator: "·" })[0]?.message).toBe(
      'separators: p.meta joins words with "·" in "Free search · No account"',
    );
    expect(one({ rule: "nested-borders", selector: "div.card", outer: "div.panel" })[0]?.message).toBe(
      "nested-borders: div.card is a bordered box inside the bordered div.panel",
    );
    expect(one({ rule: "side-stripe", selector: "li.row", side: "left" })[0]?.message).toBe(
      "side-stripe: li.row has a coloured stripe along its left edge",
    );
  });

  test("decoration: gradient, glow, and endless motion, the live state reported apart", () => {
    expect(
      one({ rule: "decoration", selector: "section.hero", kind: "gradient", detail: "linear-gradient(rgb(0, 0, 0), rgb(255, 255, 255))" })[0]
        ?.message,
    ).toBe("decoration: section.hero paints a gradient (linear-gradient(rgb(0, 0, 0), rgb(255, 255, 255)))");
    expect(
      one({ rule: "decoration", selector: "button.cta", kind: "glow", detail: "rgb(0, 0, 255) 0px 0px 12px" })[0]?.message,
    ).toBe("decoration: button.cta casts a glow (rgb(0, 0, 255) 0px 0px 12px)");
    expect(
      one({ rule: "decoration", selector: "div.chip", kind: "motion-decoration", detail: "chip-sway" })[0]?.message,
    ).toBe('decoration: div.chip runs the endless animation "chip-sway"');
    expect(
      one({ rule: "decoration", selector: "span.dot", kind: "motion-live", detail: "pulse" })[0]?.message,
    ).toBe('decoration: span.dot runs the endless animation "pulse" to show a live state');
  });

  test("heading spacing, control heights, selection weight and filled buttons", () => {
    expect(
      one({ rule: "heading-spacing", selector: "h2.title", text: "Follow us", above: 22, below: 46 })[0]?.message,
    ).toBe('heading-spacing: h2.title "Follow us" sits 22px from the text above and 46px from its own text (the space above should be at least 1.5 times the space below)');
    expect(
      one({ rule: "control-heights", selector: "div.actions", heights: [32, 40], labels: ["Save", "Cancel"] })[0]?.message,
    ).toBe('control-heights: div.actions holds controls 32px, 40px tall side by side ("Save", "Cancel")');
    expect(
      one({ rule: "selection-weight", selector: "a.tab", text: "Tech", resting: 500, selected: 600 })[0]?.message,
    ).toBe('selection-weight: a.tab "Tech" changes weight from 500 to 600 when selected');
    expect(
      one({ rule: "filled-buttons", selector: "button.accept", count: 2, labels: ["Accept", "Reject"] })[0]?.message,
    ).toBe('filled-buttons: button.accept is one of 2 filled buttons on one screen ("Accept", "Reject")');
  });
});
