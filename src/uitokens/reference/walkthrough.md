# Walkthrough: how the page is built and how it moves

One part per top-level section, top to bottom, as measured at 1440 px. Sizes are CSS pixels; colours are as computed. Every file named here is in this folder. How things move and behave (scrolling, page changes, the menu, hovers), step by step, is in `reference/motion/README.md`.

## 01 · div

- **Box:** 1440×116 px, starting 0 px from the top. Background rgba(0, 0, 0, 0), text rgb(0, 0, 0).
- **Layout:** flex row of 2, gap 8px, normal/normal.
- **Type:** ui-sans-serif 500 14px/20px · JetBrains Mono 400 12px/16px · JetBrains Mono 700 14px/20px (family weight size/line-height, most text first).
- **Inside:** 3 buttons, 11 links, 6 drawings.
- **Look:** `reference/sections/01-div.jpg` and its anatomy `reference/sections/01-div.anatomy.jpg`.
- **Markup:** `reference/sections/01-div.html`.
- **Drawings:** `reference/assets/svg/001-icon-div.svg` (icon, 16×16), `reference/assets/svg/002-logo-div.svg` (logo, 112×30), `reference/assets/svg/003-icon-div.svg` (icon, 3×9, ×16), `reference/assets/svg/004-icon-div.svg` (icon, 3×9, ×16), `reference/assets/svg/005-icon-div.svg` (icon, 3×9, ×8).
- **Pictures:** `reference/assets/images/127-inline.png` (1680×404), `reference/assets/images/128-inline.png` (1680×404), `reference/assets/images/129-inline.png` (585×585), `reference/assets/images/130-inline.png` (1032×680), `reference/assets/images/131-inline.png` (1032×680), `reference/assets/images/132-inline.png` (200×200).
- **Hover:** `.group-hover\:-translate-x-1:is(:where(.group):hover *)` changes translate; `.group-hover\:translate-x-1:is(:where(.group):hover *)` changes translate; `.hover\:bg-dark\/80:hover` changes background; `.hover\:bg-dark\/80:hover` changes background; `.hover\:bg-light:hover` changes background; `.hover\:text-dark\/70:hover` changes color; `.hover\:text-dark\/70:hover` changes color; `.hover\:text-green:hover` changes color; `.hover\:underline:hover` changes text-decoration; `.hover\:shadow-none:hover` changes box-shadow.
- **Control states:** `reference/components/01-tab.jpg` (tab a.rounded-md.px-4:nth-of-type(1): rest, hover, focus).
- **Control states:** `reference/components/02-tab.jpg` (tab a.rounded-md.px-4:nth-of-type(2): rest, hover, focus).
- **Control states:** `reference/components/03-nav-link.jpg` (nav-link a.transition-colors.group:nth-of-type(1): rest, hover, focus).
- **Control states:** `reference/components/04-button.jpg` (button a.transition-colors.group:nth-of-type(2): rest, hover, focus).

## 02 · section

- **Box:** 1440×1158 px, starting 116 px from the top. Background rgba(0, 0, 0, 0), text rgb(0, 0, 0).
- **Layout:** flex row of 2, gap 8px, center/center.
- **Type:** JetBrains Mono 400 12px/16px · JetBrains Mono 700 14px/20px · ui-sans-serif 400 18px/24px · Anton 400 64px/64px · JetBrains Mono 400 18px/24px (family weight size/line-height, most text first).
- **Inside:** 1 heading, 2 paragraphs, 2 buttons, 2 links, 1 picture, 35 drawings.
- **Look:** `reference/sections/02-section.jpg` and its anatomy `reference/sections/02-section.anatomy.jpg`.
- **Markup:** `reference/sections/02-section.html`.
- **Drawings:** `reference/assets/svg/006-icon-section.svg` (icon, 3×9), `reference/assets/svg/007-icon-section.svg` (icon, 3×9), `reference/assets/svg/008-illustration-section.svg` (illustration, 112×35, ×2), `reference/assets/svg/009-illustration-section.svg` (illustration, 112×35, ×2), `reference/assets/svg/010-decoration-section.svg` (decoration, 112×35, ×2), `reference/assets/svg/011-decoration-section.svg` (decoration, 112×35, ×2), `reference/assets/svg/012-decoration-section.svg` (decoration, 112×35, ×2), `reference/assets/svg/013-decoration-section.svg` (decoration, 112×35, ×2), `reference/assets/svg/014-decoration-section.svg` (decoration, 112×35, ×2), `reference/assets/svg/015-illustration-section.svg` (illustration, 112×35, ×2), `reference/assets/svg/016-illustration-section.svg` (illustration, 112×35, ×2), `reference/assets/svg/017-decoration-section.svg` (decoration, 112×35, ×2), and 5 more.
- **Pictures:** `reference/assets/images/127-inline.png` (1680×404), `reference/assets/images/128-inline.png` (1680×404), `reference/assets/images/129-inline.png` (585×585), `reference/assets/images/130-inline.png` (1032×680), `reference/assets/images/131-inline.png` (1032×680), `reference/assets/images/132-inline.png` (200×200).
- **Motion:**
  - CSS `blink` 1s steps(1) infinite on 1 element (e.g. `div.max-w-content.mx-auto > div.col.relative:nth-of-type(2) > h1.typo-heading-md.max-w-2xl > span.relative:nth-of-type(2) > span.animate-blink.border-dark:nth-of-type(2)`)
  - CSS `scroll` 86.4s linear infinite on 2 elements (e.g. `div.max-w-content.mx-auto > div.mt-12:nth-of-type(3) > div.col.w-full > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(2)`)
- **Hover:** `.group-hover\:-translate-x-1:is(:where(.group):hover *)` changes translate; `.group-hover\:translate-x-1:is(:where(.group):hover *)` changes translate; `.hover\:bg-dark\/80:hover` changes background; `.hover\:bg-dark\/80:hover` changes background; `.hover\:bg-orange-500\/20:hover` changes background; `.hover\:bg-orange-500\/20:hover` changes background; `.hover\:text-dark\!:hover` changes color; `.hover\:text-dark\/70:hover` changes color; `.hover\:text-dark\/70:hover` changes color; `.hover\:text-green:hover` changes color.
- **Control states:** `reference/components/05-button.jpg` (button a.transition-colors.group: rest, hover, focus).
- **Control states:** `reference/components/06-card.jpg` (card div.col.w-full: rest, hover, focus).

## 03 · section

- **Box:** 1440×828 px, starting 1274 px from the top. Background rgba(0, 0, 0, 0), text rgb(0, 0, 0).
- **Layout:** grid, 12 columns (102px 102px 102px 102px 102px 102px 102px 102px 102px 102px 102px 102px), gap normal 16px.
- **Type:** ui-sans-serif 400 16px/24px · ui-sans-serif 400 32px/32px · JetBrains Mono 400 12px/16px · ui-sans-serif 400 18px/24px · Anton 400 64px/64px (family weight size/line-height, most text first).
- **Inside:** 5 headings, 8 pictures.
- **Look:** `reference/sections/03-section.jpg` and its anatomy `reference/sections/03-section.anatomy.jpg`.
- **Markup:** `reference/sections/03-section.html`.
- **Pictures:** `reference/assets/images/017-01-icon-0cv94ekwmqfea.svg`, `reference/assets/images/018-01-illu-0qx0boik6qut.webp` (825×854), `reference/assets/images/019-02-icon-0zd-ninfe4-8.svg`, `reference/assets/images/020-02-illu-107-dhu-ivpab.webp` (828×854), `reference/assets/images/021-03-icon-116v-jwafddxr.svg`, `reference/assets/images/022-03-illu-0iwzmqy-g19bd.webp` (829×854), `reference/assets/images/023-04-icon-0qwbhcf23jllw.svg`, `reference/assets/images/024-04-illu-09-w2zl18km7.webp` (825×854), `reference/assets/images/127-inline.png` (1680×404), `reference/assets/images/128-inline.png` (1680×404).

## 04 · section

- **Box:** 1440×1980 px, starting 2102 px from the top. Background rgb(24, 22, 24), text rgb(230, 229, 222).
- **Layout:** flex row of 6, gap 8px, normal/center.
- **Type:** ui-sans-serif 400 18px/24px · ui-sans-serif 400 16px/24px · JetBrains Mono 800 18px/24px · ui-sans-serif 400 24px/32px · JetBrains Mono 400 12px/16px (family weight size/line-height, most text first).
- **Inside:** 1 heading, 2 paragraphs, 6 buttons, 43 links, 40 pictures, 11 drawings.
- **Look:** `reference/sections/04-section.jpg` and its anatomy `reference/sections/04-section.anatomy.jpg`.
- **Markup:** `reference/sections/04-section.html`.
- **Drawings:** `reference/assets/svg/023-icon-section.svg` (icon, 12×12, ×4), `reference/assets/svg/024-icon-section.svg` (icon, 3×9, ×4), `reference/assets/svg/025-icon-section.svg` (icon, 3×9, ×4).
- **Pictures:** `reference/assets/images/025-ai-inference-illu-0g-q5sqxcyd-r.webp` (2088×1413), `reference/assets/images/026-nestjs-icon-0xkrgi16ze-40.svg`, `reference/assets/images/027-tensorflow-icon-03bucn-w-grs2.svg`, `reference/assets/images/028-pytorch-icon-0zy8lp7sqyhkf.svg`, `reference/assets/images/029-bun-icon-0fkko1rrbdh7r.svg`, `reference/assets/images/030-docker-icon-16-f783h-1.svg`, `reference/assets/images/031-fastapi-icon-0isx-ds474xly.svg`, `reference/assets/images/032-flask-icon-0t9hvq4-x00-k.svg`, `reference/assets/images/033-go-icon-0skwsh1-j-5iw.svg`, `reference/assets/images/034-laravel-icon-0jxws56f8575.svg`.
- **Motion:**
  - CSS `scroll` 19.2s linear infinite on 4 elements (e.g. `div.col.gap-32:nth-of-type(4) > div.grid.grid-cols-1:nth-of-type(1) > div.col.relative:nth-of-type(1) > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(1)`)
  - script `element.animate` on `div.max-w-content.mx-auto > div.col.gap-8:nth-of-type(2) > div.col.gap-6 > div.col.gap-4 > div.row.items-start:nth-of-type(1)`: 200 ms ease-out, 2 keyframes (opacity, computedOffset)
  - script `element.animate` on `div.max-w-content.mx-auto > div.col.gap-8:nth-of-type(2) > div.col.gap-6 > div.col.gap-4 > div.row.items-start:nth-of-type(2)`: 200 ms ease-out, 2 keyframes (opacity, computedOffset)
  - script `element.animate` on `div.max-w-content.mx-auto > div.col.gap-8:nth-of-type(2) > div.col.gap-6 > div.col.gap-4 > div.row.items-start:nth-of-type(3)`: 200 ms ease-out, 2 keyframes (opacity, computedOffset)
  - script `element.animate` on `div.max-w-content.mx-auto > div.col.gap-8:nth-of-type(2) > div.col.gap-6 > div.col.gap-4 > div.row.items-start:nth-of-type(4)`: 200 ms ease-out, 2 keyframes (opacity, computedOffset)
  - script `element.animate` on `main > section.dark.bg-dark:nth-of-type(3) > div.max-w-content.mx-auto > div.col.gap-8:nth-of-type(2)`: 200 ms ease-out, 2 keyframes (opacity, computedOffset)
  - choreography: 5 elements (div) animate `transform` starting 985–1235 ms after load, about 94 ms apart, each for about 194 ms
  - script writes `transform` on `div.max-w-content.mx-auto > div.col.gap-8:nth-of-type(2) > div.col.gap-6 > div.col.gap-4 > div.row.items-start:nth-of-type(2)` 13 times over 194 ms (on load): from `translateY(17.5626px)` to `none`
  - script writes `transform` on `div.max-w-content.mx-auto > div.col.gap-8:nth-of-type(2) > div.col.gap-6 > div.col.gap-4 > div.row.items-start:nth-of-type(3)` 13 times over 200 ms (on load): from `translateY(18.1943px)` to `none`
  - script writes `transform` on `div.max-w-content.mx-auto > div.col.gap-8:nth-of-type(2) > div.col.gap-6 > div.col.gap-4 > div.row.items-start:nth-of-type(4)` 13 times over 202 ms (on load): from `translateY(18.1943px)` to `none`
  - script writes `transform` on `div.max-w-content.mx-auto > div.col.gap-8:nth-of-type(2) > div.col.gap-6 > div.col.gap-4 > div.row.items-start:nth-of-type(1)` 9 times over 150 ms (on load): from `translateY(11.0894px)` to `none`
  - script writes `transform` on `main > section.dark.bg-dark:nth-of-type(3) > div.max-w-content.mx-auto > div.col.gap-8:nth-of-type(2)` 9 times over 150 ms (on load): from `translateY(11.0894px)` to `none`
- **Film:** `reference/motion/films/01-scripted-section.jpg` (Scripted div: 5 moving parts (transform); it is `main > section.dark.bg-dark:nth-of-type(3) > div.max-w-content.mx-auto > div.col.gap-8:nth-of-type(2)` in the markup; frames captioned with ms).
- **Hover:** `.group-hover\:-translate-x-1:is(:where(.group):hover *)` changes translate; `.group-hover\:translate-x-1:is(:where(.group):hover *)` changes translate; `.hover\:border-light:hover` changes border-color; `.hover\:bg-light:hover` changes background; `.hover\:text-dark\/70:hover` changes color; `.hover\:text-dark\/70:hover` changes color; `.hover\:text-light:hover` changes color; `.hover\:shadow-framework-hover:hover` changes box-shadow; `.rfm-marquee-container:hover div` changes animation.
- **Control states:** `reference/components/07-card.jpg` (card div.row.items-start:nth-of-type(1): rest, hover, focus).

## 05 · section

- **Box:** 1440×712 px, starting 4082 px from the top. Background rgba(0, 0, 0, 0), text rgb(0, 0, 0).
- **Layout:** flex row of 3, gap 8px, normal/center.
- **Type:** JetBrains Mono 400 14px/18px · ui-sans-serif 400 24px/32px · JetBrains Mono 700 14px/18px · ui-sans-serif 400 18px/24px · JetBrains Mono 400 12px/16px (family weight size/line-height, most text first).
- **Inside:** 1 heading, 3 buttons, 209 links, 208 pictures, 2 drawings.
- **Look:** `reference/sections/05-section.jpg` and its anatomy `reference/sections/05-section.anatomy.jpg`.
- **Markup:** `reference/sections/05-section.html`.
- **Pictures:** `reference/assets/images/046-deepseek.svg`, `reference/assets/images/047-black-forest-labs.svg`, `reference/assets/images/048-deepmind.svg`, `reference/assets/images/049-openai.svg`, `reference/assets/images/050-nousresearch.svg`, `reference/assets/images/051-meta.svg`, `reference/assets/images/052-microsoft.svg`, `reference/assets/images/053-mistral.svg`, `reference/assets/images/054-pruna-ai.svg`, `reference/assets/images/055-qwen.svg`.
- **Motion:**
  - CSS `scroll` 424s linear infinite on 6 elements (e.g. `div.col:nth-of-type(2) > div.relative.mb-4:nth-of-type(1) > div.absolute.inset-x-0:nth-of-type(1) > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(1)`)
  - script `element.animate` on `section.bg-noise.bg-grid:nth-of-type(4) > div.max-w-content.mx-auto > div.col:nth-of-type(2) > div.relative.mb-4:nth-of-type(1) > div.absolute.inset-x-0:nth-of-type(1)`: 0 ms cubic-bezier(0.25, 0.1, 0.35, 1), 2 keyframes (opacity, computedOffset)
  - script `element.animate` on `section.bg-noise.bg-grid:nth-of-type(4) > div.max-w-content.mx-auto > div.col:nth-of-type(2) > div.relative.mb-4:nth-of-type(1) > div.absolute.inset-x-0:nth-of-type(2)`: 300 ms cubic-bezier(0.25, 0.1, 0.35, 1), 2 keyframes (opacity, computedOffset)
  - script `element.animate` on `section.bg-noise.bg-grid:nth-of-type(4) > div.max-w-content.mx-auto > div.col:nth-of-type(2) > div.relative.mb-4:nth-of-type(1) > div.absolute.inset-x-0:nth-of-type(3)`: 300 ms cubic-bezier(0.25, 0.1, 0.35, 1), 2 keyframes (opacity, computedOffset)
- **Film:** `reference/motion/films/03-loop-section.jpg` (Loop: scroll; it is `div.col:nth-of-type(2) > div.relative.mb-4:nth-of-type(1) > div.absolute.inset-x-0:nth-of-type(1) > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(1)` in the markup; frames captioned with ms).
- **Film:** `reference/motion/films/04-loop-section.jpg` (Loop: scroll; it is `div.col:nth-of-type(2) > div.relative.mb-4:nth-of-type(1) > div.absolute.inset-x-0:nth-of-type(1) > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(2)` in the markup; frames captioned with ms).
- **Hover:** `.group-hover\:-translate-x-1:is(:where(.group):hover *)` changes translate; `.group-hover\:translate-x-1:is(:where(.group):hover *)` changes translate; `.hover\:-translate-y-4:hover` changes translate; `.hover\:bg-light:hover` changes background; `.hover\:text-dark\/70:hover` changes color; `.hover\:text-dark\/70:hover` changes color; `.hover\:shadow-card-hover:hover` changes box-shadow; `.rfm-marquee-container:hover div` changes animation.

## 06 · section

- **Box:** 1440×608 px, starting 4794 px from the top. Background rgba(0, 0, 0, 0), text rgb(0, 0, 0).
- **Layout:** grid, 2 columns (540px 540px), gap 64px.
- **Type:** ui-sans-serif 400 16px/24px · ui-sans-serif 400 24px/32px · JetBrains Mono 700 14px/20px · ui-sans-serif 400 42px/42px (family weight size/line-height, most text first).
- **Inside:** 1 heading, 1 paragraph, 1 button, 4 pictures, 4 drawings.
- **Look:** `reference/sections/06-section.jpg` and its anatomy `reference/sections/06-section.anatomy.jpg`.
- **Markup:** `reference/sections/06-section.html`.
- **Drawings:** `reference/assets/svg/026-icon-section.svg` (icon, 48×48), `reference/assets/svg/027-icon-section.svg` (icon, 48×48), `reference/assets/svg/028-icon-section.svg` (icon, 48×48).
- **Pictures:** `reference/assets/images/107-cloud-illu-0267064xxgfts.webp` (1216×256), `reference/assets/images/108-regions-illu-0r5ge1bo0k9xt.webp` (184×43), `reference/assets/images/109-chips-illu-0fh-yizow5o72.webp` (1151×256), `reference/assets/images/110-certifications-10lovy-6snj4v.png` (181×87), `reference/assets/images/127-inline.png` (1680×404), `reference/assets/images/128-inline.png` (1680×404), `reference/assets/images/129-inline.png` (585×585), `reference/assets/images/130-inline.png` (1032×680), `reference/assets/images/131-inline.png` (1032×680), `reference/assets/images/132-inline.png` (200×200).
- **Motion:**
  - script `element.animate` on `div.max-w-content.mx-auto > div.min-h-120:nth-of-type(2) > div.col.gap-16 > div:nth-of-type(1) > div.overflow-hidden:nth-of-type(2)`: 300 ms ease-in-out, 2 keyframes (opacity, computedOffset)
  - choreography: 3 elements (div) animate `width` starting 1041–13724 ms after load, about 6342 ms apart, each for about 25269 ms
  - script writes `width` on `div.min-h-120:nth-of-type(2) > div.col.gap-16 > div:nth-of-type(1) > div.relative.mt-4:nth-of-type(3) > div.bg-green.absolute` 723 times over 38876 ms (on load): from `0%` to `98.8684%`
  - script writes `width` on `div.min-h-120:nth-of-type(2) > div.col.gap-16 > div:nth-of-type(2) > div.relative.mt-4:nth-of-type(2) > div.bg-green.absolute` 707 times over 25269 ms (on load): from `0%` to `0px`
  - script writes `width` on `div.min-h-120:nth-of-type(2) > div.col.gap-16 > div:nth-of-type(3) > div.relative.mt-4:nth-of-type(2) > div.bg-green.absolute` 674 times over 25244 ms (on load): from `0%` to `0px`
  - script writes `height` on `div.max-w-content.mx-auto > div.min-h-120:nth-of-type(2) > div.col.gap-16 > div:nth-of-type(1) > div.overflow-hidden:nth-of-type(2)` 20 times over 299 ms (on load): from `auto` to `auto`
- **Film:** `reference/motion/films/02-scripted-section.jpg` (Scripted div: 4 moving parts (width, height); it is `main > section:nth-of-type(5) > div.max-w-content.mx-auto > div.min-h-120:nth-of-type(2) > div.col.gap-16` in the markup; frames captioned with ms).
- **Hover:** `.group-hover\:translate-x-1:is(:where(.group):hover *)` changes translate; `.hover\:bg-dark\/80:hover` changes background; `.hover\:bg-dark\/80:hover` changes background; `.hover\:text-green:hover` changes color; `.hover\:shadow-none:hover` changes box-shadow.

## 07 · section

- **Box:** 1440×830 px, starting 5402 px from the top. Background rgb(24, 22, 24), text rgb(230, 229, 222).
- **Layout:** flex row of 2, gap 24px, normal/normal.
- **Type:** Anton 400 36px/46px · JetBrains Mono 700 14px/20px · JetBrains Mono 400 18px/24px · JetBrains Mono 400 14px/20px (family weight size/line-height, most text first).
- **Inside:** 1 paragraph, 10 buttons, 1 link, 1 picture, 13 drawings.
- **Look:** `reference/sections/07-section.jpg` and its anatomy `reference/sections/07-section.anatomy.jpg`.
- **Markup:** `reference/sections/07-section.html`.
- **Drawings:** `reference/assets/svg/029-decoration-section.svg` (decoration, 96×96), `reference/assets/svg/030-icon-section.svg` (icon, 20×20), `reference/assets/svg/031-illustration-section.svg` (illustration, 96×30), `reference/assets/svg/032-illustration-section.svg` (illustration, 96×30), `reference/assets/svg/033-illustration-section.svg` (illustration, 96×30), `reference/assets/svg/034-decoration-section.svg` (decoration, 96×30), `reference/assets/svg/035-decoration-section.svg` (decoration, 96×30), `reference/assets/svg/036-decoration-section.svg` (decoration, 96×96), `reference/assets/svg/037-decoration-section.svg` (decoration, 96×96), `reference/assets/svg/038-decoration-section.svg` (decoration, 96×96), `reference/assets/svg/039-icon-section.svg` (icon, 20×20).
- **Pictures:** `reference/assets/images/111-cust-scenario-herve-0ox-dh76l3i04.jpg` (400×400), `reference/assets/images/127-inline.png` (1680×404), `reference/assets/images/128-inline.png` (1680×404), `reference/assets/images/129-inline.png` (585×585), `reference/assets/images/130-inline.png` (1032×680), `reference/assets/images/131-inline.png` (1032×680), `reference/assets/images/132-inline.png` (200×200).
- **Motion:**
  - scripts add `.hover:text-light/90`, `.text-light/30` to 5 elements as the page scrolls (first at scrollY 0)
- **Film:** `reference/motion/films/08-reveal-section.jpg` (Reveal: +hover:text-light/90 +text-light/30; it is `section.dark.bg-dark:nth-of-type(6) > div.max-w-content.mx-auto > div.relative.h-16:nth-of-type(3) > div.row.h-full > button.transition-colors:nth-of-type(3)` in the markup; frames captioned with ms).
- **Hover:** `.group-hover\:-translate-x-1:is(:where(.group):hover *)` changes translate; `.group-hover\:translate-x-1:is(:where(.group):hover *)` changes translate; `.hover\:bg-\[\#757470\]:hover` changes background; `.hover\:text-dark\/70:hover` changes color; `.hover\:text-dark\/70:hover` changes color; `.hover\:text-light\/90:hover` changes color; `.hover\:text-light\/90:hover` changes color.

## 08 · section

- **Box:** 1440×1493 px, starting 6232 px from the top. Background rgba(0, 0, 0, 0), text rgb(0, 0, 0).
- **Layout:** grid, 12 columns (88px 88px 88px 88px 88px 88px 88px 88px 88px 88px 88px 88px), gap 8px.
- **Type:** ui-sans-serif 400 16px/20px · ui-sans-serif 400 16px/24px · ui-sans-serif 400 24px/32px · JetBrains Mono 700 14px/20px · Anton 400 64px/64px (family weight size/line-height, most text first).
- **Inside:** 1 heading, 8 paragraphs, 1 button, 8 links, 6 pictures, 21 drawings.
- **Look:** `reference/sections/08-section.jpg` and its anatomy `reference/sections/08-section.anatomy.jpg`.
- **Markup:** `reference/sections/08-section.html`.
- **Drawings:** `reference/assets/svg/040-icon-section.svg` (icon, 16×16), `reference/assets/svg/041-icon-section.svg` (icon, 16×16), `reference/assets/svg/042-icon-section.svg` (icon, 16×16).
- **Pictures:** `reference/assets/images/112-hardware-option-illu-13z4eqg4db669.webp` (1020×487), `reference/assets/images/113-instant-endpoint-illu-0pleg8wa2fjw5.webp` (1374×601), `reference/assets/images/114-autoscaling-illu-10cteto-0-kq2.webp` (1068×487), `reference/assets/images/115-zero-downtime-deployment-illu-0hhf-e.webp` (801×904), `reference/assets/images/116-zero-downtime-deployment-mobile-illu.webp` (1032×487), `reference/assets/images/117-protocol-option-illu-0uv395-35ej3.webp` (464×448), `reference/assets/images/127-inline.png` (1680×404), `reference/assets/images/128-inline.png` (1680×404), `reference/assets/images/129-inline.png` (585×585), `reference/assets/images/130-inline.png` (1032×680).
- **Hover:** `.group-hover\:-translate-x-1:is(:where(.group):hover *)` changes translate; `.group-hover\:translate-x-1:is(:where(.group):hover *)` changes translate; `.hover\:text-dark\/70:hover` changes color; `.hover\:text-dark\/70:hover` changes color.

## 09 · section

- **Box:** 1440×858 px, starting 7724 px from the top. Background rgba(0, 0, 0, 0), text rgb(0, 0, 0).
- **Layout:** flex row of 2, gap 16px 128px, normal/center.
- **Type:** ui-sans-serif 400 18px/24px · ui-sans-serif 400 12px/16px · ui-sans-serif 400 16px/24px · JetBrains Mono 400 14px/20px · ui-sans-serif 400 14px/18px (family weight size/line-height, most text first).
- **Inside:** 4 buttons, 3 links, 12 drawings.
- **Look:** `reference/sections/09-section.jpg` and its anatomy `reference/sections/09-section.anatomy.jpg`.
- **Markup:** `reference/sections/09-section.html`.
- **Drawings:** `reference/assets/svg/043-icon-section.svg` (icon, 14×14, ×6), `reference/assets/svg/044-icon-section.svg` (icon, 3×9, ×2), `reference/assets/svg/045-icon-section.svg` (icon, 32×32).
- **Pictures:** `reference/assets/images/122-background-map-0-r12x1-a-c7.png` (958×312), `reference/assets/images/127-inline.png` (1680×404), `reference/assets/images/128-inline.png` (1680×404), `reference/assets/images/129-inline.png` (585×585), `reference/assets/images/130-inline.png` (1032×680), `reference/assets/images/131-inline.png` (1032×680), `reference/assets/images/132-inline.png` (200×200).
- **Motion:**
  - CSS `scroll` 17.1604s linear infinite on 2 elements (e.g. `div.col.flex-1:nth-of-type(1) > div.col.bg-light-blur:nth-of-type(1) > div.rounded-md.py-3:nth-of-type(2) > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(1)`)
- **Hover:** `.group-hover\:-translate-x-1:is(:where(.group):hover *)` changes translate; `.group-hover\:translate-x-1:is(:where(.group):hover *)` changes translate; `.hover\:bg-dark\/80:hover` changes background; `.hover\:bg-dark\/80:hover` changes background; `.hover\:bg-green\/80\!:hover` changes background; `.hover\:bg-green\/80\!:hover` changes background; `.hover\:bg-light:hover` changes background; `.hover\:text-dark\/70:hover` changes color; `.hover\:text-dark\/70:hover` changes color; `.hover\:text-green:hover` changes color.

## 10 · section

- **Box:** 1440×998 px, starting 8582 px from the top. Background rgba(0, 0, 0, 0), text rgb(0, 0, 0).
- **Layout:** grid, 3 columns (445.328px 445.328px 445.344px), gap 16px.
- **Type:** ui-sans-serif 400 18px/24px · ui-sans-serif 400 24px/32px · JetBrains Mono 700 14px/20px · JetBrains Mono 400 12px/16px · Anton 400 64px/64px (family weight size/line-height, most text first).
- **Inside:** 1 heading, 4 paragraphs, 1 button, 5 links, 4 pictures, 9 drawings.
- **Look:** `reference/sections/10-section.jpg` and its anatomy `reference/sections/10-section.anatomy.jpg`.
- **Markup:** `reference/sections/10-section.html`.
- **Pictures:** `reference/assets/images/118-using-mistral-vibe-with-koyeb-sandbo.png` (1600×900), `reference/assets/images/119-og.png` (1200×630), `reference/assets/images/120-using-mistral-vibe-with-koyeb-sandbo.png` (1600×900), `reference/assets/images/127-inline.png` (1680×404), `reference/assets/images/128-inline.png` (1680×404), `reference/assets/images/129-inline.png` (585×585), `reference/assets/images/130-inline.png` (1032×680), `reference/assets/images/131-inline.png` (1032×680), `reference/assets/images/132-inline.png` (200×200).
- **Hover:** `.group-hover\:-translate-x-1:is(:where(.group):hover *)` changes translate; `.group-hover\:translate-x-1:is(:where(.group):hover *)` changes translate; `.hover\:-translate-y-3:hover` changes translate; `.hover\:bg-dark\/80:hover` changes background; `.hover\:bg-dark\/80:hover` changes background; `.hover\:text-dark\/70:hover` changes color; `.hover\:text-dark\/70:hover` changes color; `.hover\:text-green:hover` changes color; `.hover\:shadow-card-hover:hover` changes box-shadow; `.hover\:shadow-none:hover` changes box-shadow.

## 11 · section

- **Box:** 1440×536 px, starting 9580 px from the top. Background rgb(24, 22, 24), text rgb(230, 229, 222).
- **Layout:** flex row of 2, gap 8px, center/center.
- **Type:** Anton 400 64px/64px · JetBrains Mono 700 14px/20px (family weight size/line-height, most text first).
- **Inside:** 1 heading, 1 button, 1 link, 3 drawings.
- **Look:** `reference/sections/11-section.jpg` and its anatomy `reference/sections/11-section.anatomy.jpg`.
- **Markup:** `reference/sections/11-section.html`.
- **Pictures:** `reference/assets/images/127-inline.png` (1680×404), `reference/assets/images/128-inline.png` (1680×404), `reference/assets/images/129-inline.png` (585×585), `reference/assets/images/130-inline.png` (1032×680), `reference/assets/images/131-inline.png` (1032×680), `reference/assets/images/132-inline.png` (200×200).
- **Hover:** `.group-hover\:-translate-x-1:is(:where(.group):hover *)` changes translate; `.group-hover\:translate-x-1:is(:where(.group):hover *)` changes translate; `.hover\:border-light:hover` changes border-color; `.hover\:text-dark\/70:hover` changes color; `.hover\:text-dark\/70:hover` changes color; `.hover\:text-light:hover` changes color.

## 12 · div

- **Box:** 1440×764 px, starting 10116 px from the top. Background rgba(0, 0, 0, 0), text rgb(230, 229, 222).
- **Layout:** grid, 7 columns (171.422px 171.422px 171.438px 171.422px 171.438px 171.422px 171.422px), gap 128px 16px.
- **Type:** JetBrains Mono 500 16px/24px · JetBrains Mono 400 14px/18px · JetBrains Mono 700 14px/20px · ui-sans-serif 400 14px/18px (family weight size/line-height, most text first).
- **Inside:** 22 links, 26 drawings.
- **Look:** `reference/sections/12-div.jpg` and its anatomy `reference/sections/12-div.anatomy.jpg`.
- **Markup:** `reference/sections/12-div.html`.
- **Drawings:** `reference/assets/svg/046-illustration-div.svg` (illustration, 112×30), `reference/assets/svg/047-icon-div.svg` (icon, 3×9), `reference/assets/svg/048-illustration-div.svg` (illustration, 83×96), `reference/assets/svg/049-illustration-div.svg` (illustration, 83×96), `reference/assets/svg/050-icon-div.svg` (icon, 24×24), `reference/assets/svg/051-icon-div.svg` (icon, 24×24), `reference/assets/svg/052-icon-div.svg` (icon, 24×24).
- **Pictures:** `reference/assets/images/127-inline.png` (1680×404), `reference/assets/images/128-inline.png` (1680×404), `reference/assets/images/129-inline.png` (585×585), `reference/assets/images/130-inline.png` (1032×680), `reference/assets/images/131-inline.png` (1032×680), `reference/assets/images/132-inline.png` (200×200).
- **Hover:** `.group-hover\:-translate-x-1:is(:where(.group):hover *)` changes translate; `.group-hover\:translate-x-1:is(:where(.group):hover *)` changes translate; `.group-hover\:scale-100:is(:where(.group):hover *)` changes scale; `.hover\:translate-x-2:hover` changes translate; `.hover\:text-dark\/70:hover` changes color; `.hover\:text-dark\/70:hover` changes color.

## 13 · section

- **Box:** 1440×128 px, starting 10880 px from the top. Background rgba(0, 0, 0, 0), text rgb(0, 0, 0).
- **Layout:** flex row of 2, gap normal, normal/center.
- **Type:** ui-sans-serif 400 14px/20px · ui-sans-serif 500 14px/20px (family weight size/line-height, most text first).
- **Inside:** 1 paragraph, 2 buttons.
- **Markup:** `reference/sections/13-section.html`.
- **Hover:** `.hover\:bg-dark\/5:hover` changes background; `.hover\:bg-dark\/5:hover` changes background.
