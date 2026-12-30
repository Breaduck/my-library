import { useState, useCallback, useEffect, useRef } from 'react';
import * as social from '@/lib/social';
import { FriendsData, FriendEntry, SharedBook, CommentEntry } from '@/lib/social';
import { ReadingStats } from '@/lib/storage';

// 친구들의 최근 독서 활동 피드 — 각 친구의 공유 책을 모아 최신순 정렬
export interface ActivityItem {
  friend: FriendEntry;
  book: SharedBook;
}

export function useFriendActivity(friends: FriendEntry[], limit = 8) {
  const [items, setItems] = useState<ActivityItem[]>([]);

  useEffect(() => {
    if (friends.length === 0) { setItems([]); return; }
    let cancelled = false;
    Promise.all(
      friends.map((f) =>
        social.getFriendBooks(f.email)
          .then((bs) => bs.map((book) => ({ friend: f, book })))
          .catch(() => [] as ActivityItem[])
      )
    ).then((all) => {
      if (cancelled) return;
      setItems(
        all.flat()
          .filter((i) => i.book.updatedAt)
          .sort((a, b) => b.book.updatedAt.localeCompare(a.book.updatedAt))
          .slice(0, limit)
      );
    });
    return () => { cancelled = true; };
  }, [friends, limit]);

  return items;
}

// reloadKey: 값이 바뀌면 다시 불러온다(재연결에 성공한 뒤 통계도 새로 받기 위함).
export function useFriendStats(email: string | undefined, reloadKey = 0) {
  const [stats, setStats] = useState<ReadingStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!email) return;
    let cancelled = false;
    setLoading(true);
    social.getFriendStats(email)
      .then((s) => { if (!cancelled) setStats(s); })
      .catch(() => { if (!cancelled) setStats(null); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [email, reloadKey]);

  return { stats, loading };
}

export function usePendingRequestCount(active: boolean) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const load = () => {
      social.listFriends()
        .then((d) => { if (!cancelled) setCount(d.incoming.length); })
        .catch(() => {});
    };
    load();
    window.addEventListener('focus', load);
    return () => { cancelled = true; window.removeEventListener('focus', load); };
  }, [active]);

  return count;
}

// 친구 목록을 로컬에 캐시한다. 데스크톱에선 새로고침 때 메모리상의 구글 토큰이 사라져
// listFriends가 잠시 실패하는데, 캐시가 없으면 "친구 없음"으로 깜빡여 친구가 사라진 것처럼 보인다.
// 계정이 바뀌면 남의 친구가 보이면 안 되므로 소유 계정(owner)과 함께 저장/검증한다.
const FRIENDS_CACHE_KEY = 'friends-cache-v1';
const EMPTY_FRIENDS: FriendsData = { friends: [], incoming: [], outgoing: [] };

function currentOwner(): string {
  try { return localStorage.getItem('book-tracker-owner') || ''; } catch { return ''; }
}
function loadFriendsCache(): FriendsData {
  try {
    const raw = JSON.parse(localStorage.getItem(FRIENDS_CACHE_KEY) || 'null');
    if (raw && raw.owner === currentOwner() && raw.data) return raw.data as FriendsData;
  } catch { /* ignore */ }
  return EMPTY_FRIENDS;
}
function saveFriendsCache(data: FriendsData) {
  try { localStorage.setItem(FRIENDS_CACHE_KEY, JSON.stringify({ owner: currentOwner(), data })); } catch { /* ignore */ }
}

export function useFriends(active: boolean) {
  const [data, setData] = useState<FriendsData>(loadFriendsCache);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);

  const refresh = useCallback(async (interactive = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await social.listFriends(interactive);
      setData(res);
      setNeedsReauth(false);
      saveFriendsCache(res); // 성공했을 때만 캐시 갱신 — 실패 시엔 직전 목록을 그대로 유지
    } catch (e) {
      // 토큰 만료로 실패한 경우와 서버 오류를 구분해 안내한다.
      const auth = social.isAuthError(e);
      setNeedsReauth(auth);
      setError(auth ? '구글 연결이 만료돼 최신 목록을 못 불러왔어요' : '친구 정보를 불러오지 못했어요');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (active) void refresh();
  }, [active, refresh]);

  // 버튼 클릭에서 호출 — 토큰이 만료됐으면 social 계층이 조용히 재인증한 뒤 요청을 보낸다.
  const act = useCallback(async (fn: (email: string) => Promise<social.InviteResult>, email: string) => {
    const res = await fn(email);
    await refresh();
    return res;
  }, [refresh]);

  const invite = useCallback((email: string) => act(social.inviteFriend, email), [act]);
  const accept = useCallback((email: string) => act(social.acceptFriend, email), [act]);
  const decline = useCallback((email: string) => act(social.declineFriend, email), [act]);
  const remove = useCallback((email: string) => act(social.removeFriend, email), [act]);

  return { ...data, loading, error, needsReauth, refresh, invite, accept, decline, remove };
}

// 친구 서재도 마지막으로 본 내용을 로컬에 캐시한다.
// 예전엔 요청이 한 번 실패하면(로그인 만료·네트워크) 서재가 통째로 빈 화면 + 빨간 오류만 남아
// "친구 기록이 사라졌다"로 보였다. 서버 데이터는 멀쩡하므로, 실패해도 직전 내용을 그대로 보여준다.
const FRIEND_BOOKS_CACHE_PREFIX = 'friend-books-cache-v1:';

function loadFriendBooksCache(email: string): SharedBook[] | null {
  try {
    const raw = JSON.parse(localStorage.getItem(FRIEND_BOOKS_CACHE_PREFIX + email) || 'null');
    if (raw && raw.owner === currentOwner() && Array.isArray(raw.books)) return raw.books as SharedBook[];
  } catch { /* ignore */ }
  return null;
}
function saveFriendBooksCache(email: string, books: SharedBook[]) {
  try {
    localStorage.setItem(FRIEND_BOOKS_CACHE_PREFIX + email, JSON.stringify({ owner: currentOwner(), books }));
  } catch { /* 용량 초과 등 — 캐시는 없어도 동작에 지장 없다 */ }
}

export function useFriendBooks(email: string | undefined) {
  const [books, setBooks] = useState<SharedBook[]>(() => (email ? loadFriendBooksCache(email) ?? [] : []));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // 로그인(구글 연결) 만료로 실패한 경우 — 화면에서 '다시 연결' 버튼을 보여주기 위한 구분
  const [needsReauth, setNeedsReauth] = useState(false);
  const requestRef = useRef(0);

  // interactive=true는 사용자가 '다시 연결'을 눌렀을 때만(구글 팝업이 뜰 수 있다).
  const reload = useCallback(async (interactive = false): Promise<boolean> => {
    if (!email) return false;
    const id = ++requestRef.current;
    const cached = loadFriendBooksCache(email);
    if (cached) setBooks(cached);
    setLoading(true);
    try {
      const fresh = await social.getFriendBooks(email, interactive);
      if (id !== requestRef.current) return false;
      setBooks(fresh);
      setError(null);
      setNeedsReauth(false);
      saveFriendBooksCache(email, fresh);
      return true;
    } catch (e) {
      if (id !== requestRef.current) return false;
      const auth = social.isAuthError(e);
      setNeedsReauth(auth);
      setError(auth ? '구글 연결이 만료돼 최신 서재를 못 불러왔어요' : '서재를 불러오지 못했어요');
      if (!cached) setBooks([]);
      return false;
    } finally {
      if (id === requestRef.current) setLoading(false);
    }
  }, [email]);

  useEffect(() => {
    void reload();
    return () => { requestRef.current++; }; // 친구가 바뀌거나 화면을 떠나면 진행 중 응답은 버린다
  }, [reload]);

  return { books, loading, error, needsReauth, reload };
}

export function useComments(owner: string | undefined, bookId: string | undefined) {
  const [comments, setComments] = useState<CommentEntry[]>([]);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!owner || !bookId) return;
    setLoading(true);
    try {
      const res = await social.getComments(owner, bookId);
      setComments(res);
    } finally {
      setLoading(false);
    }
  }, [owner, bookId]);

  useEffect(() => { void refresh(); }, [refresh]);

  const add = useCallback(async (text: string, authorName?: string) => {
    if (!owner || !bookId) return;
    await social.addComment(owner, bookId, text, authorName);
    await refresh();
  }, [owner, bookId, refresh]);

  return { comments, loading, add, refresh };
}
