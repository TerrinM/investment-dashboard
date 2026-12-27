// What is known about companies' shares by hand, by SEC number: the SEC's files count each kind of share on its own, without saying of which kind it speaks, and these companies give no total.
// [millions of shares, the day they were counted, and 1 if a part of them had to be worked out]. Used until a report brings a newer count; one older than the last quarter's end is shown with ≈.

/** Several kinds of shares, added up in the kind that is listed, from the front page or the text of their reports. */
export const COUNTS = {
  1067983: [2128.35, "2026-09-30"], 1403161: [1867, "2026-09-30"], 47111: [200.926, "2026-07-27"], 16918: [172.198, "2026-04-17"], 1937926: [1597.878, "2026-11-05"], 96223: [189.1, "2026-08-31"], 317540: [66.564, "2026-07-24"], 922621: [52.29, "2026-10-23"], 1319161: [521.616, "2026-05-04"], 1703056: [730.559, "2026-07-23"],      // Berkshire Hathaway, Visa, Hershey, Constellation Brands, Brookfield Asset Management, Jefferies, Coca-Cola Consolidated, Erie Indemnity, Warner Music, ADT
  25475: [48.53, "2026-06-30"],      // Crawford
  1772921: [16.92, "2026-11-20"],      // OneWater Marine
  800457: [37.053, "2026-06-30"],      // Donegal Group
  1925062: [50.764, "2026-08-10"],      // Forbright
  43920: [46.168, "2026-07-27"],      // Greif
  1726173: [0.637, "2026-08-06"],      // Biglari Holdings
  50493: [18.994, "2026-02-03"],      // Ingles Markets
  216085: [15.594, "2026-11-03"],      // Havertys
  729580: [14.439, "2026-07-31"],      // BEL Fuse
  1687187: [62.7, "2026-06-30", 1],      // Ramaco Resources
  74046: [14.488, "2026-05-31"],      // Oil-Dri Corp of America
  1821534: [30.203, "2026-08-03"],      // Exodus Movement
  2090646: [79.487, "2026-08-17"],      // Boost Run
  103595: [14.752, "2026-03-04"],      // Village Super Market
  1740604: [115.959, "2026-05-07"],      // BitGo
  1637207: [79.443, "2026-05-04"],      // Planet Fitness
  1693736: [253.376, "2026-08-07"],      // EquipmentShare.com
  1806837: [162.218, "2026-07-31"],      // Vertex
  1830043: [153.6, "2026-10-12", 1],      // Bumble: the average of the listed ones, 132.421, and the 21.2 its founder swapped for them that day
  // large purchases and reorganizations since the last report: its count and the new shares, from the news of the day
  55785: [613.7, "2026-11-02"], 96021: [583.8, "2026-12-16"], 1451505: [2174.9, "2026-12-01"], 1130464: [136.8, "2026-11-16"],      // Kimberly-Clark: 332.614 + 281.1 for Kenvue. Sysco: 492.271 + 91.5 for Jetro. Transocean: 1,116.922 + 1,058 for Valaris. Bright Horizon Energy: 76.525 + 0.98 for each of NorthWestern's 61.524
  1819994: [674.5, "2026-12-17"], 1824502: [941.7, "2026-12-02"], 1376139: [122.7, "2026-12-15"], 2041610: [5040, "2026-11-11"],      // Rocket Lab: 632.021 + 0.4 for each of Iridium's 106.158. Archer: 786.4 + 155.3 for Boeing's Wisk. CVR Energy: all after two refineries. Skydance: the cover of its report, after Warner Bros. Discovery
  1754301: [567.1, "2026-11-06", 1], 1625297: [207.6, "2026-11-02", 1], 1750: [46, "2026-12-22", 1], 1717115: [194.3, "2026-12-01", 1], 1824920: [468.6, "2026-12-22", 1],      // Fox: 421 on average + 0.9799 for each of Roku's 149.1. Supernus: Indivior's 118.035 + 1.5401 for each of the old Supernus's 58.164 of June. AAR: 40.194 + $780 million worth for MRO. Tempus: 181.3 + $900 million worth for Personalis. IonQ: 432.463 + $1.15 billion worth for Elisity + 3.45
  1603923: [72.47, "2026-11-13"], 1173420: [438.816, "2026-12-01"], 2029118: [63.422, "2026-12-01"], 1825088: [90.6, "2026-10-20", 1],      // no new shares: Weatherford and NovaGold only have a new parent company, Infinity Natural Resources has made its two kinds of shares one, Dream Finders paid for Beazer in cash
};

/** Companies a large part of which belongs to owners whose shares aren't listed: they hold them in the company below the listed one, which reports all of its sales, debt and cash. All owners' shares together. */
export const OWNERS = {
  1393818: [1228.769, "2025-12-31"],      // Blackstone
  1063761: [379.3, "2026-06-30", 1],      // Simon Property Group: 323.56 are 85.3%
  1690820: [1100.464, "2026-07-27"],      // Carvana
  1091667: [165, "2026-08-20", 1],      // Charter: the 46.2 for Cox are 26% of all, less 12.6 for its preferred units
  1381197: [1696.354, "2026-03-31"],      // Interactive Brokers
  1758730: [234.13, "2026-06-30"],      // Tradeweb Markets
  1973266: [188.9, "2026-09-30", 1],      // TKO: 116.159 of one kind are 61.5%
  2046386: [1314.707, "2026-08-03"],      // Medline
  1823945: [1559.092, "2026-07-24"],      // Blue Owl Capital
  1780312: [390.11, "2026-11-05"],      // AST SpaceMobile
  1176948: [329.847, "2026-05-05"],      // Ares Management
  1849253: [251.581, "2026-10-26"],      // Ryan Specialty
  1866581: [174.648, "2026-04-30"],      // Dutch Bros
  1484769: [108.477, "2026-06-30"],      // FuboTV
  1433642: [55.764, "2026-09-30"],      // Hamilton Lane
  2052568: [108.038, "2026-03-24"],      // Legence
  2100805: [306.541, "2026-09-30", 1],      // Janus Living: 187.223 when it was listed + 43.4 sold since + 75.918 of Healthpeak
  1796022: [119.344, "2026-05-20"],      // StepStone Group
  1789832: [206.178, "2026-03-31"],      // Hess Midstream
  2074176: [361.22, "2026-10-30"],      // Viper Energy
  1596967: [78.04, "2026-10-22"],      // Moelis
  1626115: [42.7, "2026-09-30", 1],      // PJT Partners: the average of the quarter with all partners
  2065636: [202.709, "2026-11-09"],      // SOLV Energy
  1781755: [139.498, "2026-07-24"],      // Baldwin Insurance Group
  1574197: [148.417, "2026-03-31"],      // Five Point
  1859392: [390.889, "2026-08-07"],      // Galaxy Digital
  1592386: [155.086, "2026-04-24"],      // Virtu Financial
  1859836: [63.195, "2026-08-12"],      // Yesway
  1699136: [80.181, "2026-10-28"],      // Cactus
  1567683: [205.275, "2026-09-30"],      // Clearway Energy
  2080126: [304.429, "2026-03-09"],      // Forgent Power Solutions
  1726978: [35.536, "2026-09-30"],      // Goosehead Insurance
  1653653: [105.522, "2026-10-30"],      // Red Rock Resorts
  1856314: [131.298, "2026-10-30"],      // Clear Secure
  2088896: [406.366, "2026-06-01"],      // X-Energy
  2065708: [112.99, "2026-09-30"],      // Andersen Group
  2064947: [123.456, "2026-05-06"],      // WaterBridge Infrastructure
  1692787: [162.396, "2026-09-30"],      // Kinetik
  1840776: [347.067, "2026-09-30"],      // Hagerty
  2024218: [20.308, "2026-08-07"],      // Summit Midstream
  2110117: [124.178, "2026-09-30"],      // ITG
  1793659: [230.604, "2026-10-28"],      // Rush Street Interactive
  1844452: [232.4, "2026-11-18", 1],      // Intuitive Machines: from a broker's page
  1838615: [155.943, "2026-08-07"],      // AlTi Global
  2079999: [42.867, "2026-05-08"],      // Cardinal Infrastructure Group
  1982518: [50.801, "2026-09-30"],      // Smith Douglas Homes
  1689796: [71.537, "2026-09-30"],      // JBG SMITH Properties
  1669779: [103.295, "2026-07-24"],      // Camping World
  1644378: [32.058, "2026-01-30"],      // RMR Group
  1697500: [73.542, "2026-04-27"],      // Solaris Energy Infrastructure
  1665988: [83.535, "2026-04-27"],      // Bioventus
  1868941: [184.596, "2026-07-31"],      // Fluence Energy
  1925283: [103.836, "2026-09-30"],      // Lincoln International
  2021880: [43.934, "2026-07-31"],      // HMH
  1995807: [77.085, "2026-08-05"],      // LandBridge
  1783398: [1606.961, "2026-09-30"],      // UWM
  1603145: [193.2, "2026-03-31", 1],      // XPLR Infrastructure: 94.273 are 48.8%
  2110105: [263.308, "2026-08-13"],      // Quantinuum
  1843973: [109.363, "2026-09-30", 1],      // flyExclusive: the average of the listed ones + 49.93
  2110029: [219.4, "2026-11-09"],      // ERock
  2104882: [129.62, "2026-06-23"],      // EagleRock Land
  1921603: [30.419, "2026-11-12"],      // WhiteHawk Minerals
  1828791: [66.499, "2026-09-30"],      // Viant Technology
  1934114: [38.625, "2026-05-07"],      // Suja Life
  1823239: [259.674, "2026-07-31"],      // Maravai LifeSciences
  1821159: [314.9, "2026-10-29"],      // EVgo
  1842279: [174.757, "2026-08-06", 1],      // OPAL Fuels: one of the kinds counted in 2025
  2007596: [54.052, "2026-08-05"],      // TWFG
  1823587: [81.626, "2026-08-31", 1],      // Sky Harbour Group: 76.161 in March and those sold since
  1831631: [337.824, "2026-05-04"],      // loanDepot
  1822966: [429.8, "2026-09-30"],      // Nuscale Power
  1657788: [107.888, "2025-11-06"],      // Kimbell Royalty Partners
};

/** Companies whose partners own a part of single subsidiaries, malls or ships, which gives them no shares in the company itself. */
export const PARTS = new Set([
  1564708, 1324424, 2007855, 1051512, 1022321, 1680062, 1841968, 1488139, 1712184, 1628063, 105016, 1360901, 1094831, 1560385, 1468174, 1056288, 1109354, 1874178, 1570585, 2078416, 1494582, 1005731, 1783879, 1400891, 1805284, 1830081, 2068385, 1746618, 1499832, 1041657, 1802255, 2098430, 1997350, 1841925, 1258602, 1415404, 357294,      // News Corp, Expedia, Venture Global, TDS, Genesis Energy, ACM Research, Ridgepost Capital, Ameresco, Liberty Latin America, Seritage Growth Properties, Watsco, Evercore, BGC Group, Liberty Media, Hyatt Hotels, Federated Hermes, Bruker, Rivian, Liberty Global, Liberty Live, Boston Omaha, IDT, Robinhood, iHeartMedia, Rocket, RUM Group, SharonAI, Revolve Group, Townsquare Media, Urban One, Guardian Pharmacy Services, Madison Air Solutions, Accelerant, indie Semiconductor, Nelnet, EchoStar, Hovnanian Enterprises
]);

/** Foreign companies whose listed share is a certificate for several of the ordinary shares their reports count: BeOne, Zai Lab, Amarin. */
export const ADS = { 1651308: 13, 1704292: 10, 897448: 20 };
