# How it moves, step by step

Every animation and behaviour found on the page, as recipes: what starts it, which element, which property from what to what, for how long, on which curve, in what order. Times are from the moment the trigger happens. Build them one at a time and check each against its film (frames captioned with their time, or with the scroll position).

Measured at 1440 px on www.koyeb.com. Values in `code` are exactly as the browser reported them.

## The page's motion language

- **Curves:** `linear` (14×), `steps(1)` (1×).
- **Durations:** 1000 ms, 17160 ms, 17280 ms, 19200 ms, 86400 ms, 104000 ms, 304000 ms, 424000 ms.

## When the page scrolls

### 1. Classes and attributes the scroll switches

- `div.max-w-content.mx-auto > div.mt-12:nth-of-type(3) > div.col.w-full > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(2)` `--play` `paused` → `running`, 23 ms after the scroll.
- `div.max-w-content.mx-auto > div.mt-12:nth-of-type(3) > div.col.w-full > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(3)` `--play` `paused` → `running`, 23 ms after the scroll.
- `section.bg-noise.bg-gradient-bottom:nth-of-type(1) > div.max-w-content.mx-auto > div.mt-12:nth-of-type(3) > div.col.w-full > div.rfm-marquee-container:nth-of-type(2)` `--pause-on-hover` `paused` → `running`, 23 ms after the scroll.
- `section.bg-noise.bg-gradient-bottom:nth-of-type(1) > div.max-w-content.mx-auto > div.mt-12:nth-of-type(3) > div.col.w-full > div.rfm-marquee-container:nth-of-type(2)` `--pause-on-click` `paused` → `running`, 23 ms after the scroll.
- **In the code:** `reference/scripts/08-0k176sijols6f.js` at character 15014 (`rfm-marquee-container`: `ss"),t.innerHTML=e,document.head.appendChild(t)}('.rfm-marquee-container {\n overflow-x: hidden;\n display: flex;\n f`); `reference/scripts/16-0-2f-t-to5me9.js` at character 653 (`rfm-marquee-container`: `ss"),t.innerHTML=e,document.head.appendChild(t)}('.rfm-marquee-container {\n overflow-x: hidden;\n display: flex;\n f`); `reference/scripts/19-0qj-4u01atmwr.js` at character 15014 (`rfm-marquee-container`: `ss"),t.innerHTML=e,document.head.appendChild(t)}('.rfm-marquee-container {\n overflow-x: hidden;\n display: flex;\n f`).

## Moving scenes (filmed)

### 2. Scripted div: 5 moving parts (transform)

- **Film:** `reference/motion/films/01-scripted-section.jpg` (captions are ms).
- **Element:** `main > section.dark.bg-dark:nth-of-type(3) > div.max-w-content.mx-auto > div.col.gap-8:nth-of-type(2)` in section `04-section`.
- `main > section.dark.bg-dark:nth-of-type(3) > div.max-w-content.mx-auto > div.col.gap-8:nth-of-type(2)` `transform` starts 985 ms after load, 9 changes over 150 ms (load): `translateY(11.0894px)` → `none`. All samples are in `motion.json` `recorded`.
- **In the code:** `reference/scripts/08-0k176sijols6f.js` at character 28677 (`max-w-content`: `children:(0,i.jsx)("div",{className:(0,a.default)("max-w-content mx-auto px-4 py-10 md:py-16 2xl:px-32",c),children:d})}`); `reference/scripts/16-0-2f-t-to5me9.js` at character 9351 (`max-w-content`: `children:(0,a.jsx)("div",{className:(0,i.default)("max-w-content mx-auto px-4 py-10 md:py-16 2xl:px-32",c),children:u})}`); `reference/scripts/17-0njaa-g-ow9n.js` at character 119794 (`max-w-content`: `>{e.disconnect()}},[]),(0,t.jsx)("div",{className:"max-w-content mx-auto hidden h-0 2xl:block",children:(0,t.jsx)("div",`).

### 3. Scripted div: 4 moving parts (width, height)

- **Film:** `reference/motion/films/02-scripted-section.jpg` (captions are ms).
- **Element:** `main > section:nth-of-type(5) > div.max-w-content.mx-auto > div.min-h-120:nth-of-type(2) > div.col.gap-16` in section `06-section`.
- **In the code:** `reference/scripts/09-07ycgi5pknzis.js` at character 61691 (`min-h-120`: `InView)(A);return(0,n.jsx)("div",{ref:A,className:"min-h-120",children:t&&(0,n.jsx)(p,{sections:x})})}A.s(["EnterpriseRe`); `reference/scripts/03-0x4dgj-8pzyw0.js` at character 106116 (`col`: `mg":case"link":case"area":case"base":case"br":case"col":case"embed":case"hr":case"keygen":case"meta":case"param":case"so`); `reference/scripts/07-0z5mzonsjn5c.js` at character 78701 (`col`: `{closeToast:t}){return(0,e.jsxs)("div",{className:"col gap-2 text-sm",children:[(0,e.jsx)("p",{children:"This website us`).

### 4. Loop: scroll

- **Film:** `reference/motion/films/03-loop-section.jpg` (captions are ms).
- **Element:** `div.col:nth-of-type(2) > div.relative.mb-4:nth-of-type(1) > div.absolute.inset-x-0:nth-of-type(1) > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(1)` in section `05-section`.
- **In the code:** `reference/scripts/08-0k176sijols6f.js` at character 15014 (`rfm-marquee-container`: `ss"),t.innerHTML=e,document.head.appendChild(t)}('.rfm-marquee-container {\n overflow-x: hidden;\n display: flex;\n f`); `reference/scripts/16-0-2f-t-to5me9.js` at character 653 (`rfm-marquee-container`: `ss"),t.innerHTML=e,document.head.appendChild(t)}('.rfm-marquee-container {\n overflow-x: hidden;\n display: flex;\n f`); `reference/scripts/19-0qj-4u01atmwr.js` at character 15014 (`rfm-marquee-container`: `ss"),t.innerHTML=e,document.head.appendChild(t)}('.rfm-marquee-container {\n overflow-x: hidden;\n display: flex;\n f`).

### 5. Loop: scroll

- **Film:** `reference/motion/films/04-loop-section.jpg` (captions are ms).
- **Element:** `div.col:nth-of-type(2) > div.relative.mb-4:nth-of-type(1) > div.absolute.inset-x-0:nth-of-type(1) > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(2)` in section `05-section`.
- **In the code:** `reference/scripts/08-0k176sijols6f.js` at character 15014 (`rfm-marquee-container`: `ss"),t.innerHTML=e,document.head.appendChild(t)}('.rfm-marquee-container {\n overflow-x: hidden;\n display: flex;\n f`); `reference/scripts/16-0-2f-t-to5me9.js` at character 653 (`rfm-marquee-container`: `ss"),t.innerHTML=e,document.head.appendChild(t)}('.rfm-marquee-container {\n overflow-x: hidden;\n display: flex;\n f`); `reference/scripts/19-0qj-4u01atmwr.js` at character 15014 (`rfm-marquee-container`: `ss"),t.innerHTML=e,document.head.appendChild(t)}('.rfm-marquee-container {\n overflow-x: hidden;\n display: flex;\n f`).

## Going from page to page

### 6. / → /pricing (the `Pricing` link)

- **How the address changes:** history.pushState, no page load: the script swaps the content itself (a client-side router).
- **Takes:** 125 ms from the click until the last change.
- **In order:**
  1. 119 ms: `div.max-w-content.mx-auto > div.mt-16.hidden:nth-of-type(2) > div.col.w-full > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(2)` `--duration` `0s` → `86.4s`
  1. 119 ms: `div.max-w-content.mx-auto > div.mt-16.hidden:nth-of-type(2) > div.col.w-full > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(3)` `--duration` `0s` → `86.4s`
  1. 119 ms: `main > div.max-w-content.mx-auto > div` `height` `(unset)` → `9296px`
  1. 125 ms: `div.max-w-content.mx-auto > div.mt-16.hidden:nth-of-type(2) > div.col.w-full > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(2)` `--play` `paused` → `running`
  1. 125 ms: `div.max-w-content.mx-auto > div.mt-16.hidden:nth-of-type(2) > div.col.w-full > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(3)` `--play` `paused` → `running`
  1. 125 ms: `section.bg-noise.bg-grid:nth-of-type(1) > div.max-w-content.mx-auto > div.mt-16.hidden:nth-of-type(2) > div.col.w-full > div.rfm-marquee-container:nth-of-type(2)` `--pause-on-hover` `paused` → `running`
  1. 125 ms: `section.bg-noise.bg-grid:nth-of-type(1) > div.max-w-content.mx-auto > div.mt-16.hidden:nth-of-type(2) > div.col.w-full > div.rfm-marquee-container:nth-of-type(2)` `--pause-on-click` `paused` → `running`
- **Film:** `reference/motion/transitions/01-to-pricing.jpg` (frames from the click, captioned with ms).
- **In the code:** `reference/scripts/08-0k176sijols6f.js` at character 15014 (`rfm-marquee-container`: `ss"),t.innerHTML=e,document.head.appendChild(t)}('.rfm-marquee-container {\n overflow-x: hidden;\n display: flex;\n f`); `reference/scripts/16-0-2f-t-to5me9.js` at character 653 (`rfm-marquee-container`: `ss"),t.innerHTML=e,document.head.appendChild(t)}('.rfm-marquee-container {\n overflow-x: hidden;\n display: flex;\n f`); `reference/scripts/19-0qj-4u01atmwr.js` at character 15014 (`rfm-marquee-container`: `ss"),t.innerHTML=e,document.head.appendChild(t)}('.rfm-marquee-container {\n overflow-x: hidden;\n display: flex;\n f`).

### 7. /pricing → /docs (the `Docs` link)

- **How the address changes:** a normal page load.
- **Takes:** 2172 ms from the click until the last change.
- **Film:** `reference/motion/transitions/02-to-docs.jpg` (frames from the click, captioned with ms).

## Hovering (what scripts do; CSS hover rules are in styles.css)

### 8. Hovering `div.row.items-center`

- **Text typewriter:** `div.max-w-content.mx-auto > div.col.relative:nth-of-type(2) > h1.typo-heading-md.max-w-2xl > span.relative:nth-of-type(2) > span.whitespace-pre-wrap:nth-of-type(1)` runs `Inf` → `Infe` → `Infer` → `Infere` → `Inferen` over 604 ms.
- **Film:** `reference/motion/hovers/01-div-row-items-center.jpg`.
- **In the code:** `reference/scripts/07-0z5mzonsjn5c.js` at character 16651 (`relative`: `x)("div",{children:(0,e.jsx)(s.default,{className:"relative transition-transform group-hover:translate-x-1"})}),o,"ghost`); `reference/scripts/09-07ycgi5pknzis.js` at character 1792 (`relative`: `=>{e=!1}},[A,s,r,a]),(0,t.jsxs)("span",{className:"relative",children:[(0,t.jsx)("span",{ref:r,className:"whitespace-pre`); `reference/scripts/18-0jw7bp1qj9-p.js` at character 15895 (`relative`: `{start:e,...r}){return(0,t.jsxs)("div",{className:"relative",children:[(0,t.jsx)("input",{...r,className:(0,i.default)("`).

## Text that changes in place

### 9. `div.max-w-content.mx-auto > div.col.relative:nth-of-type(2) > h1.typo-heading-md.max-w-2xl > span.relative:nth-of-type(2) > span.whitespace-pre-wrap:nth-of-type(1)`: a scramble, on its own

- **Sequence:** `Inf` → `In` → `I` → `L` → `LL` → `LLM` → `LLMs` (1052 ms).
- **How:** each frame, show the final text with the not-yet-settled letters replaced by random characters, settling one more letter every few frames from left to right.
- **In the code:** `reference/scripts/07-0z5mzonsjn5c.js` at character 16651 (`relative`: `x)("div",{children:(0,e.jsx)(s.default,{className:"relative transition-transform group-hover:translate-x-1"})}),o,"ghost`); `reference/scripts/09-07ycgi5pknzis.js` at character 1792 (`relative`: `=>{e=!1}},[A,s,r,a]),(0,t.jsxs)("span",{className:"relative",children:[(0,t.jsx)("span",{ref:r,className:"whitespace-pre`); `reference/scripts/18-0jw7bp1qj9-p.js` at character 15895 (`relative`: `{start:e,...r}){return(0,t.jsxs)("div",{className:"relative",children:[(0,t.jsx)("input",{...r,className:(0,i.default)("`).

## Following the pointer

### 10. `section.dark.bg-dark:nth-of-type(6) > div.max-w-content.mx-auto > div.relative.h-16:nth-of-type(3) > div.row.h-full > button.transition-colors:nth-of-type(7)` answers to the pointer

- `class` `+hover:text-light/90 +text-light/30 -text-green` → `+hover:text-light/90 +text-light/30 -text-green` over 1 frames.
- **In the code:** `reference/scripts/07-0z5mzonsjn5c.js` at character 78899 (`row`: `preferences below."}),(0,e.jsxs)("div",{className:"row items-center gap-2",children:[(0,e.jsx)(s,{onClick:()=>{o.default`); `reference/scripts/08-0k176sijols6f.js` at character 25790 (`row`: `:py-4",children:(0,t.jsxs)("div",{ref:g,className:"row h-full items-center gap-7 overflow-hidden",children:[(0,t.jsx)("b`); `reference/scripts/09-07ycgi5pknzis.js` at character 787 (`row`: `shadow-2xl",children:[(0,t.jsxs)("div",{className:"row items-center gap-1 rounded-t bg-black p-2 font-bold",children:[(0`).

### 11. `section.dark.bg-dark:nth-of-type(6) > div.max-w-content.mx-auto > div.relative.h-16:nth-of-type(3) > div.row.h-full > button.transition-colors.text-green:nth-of-type(8)` answers to the pointer

- `class` `+text-green -hover:text-light/90 -text-light/30` → `+text-green -hover:text-light/90 -text-light/30` over 1 frames.
- **In the code:** `reference/scripts/07-0z5mzonsjn5c.js` at character 78899 (`row`: `preferences below."}),(0,e.jsxs)("div",{className:"row items-center gap-2",children:[(0,e.jsx)(s,{onClick:()=>{o.default`); `reference/scripts/08-0k176sijols6f.js` at character 25790 (`row`: `:py-4",children:(0,t.jsxs)("div",{ref:g,className:"row h-full items-center gap-7 overflow-hidden",children:[(0,t.jsx)("b`); `reference/scripts/09-07ycgi5pknzis.js` at character 787 (`row`: `shadow-2xl",children:[(0,t.jsxs)("div",{className:"row items-center gap-1 rounded-t bg-black p-2 font-bold",children:[(0`).

## CSS animations (rules and @keyframes in styles.css)

- `div.max-w-content.mx-auto > div.col.relative:nth-of-type(2) > h1.typo-heading-md.max-w-2xl > span.relative:nth-of-type(2) > span.animate-blink.border-dark:nth-of-type(2)`: `blink` 1s `steps(1)` infinite.
- `div.max-w-content.mx-auto > div.mt-12:nth-of-type(3) > div.col.w-full > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(2)`: `scroll` 86.4s `linear` infinite.
- `div.max-w-content.mx-auto > div.mt-12:nth-of-type(3) > div.col.w-full > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(3)`: `scroll` 86.4s `linear` infinite.
- `div.col.gap-32:nth-of-type(4) > div.grid.grid-cols-1:nth-of-type(1) > div.col.relative:nth-of-type(1) > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(1)`: `scroll` 19.2s `linear` infinite.
- `div.col.gap-32:nth-of-type(4) > div.grid.grid-cols-1:nth-of-type(1) > div.col.relative:nth-of-type(1) > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(2)`: `scroll` 19.2s `linear` infinite.
- `div.col.gap-32:nth-of-type(4) > div.grid.grid-cols-1:nth-of-type(1) > div.col.relative:nth-of-type(1) > div.rfm-marquee-container.mb-5:nth-of-type(5) > div.rfm-marquee:nth-of-type(1)`: `scroll` 17.28s `linear` infinite.
- `div.col.gap-32:nth-of-type(4) > div.grid.grid-cols-1:nth-of-type(1) > div.col.relative:nth-of-type(1) > div.rfm-marquee-container.mb-5:nth-of-type(5) > div.rfm-marquee:nth-of-type(2)`: `scroll` 17.28s `linear` infinite.
- `div.col:nth-of-type(2) > div.relative.mb-4:nth-of-type(1) > div.absolute.inset-x-0:nth-of-type(1) > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(1)`: `scroll` 424s `linear` infinite.
- `div.col:nth-of-type(2) > div.relative.mb-4:nth-of-type(1) > div.absolute.inset-x-0:nth-of-type(1) > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(2)`: `scroll` 424s `linear` infinite.
- `div.col:nth-of-type(2) > div.relative.mb-4:nth-of-type(1) > div.absolute.inset-x-0:nth-of-type(2) > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(1)`: `scroll` 104s `linear` infinite.
- `div.col:nth-of-type(2) > div.relative.mb-4:nth-of-type(1) > div.absolute.inset-x-0:nth-of-type(2) > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(2)`: `scroll` 104s `linear` infinite.
- `div.col:nth-of-type(2) > div.relative.mb-4:nth-of-type(1) > div.absolute.inset-x-0:nth-of-type(3) > div.rfm-marquee-container:nth-of-type(2) > div.rfm-marquee:nth-of-type(1)`: `scroll` 304s `linear` infinite.

## The page's own code

The scripts the page ran are in `reference/scripts/` (20 files), so you can read exactly how each effect is made. Don't paste them in whole: rebuild each effect in the project's own code, following the recipe and the source together.
