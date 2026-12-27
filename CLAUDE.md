# Investment dashboard

A static page (`site/`), a program that gathers its figures (`update/`), and a GitHub workflow that runs the program every morning and puts the page online. No framework, no build step, no packages. Node 22.

## Rules

- The page loads nothing from other sites and sends nothing anywhere. No accounts, keys or paid data.
- Everything on the page is in short, plain words. ≈ marks an estimate and – means not available: never fill a gap with a guess.
- One dark theme. Colours are in `:root` and `.c0` to `.c5` in `site/style.css`. A company keeps its colour when others are switched off. Six companies at most.
- Figures come from `data.sec.gov` only, at fewer than ten requests a second, with the client name `financial-dashboard/1.0`. `www.sec.gov` refuses automated reading: leave it alone. Never put anyone's name or email address in a request.
- Share prices are typed in by each person and stay on their device. The starting prices are `PRICES` in `site/app.js`.

## Working on it

- Write a failing test first, then the change. Work expected figures out by hand from the companies' filings.
- `npm test` takes two seconds. `npm run test:page` uses the page in a real browser, needs Playwright and takes about a minute. Look at the page too, at 1440, 720 and 390 pixels wide.
- Tests use the frozen figures in `test/figures`, so new quarters never break them. Only `npm run check` reads `site/data`, before new figures go online.
- A new file in `site/` has to be added to `KEPT` in `site/sw.js`, which keeps the page for opening without a connection. A test checks this.
- After changing the look, run `node art/draw.mjs` to draw the pictures again.
- The workflow commits new figures to `main` every morning: pull before you push.

## The figures

- `update/extract.mjs` turns one company's SEC file into quarters. It handles fourth quarters (year minus nine months), restated figures, share splits and companies that changed their SEC number. Most of `test/extract.test.mjs` is about real companies that got one of these wrong at first.
- `node update/update.mjs --only MSFT,AAPL` checks a few companies and leaves the rest alone.
- Known gaps: Visa and Berkshire Hathaway have no earnings per share or share count, banks and many drug makers no operating income, and banks no capital spending.
