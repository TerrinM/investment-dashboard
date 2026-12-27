# Investment dashboard

**Open it: https://terrinm.github.io/investment-dashboard/**

Compare the finances of about 2,900 companies listed in the U.S.: five years of sales, profit, cash and value, by quarter, by year or year to date. It works in any browser on a phone or a computer, needs no account, and can be installed as an app.

![Microsoft, Apple and Nvidia compared](site/screen-wide.png)

## Sharing and installing

Press **Share** in the dashboard. The link opens on the same companies, dates and charts that you are looking at. The same panel says how to install the dashboard as an app on the device you are using. Without a connection it still opens, with the figures from your last visit.

## How it stays up to date

Every morning GitHub runs a [small program](.github/workflows/dashboard.yml). It asks the U.S. Securities and Exchange Commission (SEC) which companies have filed a new quarterly or annual report, works out the new figures, brings in the share prices of the last trading day, checks everything and puts the page online again. Nothing has to be done by hand.

The **Actions** tab shows every run. To start one right away: **Actions**, **Dashboard**, **Run workflow**.

A share price is the company's last trade of the day on IEX, a U.S. stock exchange that gives away its records the morning after. It can differ a little from the official closing price. Anyone can type in a price of their own, which stays on their device and counts until a newer one comes in.

> Data provided for free by IEX. By accessing or using IEX Historical Data, you agree to the [IEX Historical Data Terms of Use](https://www.iex.io/legal/hist-data-terms).

## What is in here

| Folder | What it holds |
| --- | --- |
| `site` | The page itself. `site/data` holds the figures. |
| `update` | The programs that turn the SEC's files into figures and bring in the share prices |
| `test` | Checks that run before anything goes online |
| `art` | Draws the icons and pictures |

To try it on a computer, install [Node](https://nodejs.org) 22 or later and run `npm start` in this folder. `npm test` runs the checks, `npm run update` looks for new reports and `npm run prices` brings in share prices, for which it reads a file of 4 to 10 GB without keeping it.

## Where the figures come from

From the quarterly and annual reports that companies file with the SEC. They are gathered automatically and can contain mistakes, so check a company's own report before you act on them. This is information, not investment advice.

How they are worked out:

- **Fourth quarter.** Companies file three quarterly reports and one for the whole year, so the fourth quarter is the year minus the other three. Earnings per share can't be subtracted that way and are worked out from profit and share count. Tried on 7,660 fourth quarters that companies did publish, 88 in 100 come out within a cent and 99 in 100 within 25 cents.
- **Corrections.** When a later report changes an older figure, the newest one counts. Share counts and earnings per share follow later share splits.
- **After a sale.** When a company sells a part of itself, later reports leave that part out of older quarters, sometimes for sales only. Costs and profits that still include it are then left out, because they don't belong beside those sales.
- **Slips in the reports.** A missing minus sign, a misplaced decimal point or shares counted in thousands are put right only where other figures in the company's own reports show it. Now and then a report gives a figure under the wrong dates, such as last summer's loss as last winter's: then the earlier report counts.
- **Revenue** is the total a company gives. Where a landlord such as Camden Property gives none, it is the rent; for a bank without a total, it is net interest income plus other income.
- **Net income** is the part that belongs to the company's own shareholders.
- **Percentages above 10,000%** are left out, because the figure they are measured against is next to nothing.
- **Market value** is the share price times the number of shares in the company's last report. Some companies, such as Interactive Brokers, also have owners whose shares aren't listed on an exchange. Those are counted too, because the company's sales and debt include their part. When a company splits its shares after that, the program notices the jump in the price and allows for it. After a large purchase or sale, whatever no longer goes together is marked with ≈ or left out until the next report, and a note under the table says so.

The lettering is IBM Plex Sans, used under the [SIL Open Font License](site/fonts/LICENSE.txt).
