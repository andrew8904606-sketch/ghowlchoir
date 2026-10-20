export type Track = {
  title: string;
  bvid: string;
  section: string;
  duration: number;
  page?: number;
  cid?: number;
};

export function playerUrl(track: Pick<Track, 'bvid' | 'page' | 'cid'>) {
  const params = new URLSearchParams({ bvid: track.bvid, autoplay: '0', danmaku: '0' });
  params.set('p', String(track.page ?? 1));
  if (track.cid) params.set('cid', String(track.cid));
  return `https://player.bilibili.com/player.html?${params}`;
}

export function watchUrl(track: Pick<Track, 'bvid' | 'page'>) {
  return `https://www.bilibili.com/video/${track.bvid}/?p=${track.page ?? 1}`;
}
