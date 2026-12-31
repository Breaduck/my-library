import { useState, useEffect, useRef } from 'react';
import { searchBooks } from '@/lib/bookApi';
import { BookSearchResult } from '@/types';
import ImageLightbox from '@/components/ImageLightbox';

interface Props {
  onSelect: (result: BookSearchResult) => void;
  initialQuery?: string;
}

// 한글은 조합 중에 "해리ㅍ"처럼 낱자음이 끝에 붙은 채로 입력값이 들어온다.
// 그대로 검색하면 결과가 0건이라 타이핑 도중 '검색 결과가 없어요'가 깜빡이므로,
// 아직 완성되지 않은 끝 낱자는 떼고 완성된 부분("해리")만으로 검색한다.
function toEffective(raw: string): string {
  return raw.trim().replace(/[\u3131-\u318E]+$/, '').trim();
}

export default function BookSearch({ onSelect, initialQuery = '' }: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<BookSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [zoomed, setZoomed] = useState<BookSearchResult | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  // 가장 최근에 보낸 검색의 번호 — 늦게 도착한 옛 응답이 새 결과를 덮어쓰지 못하게 한다.
  const requestRef = useRef(0);
  // 마지막으로 실제 검색한 검색어 — 같은 말이면 다시 부르지 않는다.
  const searchedRef = useRef('');

  const effectiveQuery = toEffective(query);

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (!effectiveQuery) {
      requestRef.current++; // 진행 중이던 검색 결과는 버린다
      searchedRef.current = '';
      setResults([]);
      setOpen(false);
      setLoading(false);
      return;
    }
    if (effectiveQuery === searchedRef.current) {
      // 이미 이 검색어의 결과를 보여주고 있다(예: 글자를 더 쳤다가 지움) — 그사이 나간 검색은 버린다
      requestRef.current++;
      setLoading(false);
      return;
    }
    timerRef.current = setTimeout(async () => {
      const id = ++requestRef.current;
      setLoading(true);
      const data = await searchBooks(effectiveQuery);
      if (id !== requestRef.current) return; // 그사이 더 새로운 검색이 나갔다
      searchedRef.current = effectiveQuery;
      setResults(data);
      setOpen(true);
      setLoading(false);
    }, 350);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [effectiveQuery]);

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  function handleSelect(result: BookSearchResult) {
    onSelect(result);
    // 고른 제목이 입력창에 들어가면서 검색이 한 번 더 돌아 목록이 다시 열리던 문제 방지
    searchedRef.current = toEffective(result.title);
    requestRef.current++;
    setLoading(false);
    setQuery(result.title);
    setOpen(false);
  }

  return (
    <div ref={wrapperRef} className="relative">
      <div className="relative">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="책 제목을 검색하세요..."
          className="w-full px-4 py-3 pr-10 text-sm rounded-xl bg-[#F5F5F7] border-0 outline-none focus:ring-2 focus:ring-[#3B7DE8] text-[#1D1D1F] placeholder-[#AEAEB2] transition-all"
        />
        {loading && (
          <div className="absolute right-3 top-1/2 -translate-y-1/2">
            <div className="w-4 h-4 border-2 border-[#3B7DE8] border-t-transparent rounded-full animate-spin" />
          </div>
        )}
      </div>

      {open && results.length > 0 && (
        <div
          className="absolute top-full mt-2 w-full bg-white rounded-2xl z-50 overflow-hidden max-h-72 overflow-y-auto"
          style={{ boxShadow: '0 8px 32px rgba(0,0,0,0.14)' }}
        >
          {results.map((result, i) => (
            <div
              key={i}
              className="flex items-stretch hover:bg-[#F5F5F7] transition-colors border-b border-gray-50 last:border-0"
            >
              {/* 표지를 누르면 확대, 나머지 영역을 누르면 책 선택 */}
              {result.coverUrl && (
                <button
                  type="button"
                  onClick={() => setZoomed(result)}
                  aria-label={`${result.title} 표지 크게 보기`}
                  className="pl-4 pr-3 py-3 flex-shrink-0 cursor-zoom-in"
                >
                  <img
                    src={result.coverUrl}
                    alt=""
                    className="w-9 h-12 object-cover rounded-md"
                  />
                </button>
              )}
              <button
                type="button"
                onClick={() => handleSelect(result)}
                className={`flex-1 min-w-0 flex items-center gap-3 py-3 pr-4 text-left ${result.coverUrl ? '' : 'pl-4'}`}
              >
                {!result.coverUrl && (
                  <div className="w-9 h-12 rounded-md bg-gray-100 flex items-center justify-center text-xs text-gray-400 font-bold flex-shrink-0">
                    {result.title.slice(0, 1)}
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-[#1D1D1F] truncate">{result.title}</p>
                  <p className="text-xs text-[#6E6E73] truncate mt-0.5">{result.author}</p>
                </div>
              </button>
            </div>
          ))}
        </div>
      )}

      {open && !loading && results.length === 0 && effectiveQuery && effectiveQuery === searchedRef.current && (
        <div
          className="absolute top-full mt-2 w-full bg-white rounded-2xl z-50 px-4 py-6 text-center"
          style={{ boxShadow: '0 8px 32px rgba(0,0,0,0.14)' }}
        >
          <p className="text-sm text-[#6E6E73]">검색 결과가 없어요</p>
          <p className="text-xs text-[#AEAEB2] mt-1">아래에 직접 입력해보세요</p>
        </div>
      )}

      {/* wrapperRef 안에 두어야 확대 화면을 눌러 닫을 때 검색 목록이 같이 닫히지 않는다 */}
      {zoomed && (
        <ImageLightbox src={zoomed.coverUrl} alt={zoomed.title} fit="contain" onClose={() => setZoomed(null)} />
      )}
    </div>
  );
}
