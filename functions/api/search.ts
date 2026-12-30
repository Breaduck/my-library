// 책 검색.
//
// 공급자 순서: 카카오(한국 책 DB가 가장 충실) → Google Books → OpenLibrary.
// 알라딘(2026-10-30)·네이버(2026-07-31) 책 API는 서비스가 종료돼 더 이상 쓰지 않는다.
// 필요한 환경변수(Cloudflare Pages 시크릿):
//   KAKAO_REST_API_KEY   — developers.kakao.com 앱의 REST API 키 (한국 책 검색의 핵심)
//   GOOGLE_BOOKS_API_KEY — 선택. 외서·쪽수 보강용. 없으면 익명 호출이라 대개 429로 실패한다.
import { BookEnv, SearchResult, dedupe, rankByQuery, searchKakaoDetailed, searchGoogle, searchOpenLibrary } from '../_lib/books';

function respond(results: SearchResult[], source: string, kakao = 'no-key'): Response {
  return new Response(JSON.stringify(results), {
    headers: {
      'Content-Type': 'application/json',
      // 어느 공급자가 답했는지 — 검색이 이상할 때 원인을 바로 가려내기 위한 진단용
      'X-Search-Source': source,
      // 카카오 호출 결과(ok / 실패 사유). 키가 잘못됐는지 바로 알 수 있게 한다. 키 값은 담기지 않는다.
      'X-Kakao-Status': encodeURIComponent(kakao),
      // 같은 검색어를 다시 칠 때(지웠다 다시 입력) 재호출하지 않도록 잠깐 캐시.
      // 빈 결과는 캐시하지 않는다 — 공급자 장애가 풀린 뒤에도 '결과 없음'이 남으면 안 된다.
      'Cache-Control': results.length > 0 ? 'public, max-age=600' : 'no-store',
    },
  });
}

export const onRequestGet: PagesFunction<BookEnv> = async ({ request, env }) => {
  const query = new URL(request.url).searchParams.get('q')?.trim().slice(0, 100);
  if (!query) return respond([], 'none');

  let kakao = 'no-key';
  if (env.KAKAO_REST_API_KEY) {
    const outcome = await searchKakaoDetailed(query, env.KAKAO_REST_API_KEY);
    kakao = outcome.diag;
    const results = rankByQuery(dedupe(outcome.results), query);
    if (results.length > 0) return respond(results.slice(0, 15), 'kakao', kakao);
  }

  const google = rankByQuery(dedupe(await searchGoogle(query, env.GOOGLE_BOOKS_API_KEY)), query);
  if (google.length > 0) return respond(google.slice(0, 15), 'google', kakao);

  const open = dedupe(await searchOpenLibrary(query));
  return respond(open, open.length > 0 ? 'openlibrary' : 'none', kakao);
};
