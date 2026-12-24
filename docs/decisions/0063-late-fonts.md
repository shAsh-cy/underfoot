# 0063: Fonts that arrive late

Both fonts are preloaded. When they arrive before the first paint, no page moves. When they arrive later, `font-display: swap` in `site/tokens.css` puts them in place of a font with other widths, and lines break in other places.

Measured in Chromium with both font files held back for 350 ms, as the sum of all layout shifts:

| Page     | 1366 by 768 | 1920 by 1080 | 390 by 844 | With `optional` |
| -------- | ----------- | ------------ | ---------- | --------------- |
| Start    | 0.1316      | 0.0304       | 0.0028     | 0               |
| Report   | 0.0012      | 0.0004       | 0.0005     | 0               |
| Evidence | 0.0160      | 0.0206       | 0.0004     | 0               |
| 404      | 0.0009      | 0.0014       | 0.0007     | 0               |

With `font-display: optional` a late font is used on the next page and not on this one. The layout is tested without any web font, so the first visit is sound as well. The value of a token is not changed without a request, so the request is made, and `test/browser/site-ways.spec.ts` expects the movement as long as the old value is there. The test fails when the value changes and the pages still move.
