export const games = [
  { id: 'genshin', name: '原神' },
  { id: 'fgo', name: 'FGO' },
] as const;
export type Game = typeof games[number]['id'];

export interface GamePage {
  section: string;
  path: string;
  title: string;
  icon: string;
  group?: string;
}

const settings = { section: 'settings', path: '/settings', title: '个人设置', icon: '⚙' };
export const pages: Record<Game, GamePage[]> = {
  genshin: [
    { section: 'overview', path: '/genshin', title: '档案概览', icon: '◈' },
    { section: 'records', path: '/genshin/records', title: '查询记录', icon: '☷', group: '祈愿记录' },
    { section: 'analysis', path: '/genshin/analysis', title: '统计分析', icon: '▥' },
    { section: 'data', path: '/genshin/data', title: '数据管理', icon: '▤' },
    { section: 'accounts', path: '/accounts', title: '米游社账号', icon: '◎', group: '账号' },
    { section: 'miyoushe', path: '/miyoushe', title: '米游社功能', icon: '✓' },
    settings,
  ],
  fgo: [
    { section: 'overview', path: '/fgo', title: '档案概览', icon: '◈' },
    { section: 'records', path: '/fgo/records', title: '召唤记录', icon: '☷', group: '召唤记录' },
    { section: 'analysis', path: '/fgo/analysis', title: '统计分析', icon: '▥' },
    { section: 'servants', path: '/fgo/servants', title: '从者图鉴', icon: '✧' },
    { section: 'data', path: '/fgo/data', title: '数据管理', icon: '▤' },
    { section: 'accounts', path: '/fgo/accounts', title: 'FGO 账号', icon: '◎', group: '账号' },
    settings,
  ],
};

export const legacyPaths = ['/records', '/analysis', '/data'];
const loginPaths = new Set([...legacyPaths, '/help/miyoushe', ...Object.values(pages).flat().map(page => page.path)]);
export function loginDestination(value: unknown) {
  return typeof value === 'string' && loginPaths.has(value) ? value : '/';
}

export function switchDestination(game: Game, section?: string) {
  return pages[game].find(page => page.section === section && page.section !== 'settings')?.path ?? '/' + game;
}

export function savedGame(owner: string): Game {
  try { return localStorage.getItem('grv.game.' + owner) === 'fgo' ? 'fgo' : 'genshin'; }
  catch { return 'genshin'; }
}

export function rememberGame(owner: string, game: Game) {
  try { localStorage.setItem('grv.game.' + owner, game); } catch { /* Use the current route. */ }
}
