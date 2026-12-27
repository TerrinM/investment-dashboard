# Investment dashboard

A static page (`site/`), a program that gathers its figures (`update/`), and a GitHub workflow that runs the program every morning and puts the page online. No framework, no build step, no packages. Node 22.

## Rules

- The page loads nothing from other sites and sends nothing anywhere. No accounts, keys or paid data.
- Everything on the page is in short, plain words. ≈ marks an estimate and – means not available: never fill a gap with a guess.
- One dark theme. Colours are in `:root` and `.c0` to `.c5` in `site/style.css`. A company keeps its colour when others are switched off. Six companies at most.
- Figures come from `data.sec.gov` only, at fewer than ten requests a second, with the client name `financial-dashboard/1.0`. `www.sec.gov` refuses automated reading: leave it alone. Never put anyone's name or email address in a request.
- Share prices come from IEX's daily files, which are free, need no account and may be shown to others if IEX is named in exactly the words of `#credit` in `site/index.html`. Keep those words and their link. A price someone types stays on their device and counts until a newer one comes in.
- IEX's website allows ordinary programs and asks AI assistants to stay out. Let the GitHub run read it, and don't open the site or its files yourself.

## Working on it

- Write a failing test first, then the change. Work expected figures out by hand from the companies' filings.
- `npm test` takes two seconds. `npm run test:page` uses the page in a real browser, needs Playwright and takes about a minute. Look at the page too, at 1440, 720 and 390 pixels wide.
- Tests use the frozen figures in `test/figures`, so new quarters never break them. Only `npm run check` reads `site/data`, before new figures go online.
- A new file in `site/` has to be added to `KEPT` in `site/sw.js`, which keeps the page for opening without a connection. A test checks this.
- After changing the look, run `node art/draw.mjs` to draw the pictures again.
- The workflow commits new figures to `main` every morning: pull before you push.

## The figures

- `update/extract.mjs` turns one company's SEC file into quarters. It handles fourth quarters (year minus nine months), restated figures, figures under the wrong dates, share splits and companies that changed their SEC number. Most of `test/extract.test.mjs` is about real companies that got one of these wrong at first.
- It also puts right what other figures show to be wrong: signs (`signs()`, from the change in cash and running totals), share counts in thousands or millions, and investment companies that file investment income per share as earnings per share. Before a change to these rules, build the figures of all companies with the old and the new code and read through the differences: a rule that helps one company easily harms three others.
- Sales are filed under many names. Where a report has several, `totalLabels()` finds the total by costs plus profit; `TOTAL` has the one company set by hand. A company that lets its buildings and names no total (Camden Property) has its rent, a bank without a total its net interest income plus its other income (end of `repaired()`).
- `node update/update.mjs --only MSFT,AAPL` checks a few companies and leaves the rest alone. `--new` looks for companies that aren't on the list yet, as every Sunday run does. `--from FOLDER` builds everything from SEC files that are already on disk.
- `update/prices.mjs` reads the file of each trading day since the last one (network packets, 4 to 10 GB) as it comes in and keeps every company's last trade in regular hours in `site/data/prices.json`. A company without a trade that day keeps its older price for up to 30 days. If the step fails, the morning run goes on with the prices of the day before.
- The last report still has the old number of shares, so whatever happens to them afterwards has to be allowed for, or said:
  - Splits: a price that jumps by more than 40% overnight is held against what the company told the SEC around that day (`judge()`), and the answer goes into `splits` in `prices.json`: new shares for one old one, 0 when a part of the company left, null when nobody can tell. Open cases are asked again for ten days (`watch`). Stock dividends of a few percent are too small to notice and are added there by hand. `splitSince()` in `site/metrics.js` uses them until the next report.
  - Large purchases and sales: `dealt()` in `update/update.mjs` notes them as `deal`. When new shares may have paid for one, the market value is left out until they are counted. For well-known companies the new count can be typed into `COUNTS` in `update/counts.mjs`, from the news of the day; the third entry marks it as an estimate.
  - A company that was bought leaves the list once it no longer trades (`bought()`).
- How many shares there are (`so` in a record: millions, the day, and 1 if a part was worked out) comes from the front page of the last report. Where that counts each kind of share on its own, it is the total on the balance sheet, if that is no less than 92% of the plain average, then the average with options. `update/counts.mjs` has what none of these give:
  - `COUNTS`: several kinds of shares, added up by hand.
  - `OWNERS`: companies such as Interactive Brokers, a large part of which belongs to owners whose shares aren't listed. Sales, debt and cash are those of all owners, so the market value must be too. `extract.mjs` finds such companies by others' part of profit or equity (15% or more) and sets `others`: `"in"` when the count covers them, `"out"` when nobody knows. With `"out"` the page leaves the market value out and says why. To put that right, add up all owners' shares from the front page or the notes of the last report and type them into `OWNERS`.
  - `PARTS`: ordinary companies whose partners own a part of single subsidiaries. If one of them is marked `"out"` by mistake, its SEC number belongs here.
  - A count typed in is used until a report brings a newer one, and shown with ≈ once it is older than the last quarter's end. So look through the oldest ones about once a year.
- A percentage above 10,000% and a price above 1,000 times sales are left out (`beside()` and `valuation()` in `site/metrics.js`): they are measured against next to nothing, say nothing and don't fit on the page.
- Names come from the SEC in capitals. `update/names.mjs` turns them into the way people write them; a name it gets wrong goes into `NAMES` there, with a line in `test/names.test.mjs`.
- Known gaps: some companies with several kinds of shares have no earnings per share in the SEC's file, banks and many drug makers no operating income, and banks no capital spending.
