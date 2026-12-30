// 쪽수 조회. 카카오 책 검색은 쪽수를 주지 않아서, 책을 고른 뒤 여기서 따로 찾는다.
// (예전엔 알라딘 ItemLookUp을 썼지만 2026-10-30 서비스 종료.)
import { BookEnv, googlePagesByIsbn, googlePagesByTitle, openLibraryPagesByIsbn, openLibraryPagesByTitle } from '../_lib/books';

function json(data: unknown) {
  return new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
}

export const onRequestGet: PagesFunction<BookEnv> = async ({ request, env }) => {
  const url = new URL(request.url);
  // ISBN은 외부 API 주소에 그대로 들어가므로 숫자(와 체크문자 X)만 남긴다
  const isbn = (url.searchParams.get('isbn') ?? '').replace(/[^\dXx]/g, '');
  const title = url.searchParams.get('title')?.trim().slice(0, 100);
  const author = url.searchParams.get('author')?.trim().slice(0, 100);
  const key = env.GOOGLE_BOOKS_API_KEY;

  if (isbn.length === 10 || isbn.length === 13) {
    const pages = await googlePagesByIsbn(isbn, key) ?? await openLibraryPagesByIsbn(isbn);
    if (pages) return json({ pages });
  }

  if (title) {
    const pages = await googlePagesByTitle(title, author, key) ?? await openLibraryPagesByTitle(title, author);
    if (pages) return json({ pages });
  }

  return json({ pages: null });
};
