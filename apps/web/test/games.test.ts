import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loginDestination, pages, rememberGame, savedGame, switchDestination } from '../src/games.js';
import { createProfileSelection } from '../src/profileSelection.js';

function storage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  };
}
beforeEach(() => {
  vi.stubGlobal('localStorage', storage());
  vi.stubGlobal('sessionStorage', storage());
});
afterEach(() => { vi.unstubAllGlobals(); });

it('switches equivalent pages, falling back to the other game overview', () => {
  expect(switchDestination('fgo', 'records')).toBe('/fgo/records');
  expect(switchDestination('genshin', 'analysis')).toBe('/genshin/analysis');
  expect(switchDestination('genshin', 'accounts')).toBe('/accounts');
  expect(switchDestination('fgo', 'data')).toBe('/fgo/data');
  expect(switchDestination('fgo', 'miyoushe')).toBe('/fgo');
  expect(switchDestination('genshin', 'servants')).toBe('/genshin');
  expect(switchDestination('fgo', 'settings')).toBe('/fgo');
});

it('limits login redirects to known user pages, including bookmarked links', () => {
  for (const path of [...Object.values(pages).flat().map(page => page.path), '/help/miyoushe', '/records', '/analysis', '/data']) {
    expect(loginDestination(path)).toBe(path);
  }
  for (const value of ['/admin', '/login', '//evil.test', '/fgo/../admin', ['/accounts'], null]) {
    expect(loginDestination(value)).toBe('/');
  }
});

it('keeps game and profile selections independent across games and local accounts', () => {
  const genshin = createProfileSelection('genshin'), fgo = createProfileSelection('fgo');
  const list = [{ id: 'one' }, { id: 'two' }, { id: 'three' }];
  expect(savedGame('a')).toBe('genshin');
  rememberGame('a', 'fgo');
  expect(savedGame('b')).toBe('genshin');
  expect(savedGame('a')).toBe('fgo');
  for (const selection of [genshin, fgo]) {
    selection.reset('a');
    selection.replace(list);
    selection.selectProfile(selection === genshin ? 'two' : 'three');
    selection.reset(undefined);
    expect(selection.currentProfile.value).toBeNull();
    selection.reset('b');
    selection.replace(list);
    expect(selection.selectedProfileId.value).toBe('one');
    selection.reset('a');
    selection.replace(list);
    selection.selectProfile('missing');
  }
  expect(genshin.selectedProfileId.value).toBe('two');
  expect(fgo.selectedProfileId.value).toBe('three');
  fgo.replace(list.slice(0, 1));
  expect(fgo.selectedProfileId.value).toBe('one');
  fgo.replace([]);
  expect(fgo.currentProfile.value).toBeNull();
  expect(genshin.selectedProfileId.value).toBe('two');
});

it('migrates the old Genshin selection and supports blocked browser storage', () => {
  const genshin = createProfileSelection('genshin');
  const list = [{ id: 'one' }, { id: 'two' }];
  sessionStorage.setItem('grv.profile.a', 'two');
  genshin.reset('a');
  genshin.replace(list);
  expect(genshin.selectedProfileId.value).toBe('two');
  vi.stubGlobal('localStorage', undefined);
  genshin.reset('b');
  genshin.replace(list);
  genshin.selectProfile('two');
  expect(genshin.selectedProfileId.value).toBe('two');
});
