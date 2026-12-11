import { getRedis } from "@/lib/redis";

export type RealEstateNewsItem = {
  title: string;
  summary: string;
  source: string;
  url: string;
  publishedAt: string;
  publishedAtTime?: string;
};

type NewsFetchMode = "fresh" | "cached";

const NEWS_CACHE_KEY = "juhong:homepage:real-estate-news:v3";
const NEWS_REVALIDATE_SECONDS = 60 * 60;
const NEWS_STALE_AFTER_MS = 48 * 60 * 60 * 1000;
const LTN_NEWS_PAGES = [
  "https://estate.ltn.com.tw/news",
  "https://estate.ltn.com.tw/thinking",
];
const NEXT_APPLE_PROPERTY_PAGE = "https://news.nextapple.com/realtime/property";
const NEXT_APPLE_PROPERTY_RSS = "https://news.nextapple.com/api/rss/category/property";

const fallbackNews: RealEstateNewsItem[] = [
  {
    title: "橋科利多再爆發！高雄新市鎮三期拍板 新案逼近5字頭",
    summary: "高雄新市鎮第三期開發案推進，橋頭科學園區周邊房市與生活圈發展持續受到關注。",
    source: "自由時報地產天下",
    url: "https://estate.ltn.com.tw/article/28489",
    publishedAt: "2026-07-23",
  },
  {
    title: "營建成本狂飆！建商喊「不蓋了」都更危老恐掀停擺潮",
    summary: "營建與人力成本上升，牽動全台都更危老案推動節奏，也影響後續供給與產品價格判斷。",
    source: "自由時報地產天下",
    url: "https://estate.ltn.com.tw/article/28490",
    publishedAt: "2026-07-22",
  },
  {
    title: "這項修法「保護租客」恐成最大傷害！專家：最後苦的還是租屋族",
    summary: "租賃政策與修法方向牽動全台租屋市場，後續仍須觀察房東供給、租客保障與市場成本變化。",
    source: "自由時報地產天下",
    url: "https://estate.ltn.com.tw/article/28488",
    publishedAt: "2026-07-22",
  },
];

const KAOHSIUNG_KEYWORDS = [
  "高雄",
  "橋頭",
  "橋科",
  "楠梓",
  "左營",
  "鼓山",
  "苓雅",
  "前鎮",
  "小港",
  "鳳山",
  "仁武",
  "大寮",
  "大社",
  "岡山",
  "鳥松",
  "三民",
  "新興",
  "前金",
  "鹽埕",
  "旗津",
  "林園",
  "亞灣",
  "農十六",
  "美術館",
  "澄清湖",
  "五甲",
  "南高雄",
  "北高雄",
];

const NATIONWIDE_KEYWORDS = [
  "全台",
  "全國",
  "台灣",
  "六都",
  "央行",
  "內政部",
  "財政部",
  "國稅局",
  "行政院",
  "立法院",
  "修法",
  "住宅政策",
  "租賃",
  "租客",
  "租屋族",
  "租金補貼",
  "社宅",
  "新青安",
  "限貸",
  "信用管制",
  "房貸",
  "利率",
  "房地合一",
  "囤房稅",
  "房屋稅",
  "地價稅",
  "營建成本",
  "空屋",
  "老屋",
  "買房族",
  "首購",
  "都更危老",
  "房價所得比",
];

const OTHER_LOCAL_MARKET_KEYWORDS = [
  "台中",
  "臺中",
  "北屯",
  "西屯",
  "七期",
  "新北",
  "淡水",
  "淡海",
  "北捷",
  "南港",
  "大湖公園",
  "林口",
  "三重",
  "板橋",
  "新店",
  "樹林",
  "土城",
  "中和",
  "永和",
  "汐止",
  "三峽",
  "鶯歌",
  "台北",
  "臺北",
  "北市",
  "雙北",
  "桃園",
  "桃捷",
  "蘆興埤",
  "青埔",
  "藝文",
  "龜山",
  "大園",
  "八德",
  "中壢",
  "新竹",
  "竹北",
  "台南",
  "臺南",
  "南市府",
  "南科",
  "平實重劃區",
  "嘉義",
  "雲林",
  "彰化",
  "苗栗",
  "宜蘭",
  "花蓮",
  "台東",
  "臺東",
  "屏東",
  "基隆",
  "南投",
  "澎湖",
  "金門",
  "馬祖",
];

const OVERSEAS_MARKET_KEYWORDS = [
  "日本",
  "赴日",
  "日圓",
  "東京",
  "大阪",
  "海外",
  "香港",
  "中國",
  "美國",
  "東南亞",
];

function decodeEntities(value: string) {
  return value
    .replaceAll("<![CDATA[", "")
    .replaceAll("]]>", "")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&nbsp;", " ");
}

function stripHtml(value: string) {
  return decodeEntities(value)
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeTitle(value: string) {
  return value.replace(/\s+/g, "").replace(/[｜|:：!-]/g, "").toLowerCase();
}

function normalizeNewsText(value: string) {
  return value.replace(/[\s，。！？、；：「」『』（）()【】\-]/g, "").toLowerCase();
}

function getTextSimilarity(first: string, second: string) {
  const firstText = normalizeNewsText(first);
  const secondText = normalizeNewsText(second);

  if (firstText.length < 12 || secondText.length < 12) {
    return 0;
  }

  const getChunks = (value: string) => {
    const chunks = new Set<string>();

    for (let index = 0; index <= value.length - 3; index += 1) {
      chunks.add(value.slice(index, index + 3));
    }

    return chunks;
  };
  const firstChunks = getChunks(firstText);
  const secondChunks = getChunks(secondText);
  const sharedCount = [...firstChunks].filter((chunk) => secondChunks.has(chunk)).length;

  return sharedCount / Math.min(firstChunks.size, secondChunks.size);
}

function removeDuplicateNews(items: RealEstateNewsItem[]) {
  return items.filter((item, index, allItems) =>
    allItems.slice(0, index).every((existingItem) =>
      existingItem.url !== item.url &&
      normalizeTitle(existingItem.title) !== normalizeTitle(item.title) &&
      getTextSimilarity(existingItem.summary, item.summary) < 0.62,
    ),
  );
}

function parsePublication(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return { publishedAt: "" };
  }

  const publishedAt = new Intl.DateTimeFormat("zh-TW", {
    year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Taipei",
  }).format(date).replaceAll("/", "-");

  return { publishedAt, publishedAtTime: date.toISOString() };
}

function fetchNewsResponse(url: string, mode: NewsFetchMode, headers: HeadersInit = {}, timeoutMs = 8000) {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("user-agent", "Mozilla/5.0 JuhongHomepage/1.0");
  if (mode === "fresh") requestHeaders.set("cache-control", "no-cache");

  return fetch(url, {
    ...(mode === "fresh"
      ? { cache: "no-store" }
      : { next: { revalidate: NEWS_REVALIDATE_SECONDS } }),
    headers: requestHeaders,
    signal: AbortSignal.timeout(timeoutMs),
  });
}

function readJsonString(html: string, key: string) {
  const match = html.match(new RegExp(`"${key}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`, "i"));

  if (!match) {
    return "";
  }

  try {
    return JSON.parse(`"${match[1]}"`);
  } catch {
    return decodeEntities(match[1]);
  }
}

function readXmlTag(xml: string, tagName: string) {
  const escapedTagName = tagName.replace(":", "\\:");
  const match = xml.match(new RegExp(`<${escapedTagName}[^>]*>([\\s\\S]*?)<\\/${escapedTagName}>`, "i"));

  return stripHtml(match?.[1] ?? "");
}

function trimSummary(value: string) {
  return value.length > 88 ? `${value.slice(0, 88)}…` : value;
}

function getPublishedTime(value: string) {
  const normalizedValue = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? `${value}T23:59:59+08:00`
    : value;
  const time = new Date(normalizedValue).getTime();

  return Number.isFinite(time) ? time : 0;
}

function isKaohsiungNews(item: Pick<RealEstateNewsItem, "title" | "summary">) {
  const text = `${item.title} ${item.summary}`;

  return KAOHSIUNG_KEYWORDS.some((keyword) => text.includes(keyword));
}

function isNationwideNews(item: Pick<RealEstateNewsItem, "title" | "summary">) {
  const text = `${item.title} ${item.summary}`;

  return NATIONWIDE_KEYWORDS.some((keyword) => text.includes(keyword));
}

function hasNationwideScope(text: string) {
  return /全[台臺國]|[五六七]都/.test(text);
}

function isOtherLocalTitle(item: Pick<RealEstateNewsItem, "title">) {
  return OTHER_LOCAL_MARKET_KEYWORDS.some((keyword) => item.title.includes(keyword));
}

function isOtherLocalNews(item: Pick<RealEstateNewsItem, "title" | "summary">) {
  const text = `${item.title} ${item.summary}`;

  return OTHER_LOCAL_MARKET_KEYWORDS.some((keyword) => text.includes(keyword));
}

function isOverseasMarketNews(item: Pick<RealEstateNewsItem, "title" | "summary">) {
  const text = `${item.title} ${item.summary}`;

  return OVERSEAS_MARKET_KEYWORDS.some((keyword) => text.includes(keyword));
}

function isAllowedNews(item: Pick<RealEstateNewsItem, "title" | "summary">) {
  if (isOverseasMarketNews(item)) {
    return false;
  }

  if (hasNationwideScope(item.title) && hasNationwideScope(item.summary)) {
    return true;
  }

  if (isOtherLocalTitle(item)) {
    return false;
  }

  if (isOtherLocalNews(item)) {
    return isKaohsiungNews({ title: item.title, summary: "" });
  }

  return isKaohsiungNews(item) || isNationwideNews(item);
}

function newsPriority(item: Pick<RealEstateNewsItem, "title" | "summary">) {
  if (isKaohsiungNews(item)) {
    return 2;
  }

  if (isNationwideNews(item)) {
    return 1;
  }

  return 0;
}

function compareNews(first: RealEstateNewsItem, second: RealEstateNewsItem) {
  const publishedDifference = getPublishedTime(second.publishedAt) - getPublishedTime(first.publishedAt);

  if (publishedDifference !== 0) {
    return publishedDifference;
  }

  return newsPriority(second) - newsPriority(first) ||
    getPublishedTime(second.publishedAtTime ?? "") - getPublishedTime(first.publishedAtTime ?? "");
}

function getNewsFreshness(items: RealEstateNewsItem[]) {
  const newestPublishedTime = Math.max(0, ...items.map(
    (item) => getPublishedTime(item.publishedAtTime ?? item.publishedAt),
  ));

  return {
    newestPublishedAt: newestPublishedTime ? new Date(newestPublishedTime).toISOString() : null,
    stale:
      newestPublishedTime === 0 ||
      Date.now() - newestPublishedTime > NEWS_STALE_AFTER_MS,
  };
}

function parseLtnListPage(html: string, pageUrl: string) {
  const cards = html.match(/<li class="listbox"[\s\S]*?<\/li>/gi) ?? [];

  return cards
    .map((card) => {
      const href = card.match(/href="([^"]+)"/i)?.[1] ?? "";
      const title = stripHtml(card.match(/<h3[^>]*>([\s\S]*?)<\/h3>/i)?.[1] ?? card.match(/title="([^"]+)"/i)?.[1] ?? "");
      const summary = stripHtml(card.match(/<p class="listnews_word">([\s\S]*?)<\/p>/i)?.[1] ?? "");
      const url = href ? new URL(href, pageUrl).href : "";

      return {
        title,
        summary,
        source: "自由時報地產天下",
        url,
        publishedAt: "",
      };
    })
    .filter((item) => item.title && item.url.startsWith("https://estate.ltn.com.tw/article/"));
}

function parseNextAppleRss(xml: string) {
  const items = xml.match(/<item>[\s\S]*?<\/item>/gi) ?? [];

  return items
    .map((item) => {
      const title = readXmlTag(item, "title");
      const summary = readXmlTag(item, "description");
      const url = readXmlTag(item, "link");
      const publication = parsePublication(readXmlTag(item, "pubDate"));

      return {
        title,
        summary,
        source: "壹蘋新聞網",
        url,
        ...publication,
      };
    })
    .filter((item) => item.title && item.url.startsWith("https://news.nextapple.com/property/"));
}

async function fetchArticleDetail(item: RealEstateNewsItem, mode: NewsFetchMode) {
  if (item.source === "壹蘋新聞網") {
    return item;
  }

  try {
    const response = await fetchNewsResponse(item.url, mode, {}, 6000);

    if (!response.ok) {
      return item;
    }

    const html = await response.text();
    const headline = stripHtml(readJsonString(html, "headline"));
    const description = stripHtml(readJsonString(html, "description"));
    const publication = parsePublication(readJsonString(html, "datePublished"));

    return {
      ...item,
      title: headline || item.title,
      summary: description || item.summary,
      ...publication,
    };
  } catch {
    return item;
  }
}

const NEWS_SOURCES = [
  {
    publisher: "壹蘋新聞網",
    url: NEXT_APPLE_PROPERTY_RSS,
    headers: new Headers({ referer: NEXT_APPLE_PROPERTY_PAGE }),
    parse: parseNextAppleRss,
  },
  ...LTN_NEWS_PAGES.map((url) => ({
    publisher: "自由時報地產天下",
    url,
    headers: new Headers(),
    parse: parseLtnListPage,
  })),
];

async function fetchNewsSource(source: (typeof NEWS_SOURCES)[number], mode: NewsFetchMode) {
  const { publisher, url } = source;
  let httpStatus: number | null = null;
  let items: RealEstateNewsItem[] = [];
  let error: string | null = null;
  try {
    const response = await fetchNewsResponse(url, mode, source.headers);
    httpStatus = response.status;
    if (response.ok) {
      items = source.parse(await response.text(), url);
      if (!items.length) error = "no-articles-parsed";
    } else {
      error = "http-error";
    }
  } catch (cause) {
    error = cause instanceof Error && cause.name === "TimeoutError" ? "timeout" : "fetch-or-parse-error";
  }

  return { publisher, url, httpStatus, items, error };
}

async function fetchNewsFromPages(mode: NewsFetchMode) {
  const results = await Promise.all(NEWS_SOURCES.map((source) => fetchNewsSource(source, mode)));

  const seen = new Set<string>();
  const filteredCandidates = results
    .flatMap((result) => result.items)
    .filter((item) => {
      const key = normalizeTitle(item.title);

      if (seen.has(key) || !isAllowedNews(item)) {
        return false;
      }

      seen.add(key);
      return true;
    });
  const candidates = [
    ...filteredCandidates
      .filter((item) => getPublishedTime(item.publishedAt) > 0)
      .sort(compareNews)
      .slice(0, 12),
    ...filteredCandidates
      .filter((item) => getPublishedTime(item.publishedAt) === 0)
      .sort((first, second) => newsPriority(second) - newsPriority(first))
      .slice(0, 12),
  ];
  const enriched = await Promise.all(candidates.map((item) => fetchArticleDetail(item, mode)));
  const details = new Map(enriched.map((item) => [item.url, item]));
  const sources = results.map(({ items, ...source }) => {
    const observed = items.map((item) => details.get(item.url) ?? item);
    const dated = observed.filter((item) => getPublishedTime(item.publishedAt) > 0);

    return {
      ...source,
      fetchedCount: items.length,
      datedCount: dated.length,
      newestPublishedAt: getNewsFreshness(dated).newestPublishedAt,
      newestEligiblePublishedAt: getNewsFreshness(dated.filter(isAllowedNews)).newestPublishedAt,
    };
  });

  return {
    items: enriched.filter((item) => getPublishedTime(item.publishedAt) > 0 && isAllowedNews(item)),
    sources,
  };
}

function selectNews(news: RealEstateNewsItem[]) {
  return removeDuplicateNews(news.filter(isAllowedNews).sort(compareNews)).slice(0, 3);
}

export async function refreshRealEstateNews() {
  const { items, sources } = await fetchNewsFromPages("fresh");
  const redis = getRedis();
  const freshNews = selectNews(items);
  const result = {
    sources,
    fetchedEligibleCount: freshNews.length,
    ...getNewsFreshness(freshNews),
  };

  if (!redis) {
    return { ...result, count: 0, storage: "unconfigured" as const };
  }

  try {
    const previous = await redis.get<RealEstateNewsItem[]>(NEWS_CACHE_KEY) ?? [];
    if (!freshNews.length) {
      const retained = selectNews(previous);
      return {
        ...result,
        ...getNewsFreshness(retained),
        count: retained.length,
        storage: "skipped-no-eligible-news" as const,
      };
    }

    const selected = selectNews([...freshNews, ...previous]).map(
      (item) => ({ ...item, summary: trimSummary(item.summary) }),
    );
    const written = await redis.set(NEWS_CACHE_KEY, selected);
    if (written !== "OK") {
      return { ...result, count: 0, storage: "write-failed" as const };
    }

    return {
      ...result,
      ...getNewsFreshness(selected),
      count: selected.length,
      storage: "written" as const,
    };
  } catch {
    return { ...result, count: 0, storage: "redis-error" as const };
  }
}

export async function getRealEstateNews() {
  let cached: RealEstateNewsItem[] = [];
  try {
    cached = selectNews(await getRedis()?.get<RealEstateNewsItem[]>(NEWS_CACHE_KEY) ?? []);
  } catch {
    // A Redis outage can still be served using the news feeds or the fallback.
  }

  if (cached.length >= 3) return cached;

  try {
    const { items } = await fetchNewsFromPages("cached");
    return selectNews([...items, ...cached, ...fallbackNews]).map(
      (item) => ({ ...item, summary: trimSummary(item.summary) }),
    );
  } catch {
    return selectNews([...cached, ...fallbackNews]);
  }
}
