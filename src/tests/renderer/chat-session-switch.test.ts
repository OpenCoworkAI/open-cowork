// @vitest-environment happy-dom
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useAppStore } from '../../renderer/store';
import i18n from '../../renderer/i18n/config';
import type { ClientEvent } from '../../renderer/types';

vi.mock('../../renderer/components/ConfigModal', () => ({ ConfigModal: () => null }));
vi.mock('../../renderer/components/ContextPanel', () => ({ ContextPanel: () => null }));
vi.mock('../../renderer/components/MessageCard', () => ({ MessageCard: () => null }));
vi.mock('../../renderer/components/WelcomeView', () => ({ WelcomeView: () => null }));
vi.mock('../../renderer/components/Titlebar', () => ({ Titlebar: () => null }));

async function openSessions(selectFiles = async () => ['/example/A-only.txt']) {
  const send = vi.fn<(event: ClientEvent) => void>();
  vi.stubGlobal('electronAPI', {
    send,
    on: () => () => {},
    invoke: async () => [],
    selectFiles,
    mcp: { getServerStatus: async () => [] },
    config: { get: async () => ({ theme: 'light' }), isConfigured: async () => true },
    getSystemTheme: async () => ({ shouldUseDarkColors: false }),
  });
  const { default: App } = await import('../../renderer/App');
  const store = useAppStore.getState();
  for (const id of ['A', 'B']) {
    store.addSession({
      id,
      title: 'Chat ' + id,
      status: 'idle',
      createdAt: 1,
      updatedAt: 1,
      cwd: '/example/' + id,
      mountedPaths: [],
      allowedTools: [],
      memoryEnabled: false,
    });
  }
  store.setActiveSession('A');
  render(createElement(App));
  await screen.findByTitle(i18n.t('welcome.attachFiles'));
  return () =>
    send.mock.calls.flatMap(([event]) =>
      event.type === 'session.continue' ? [event.payload] : []
    );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useAppStore.setState(useAppStore.getInitialState());
});

const input = () => screen.getByPlaceholderText(i18n.t('chat.typeMessage'));
const attach = () => fireEvent.click(screen.getByTitle(i18n.t('welcome.attachFiles')));

async function switchTo(id: string) {
  await act(async () => {
    fireEvent.click(screen.getByText('Chat ' + id));
  });
  expect(useAppStore.getState().activeSessionId).toBe(id);
}

async function submit(text: string) {
  fireEvent.input(input(), { target: { value: text } });
  await act(async () => {
    fireEvent.click(screen.getByTitle(i18n.t('chat.sendMessage')));
  });
}

it('sends only the active draft and restores the original file on return', async () => {
  const sent = await openSessions();
  attach();
  await screen.findByText('A-only.txt');
  await switchTo('B');
  await submit('B text');
  expect(sent()[0]).toMatchObject({ sessionId: 'B', content: [{ type: 'text', text: 'B text' }] });
  await switchTo('A');
  expect(screen.getByText('A-only.txt')).toBeTruthy();
  await submit('A text');
  expect(sent()[1]).toMatchObject({
    sessionId: 'A',
    content: [
      { type: 'file_attachment', relativePath: '/example/A-only.txt' },
      { type: 'text', text: 'A text' },
    ],
  });
  expect(screen.queryByText('A-only.txt')).toBeNull();
});

it('retains pasted images and dropped inline files only in their source session', async () => {
  const sent = await openSessions();
  const image = new File(['pixel'], 'image.png', { type: 'image/png' });
  fireEvent.paste(input(), {
    clipboardData: { items: [{ type: image.type, getAsFile: () => image }] },
  });
  await screen.findByAltText(i18n.t('common.pastedImageAlt', { index: 1 }));
  fireEvent.drop(input(), {
    dataTransfer: { files: [new File(['abc'], 'notes.txt', { type: 'text/plain' })] },
  });
  await screen.findByText('notes.txt');
  await switchTo('B');
  expect(screen.queryByAltText(i18n.t('common.pastedImageAlt', { index: 1 }))).toBeNull();
  expect(screen.queryByText('notes.txt')).toBeNull();
  await submit('B text');
  expect(sent()[0]?.content).toEqual([{ type: 'text', text: 'B text' }]);
  await switchTo('A');
  await submit('');
  expect(sent()[1]?.content).toMatchObject([
    { type: 'image', source: { media_type: 'image/png', data: btoa('pixel') } },
    { type: 'file_attachment', filename: 'notes.txt', inlineDataBase64: btoa('abc') },
  ]);
});

it('routes late picker results to the originating session', async () => {
  let resolve!: (paths: string[]) => void;
  const files = new Promise<string[]>((done) => {
    resolve = done;
  });
  await openSessions(() => files);
  attach();
  await switchTo('B');
  await act(async () => resolve(['/example/late.txt']));
  expect(screen.queryByText('late.txt')).toBeNull();
  await switchTo('A');
  expect(screen.getByText('late.txt')).toBeTruthy();
});

it('discards pending and selected files when the source session is deleted', async () => {
  let resolve!: (paths: string[]) => void;
  const files = new Promise<string[]>((done) => {
    resolve = done;
  });
  const select = vi
    .fn<() => Promise<string[]>>()
    .mockResolvedValueOnce(['/example/first.txt'])
    .mockReturnValue(files);
  await openSessions(select);
  attach();
  await screen.findByText('first.txt');
  attach();
  await switchTo('B');
  act(() => useAppStore.getState().removeSession('A'));
  await act(async () => resolve(['/example/late.txt']));
  expect(screen.queryByText('first.txt')).toBeNull();
  expect(screen.queryByText('late.txt')).toBeNull();
  expect(useAppStore.getState().sessionStates.A).toBeUndefined();
});
