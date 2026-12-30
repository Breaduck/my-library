// 책 검색 공급자 공용 유틸.
//
// ★ 2026년에 기존 공급자가 모두 종료됐다.
//   - 네이버 책 검색 API: 2026-07-31 종료 (404 SE05 "존재하지 않는 검색 api")
//   - 알라딘 OpenAPI(TTB): 2026-10-30 종료 (errorCode 999)
//   그래서 한국 책은 카카오 책 검색, 그 외/쪽수는 Google Books, 마지막 보루로 OpenLibrary를 쓴다.
//   Google Books는 키 없이 부르면 '익명 공용 할당량'이 늘 소진돼 있어(429) 사실상 키가 필수다.

export interface BookEnv {
  KAKAO_REST_API_KEY?: string;
  GOOGLE_BOOKS_API_KEY?: string;
}

export interface SearchResult {
  title: string;
  author: string;
  coverUrl: string;
  pages?: number;
  isbn?: string;
  genre?: string;
}

const HANGUL = /[가-힣]/;
export function hasHangul(s: string): boolean {
  return HANGUL.test(s);
}

/* 공백·대소문자·구두점 차이를 무시하고 제목을 비교하기 위한 정규형 */
export function normalizeTitle(s: string): string {
  return s.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

const GENRE_MAP: [RegExp, string][] = [
  [/소설|시\/희곡|시,희곡|fiction/i, '소설'],
  [/에세이|essay/i, '에세이'],
  [/자기계발|self.?help/i, '자기계발'],
  [/경제|경영|business|economics/i, '경제/경영'],
  [/역사|history/i, '역사'],
  [/과학|science/i, '과학'],
  [/철학|philosophy/i, '철학'],
  [/심리|psychology/i, '심리학'],
  [/사회|social/i, '사회'],
  [/예술|art/i, '예술'],
  [/여행|travel/i, '여행'],
  [/인문|humanities/i, '인문학'],
];

export function mapGenre(category: string): string | undefined {
  for (const [re, genre] of GENRE_MAP) {
    if (re.test(category)) return genre;
  }
  return undefined;
}

/* "정의란 무엇인가 - 한국 200만 부 돌파" → "정의란 무엇인가"
   "채식주의자(리마스터판)(양장본 HardCover)" → "채식주의자"
   "[큰글자] 책 제목" → "책 제목" */
export function cleanTitle(raw: string): string {
  // 태그를 먼저 지운 뒤 엔티티를 풀어야 '&lt;파친코&gt;' 같은 제목이 태그로 오인돼 사라지지 않는다
  let t = raw.replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, '&')
    .trim();
  const dash = t.indexOf(' - ');
  if (dash > 0) t = t.slice(0, dash).trim();
  t = t.replace(/^\[[^\]]+\]\s*/, '');
  // 끝에 붙은 (판본)·[태그]는 여러 겹일 수 있어 반복 제거
  let prev = '';
  while (prev !== t) {
    prev = t;
    t = t
      // 카카오는 긴 제목을 '...'으로 잘라 보내 괄호가 닫히지 않은 채 끝나기도 한다
      .replace(/\s*[(\[][^()\[\]]*(\.{3}|…)\s*$/, '')
      .replace(/\s*\([^()]*\)\s*$/, '')
      .replace(/\s*\[[^\]]*\]\s*$/, '')
      .trim();
  }
  return t || raw.trim();
}

/* 단행본만 통과 — 묶음/세트/굿즈를 걸러낸다.
   ★ 예전엔 '노트', '문구', '키트', '북클럽', '연필', '다이어리' 같은 낱말이 제목 어디에든
     있으면 버렸는데, 그 탓에 「데스노트」「노트르담 드 파리」「올리브 키트리지」
     「건지 감자껍질파이 북클럽」「연필로 쓰기」「아무튼, 문구」 같은 멀쩡한 책이 통째로 사라졌다.
     지금은 '세트임이 구조적으로 분명한 표기'와 '실제 제목에 거의 안 쓰이는 굿즈 낱말'만 본다. */
const EXCLUDE_TITLE = new RegExp(
  [
    // 세트: 홀로 쓰였거나(앞뒤가 한글이 아님) 세트 상품 접두와 붙은 경우만 — '카세트', '세트장'은 통과
    '(?<![가-힣])세트(?![가-힣])',
    '(박스|선물|양장본|양장|특별판|에디션|한정판|기프트|시리즈|전권|완간|소장판)\\s*세트',
    '묶음\\s?상품',
    '\\d+\\s*권\\s*묶음',
    // 권수 표기: 전 7권 / 1~7권 / 1-3권 / 1, 2권
    '전\\s*\\d+\\s*권',
    '\\d+\\s*[~\\-–]\\s*\\d+\\s*권',
    '\\d+\\s*,\\s*\\d+\\s*권',
    // 연도가 붙은 다이어리·달력류(「브리짓 존스의 다이어리」는 통과)
    '20\\d{2}\\s*(년|년도)?\\s*(다이어리|캘린더|달력|플래너)',
    // 굿즈
    '굿즈|에코백|텀블러|머그컵|기프트\\s?카드|사은품|증정',
    // 영문 세트 표기
    'box\\s?set|boxed\\s?set|complete\\s+(series|collection|set)|\\bomnibus\\b|\\bset\\s+of\\s+\\d+',
  ].join('|'),
  'i'
);

export function isBookOnly(title: string): boolean {
  if (!title) return false;
  return !EXCLUDE_TITLE.test(title);
}

/* 같은 책이 판본만 달리 여러 번 나오는 것을 줄인다(제목+저자 기준, 먼저 나온 것을 남김) */
export function dedupe(results: SearchResult[]): SearchResult[] {
  const seen = new Set<string>();
  const out: SearchResult[] = [];
  for (const r of results) {
    const key = `${normalizeTitle(r.title)}|${normalizeTitle(r.author)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}

/* ── 검색어와의 관련도 정렬 ───────────────────────────────────────────────────
   카카오는 책 소개·목차에 검색어가 스치기만 해도 결과에 넣는다. '급류'를 치면
   제목과 무관한 책, '2급류 스포츠지도사' 같은 낱말 속 일치가 섞여 나온다.
   제목·저자에 검색어가 어떻게 들어 있는지로 등급을 매겨 다시 줄 세운다.
     0 제목이 검색어와 같음        1 저자가 검색어와 같음(또는 제목+저자 조합 일치)
     2 제목이 검색어로 시작        3 제목 안의 한 낱말이 검색어로 시작
     4 낱말 중간에 끼어 있음       5 제목·저자 어디에도 없음 */
function relevanceTier(r: SearchResult, query: string): number {
  const nq = normalizeTitle(query);
  if (!nq) return 5;
  const nt = normalizeTitle(r.title);
  const authors = r.author.split(',').map((a) => normalizeTitle(a)).filter(Boolean);
  const na = authors.join('');

  if (nt === nq) return 0;
  if (authors.includes(nq)) return 1;
  if (nt.startsWith(nq)) return 2;

  const titleWords = r.title.toLowerCase().split(/[\s\p{P}\p{S}]+/u).filter(Boolean);
  const queryWords = query.toLowerCase().split(/[\s\p{P}\p{S}]+/u).filter(Boolean);

  if (nt.includes(nq)) {
    // 검색어 첫 낱말로 시작하는 낱말이 제목에 있으면 온전한 낱말 일치로 본다.
    return titleWords.some((w) => w.startsWith(queryWords[0] ?? nq)) ? 3 : 4;
  }

  // 여러 낱말 검색('모순 양귀자'): 낱말이 제목과 저자에 나뉘어 모두 들어 있는 경우
  if (queryWords.length > 1) {
    const inTitle = queryWords.filter((w) => nt.includes(w));
    const inAuthor = queryWords.filter((w) => na.includes(w));
    const all = queryWords.every((w) => nt.includes(w) || na.includes(w));
    if (all) return inTitle.length > 0 && inAuthor.length > 0 ? 1 : 3;
  }
  if (na.includes(nq)) return 3;
  return 5;
}

export function rankByQuery(results: SearchResult[], query: string): SearchResult[] {
  // 영문 등 한글이 아닌 검색어는 번역서(제목이 한글)가 정답일 때가 많아 공급자 순서를 믿는다.
  if (!hasHangul(query)) return results;
  const tiered = results.map((r, i) => ({ r, i, tier: relevanceTier(r, query) }));
  const strong = tiered.filter((t) => t.tier <= 3).length;
  // 제목·저자에 맞는 게 하나도 없으면(영문으로 번역서를 찾는 경우 등) 공급자 순서를 그대로 둔다.
  if (strong === 0 && !tiered.some((t) => t.tier === 4)) return results;
  return tiered
    .filter((t) => t.tier <= 3 || (t.tier === 4 && strong < 5))
    .sort((a, b) => a.tier - b.tier || a.i - b.i)
    .map((t) => t.r);
}

async function getJson<T>(url: string, init?: RequestInit, timeoutMs = 6000): Promise<T | null> {
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    return await res.json() as T;
  } catch {
    return null;
  }
}

/* ── 카카오 책 검색 ───────────────────────────────────────────────────────── */

interface KakaoDoc {
  title?: string;
  authors?: string[];
  isbn?: string;
  thumbnail?: string;
}

/* 카카오 썸네일은 120x174 고정이라 책장에서 흐리다.
   썸네일 URL의 fname 파라미터에 원본 주소가 들어 있으므로 그걸 꺼내 쓴다. */
export function upgradeKakaoCover(url: string): string {
  if (!url) return '';
  try {
    const fname = new URL(url).searchParams.get('fname');
    if (fname && /^https?:\/\//.test(fname)) return fname.replace(/^http:\/\//, 'https://');
  } catch { /* 형식이 다르면 원래 주소 그대로 */ }
  return url.replace(/^http:\/\//, 'https://');
}

/* "8936434128 9788936434120" → "9788936434120" (13자리 우선) */
export function pickIsbn(raw: string | undefined): string {
  const parts = (raw ?? '').split(/\s+/).filter(Boolean);
  return parts.find((p) => p.length === 13) || parts[0] || '';
}

export interface KakaoOutcome {
  results: SearchResult[];
  /** 'ok' 또는 실패 사유(HTTP 상태·카카오 오류 종류). 키 값은 절대 담지 않는다. */
  diag: string;
}

/** 시크릿에 흔히 섞여 들어오는 공백·따옴표·'KakaoAK ' 접두어를 걷어낸다. */
function normalizeKakaoKey(raw: string): string {
  return raw.trim().replace(/^["']|["']$/g, '').replace(/^KakaoAK\s+/i, '').trim();
}

/** 카카오 오류 문구에서 키로 보이는 값을 가린다(문구에 appKey가 그대로 실려 오는 경우가 있다). */
function redact(message: string, key: string): string {
  return message.split(key).join('***').replace(/[A-Za-z0-9]{16,}/g, '***').slice(0, 160);
}

export async function searchKakaoDetailed(query: string, rawKey: string): Promise<KakaoOutcome> {
  const key = normalizeKakaoKey(rawKey);
  if (!key) return { results: [], diag: 'empty-key' };

  const digits = query.replace(/[-\s]/g, '');
  const isIsbn = /^(\d{13}|\d{9}[\dXx])$/.test(digits);
  const params = new URLSearchParams({ query: isIsbn ? digits : query, size: '50' });
  if (isIsbn) params.set('target', 'isbn');

  let docs: KakaoDoc[] = [];
  try {
    const res = await fetch(`https://dapi.kakao.com/v3/search/book?${params.toString()}`, {
      headers: { Authorization: `KakaoAK ${key}` },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      let detail = '';
      try {
        const body = await res.json() as { errorType?: string; message?: string; msg?: string; code?: number };
        detail = [body.errorType, body.code, body.message ?? body.msg].filter((v) => v !== undefined && v !== '').join(' ');
      } catch { /* 본문이 JSON이 아니면 상태 코드만 */ }
      return { results: [], diag: `http-${res.status} len${key.length} ${redact(detail, key)}`.trim() };
    }
    const data = await res.json() as { documents?: KakaoDoc[] };
    docs = data?.documents ?? [];
  } catch {
    return { results: [], diag: 'network' };
  }

  const results = docs
    .filter((d) => d.title && isBookOnly(d.title))
    .map((d) => ({
      title: cleanTitle(d.title as string),
      author: (d.authors ?? []).map((a) => a.trim()).filter(Boolean).join(', ') || '저자 미상',
      coverUrl: upgradeKakaoCover(d.thumbnail ?? ''),
      isbn: pickIsbn(d.isbn),
    }));
  return { results, diag: results.length > 0 ? 'ok' : `ok-empty(${docs.length})` };
}

export async function searchKakao(query: string, key: string): Promise<SearchResult[]> {
  return (await searchKakaoDetailed(query, key)).results;
}

/* ── Google Books ─────────────────────────────────────────────────────────── */

interface GoogleVolume {
  volumeInfo?: {
    title?: string;
    authors?: string[];
    pageCount?: number;
    categories?: string[];
    imageLinks?: Record<string, string>;
    industryIdentifiers?: { type?: string; identifier?: string }[];
  };
}

async function googleVolumes(q: string, key: string | undefined, max: number): Promise<GoogleVolume[]> {
  // country=KR: 서버(Cloudflare) 위치에 따라 결과가 달라지지 않도록 고정
  const params = new URLSearchParams({ q, maxResults: String(max), printType: 'books', country: 'KR' });
  if (key) params.set('key', key);
  const data = await getJson<{ items?: GoogleVolume[] }>(`https://www.googleapis.com/books/v1/volumes?${params.toString()}`);
  return data?.items ?? [];
}

export async function searchGoogle(query: string, key?: string): Promise<SearchResult[]> {
  const items = await googleVolumes(query, key, 20);
  const results = items
    .map((item) => {
      const info = item.volumeInfo ?? {};
      const links = info.imageLinks ?? {};
      const cover = links.extraLarge || links.large || links.medium || links.thumbnail || links.smallThumbnail || '';
      const ids = info.industryIdentifiers ?? [];
      const isbn = ids.find((i) => i.type === 'ISBN_13')?.identifier || ids.find((i) => i.type === 'ISBN_10')?.identifier || '';
      return {
        title: info.title ?? '',
        author: (info.authors ?? []).join(', ') || '저자 미상',
        coverUrl: cover.replace(/^http:\/\//, 'https://'),
        pages: typeof info.pageCount === 'number' && info.pageCount > 0 ? info.pageCount : undefined,
        isbn: isbn || undefined,
        genre: mapGenre(info.categories?.[0] ?? ''),
      };
    })
    .filter((b) => b.title && isBookOnly(b.title));

  // 한글로 찾았으면 한글 제목(= 국내 출간본)을 앞으로. 원래 순서는 유지(안정 정렬).
  if (hasHangul(query)) {
    return [...results.filter((r) => hasHangul(r.title)), ...results.filter((r) => !hasHangul(r.title))];
  }
  return results;
}

export async function googlePagesByIsbn(isbn: string, key?: string): Promise<number | null> {
  const items = await googleVolumes(`isbn:${isbn}`, key, 1);
  const pages = items[0]?.volumeInfo?.pageCount;
  return typeof pages === 'number' && pages > 0 ? pages : null;
}

/* 제목으로 쪽수를 찾을 때는 '제목이 실제로 같은 책'만 인정한다 — 엉뚱한 책의 쪽수가 들어가느니 비워두는 게 낫다. */
export async function googlePagesByTitle(title: string, author: string | undefined, key?: string): Promise<number | null> {
  const want = normalizeTitle(title);
  if (!want) return null;
  const items = await googleVolumes(author ? `${title} ${author}` : title, key, 10);
  for (const item of items) {
    const info = item.volumeInfo ?? {};
    const got = normalizeTitle(info.title ?? '');
    if (!got || !(got === want || got.startsWith(want) || want.startsWith(got))) continue;
    if (typeof info.pageCount === 'number' && info.pageCount > 0) return info.pageCount;
  }
  return null;
}

/* ── OpenLibrary (키 불필요 — 마지막 보루. 한국 책은 거의 없다) ──────────────── */

export async function searchOpenLibrary(query: string): Promise<SearchResult[]> {
  const data = await getJson<{ docs?: Record<string, unknown>[] }>(
    `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=10&fields=title,author_name,cover_i,number_of_pages_median`,
    undefined,
    8000
  );
  return (data?.docs ?? [])
    .filter((d) => d.title && d.cover_i && isBookOnly(String(d.title)))
    .map((d) => ({
      title: String(d.title),
      author: Array.isArray(d.author_name) && d.author_name[0] ? String(d.author_name[0]) : '저자 미상',
      coverUrl: `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg`,
      pages: typeof d.number_of_pages_median === 'number' && d.number_of_pages_median > 0 ? d.number_of_pages_median : undefined,
    }));
}

export async function openLibraryPagesByIsbn(isbn: string): Promise<number | null> {
  const data = await getJson<Record<string, { number_of_pages?: number }>>(
    `https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`
  );
  const pages = data?.[`ISBN:${isbn}`]?.number_of_pages;
  return typeof pages === 'number' && pages > 0 ? pages : null;
}

export async function openLibraryPagesByTitle(title: string, author?: string): Promise<number | null> {
  const q = author ? `${title} ${author}` : title;
  const data = await getJson<{ docs?: { title?: string; number_of_pages_median?: number }[] }>(
    `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=5&fields=title,number_of_pages_median`
  );
  const want = normalizeTitle(title);
  for (const d of data?.docs ?? []) {
    const got = normalizeTitle(d.title ?? '');
    if (!got || !(got === want || got.startsWith(want) || want.startsWith(got))) continue;
    if (typeof d.number_of_pages_median === 'number' && d.number_of_pages_median > 0) return d.number_of_pages_median;
  }
  return null;
}
