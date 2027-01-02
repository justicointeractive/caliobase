/** @jest-environment jsdom */
import { socialSignInPopup } from './socialSignInPopup';

const API = 'https://site.example';
const url = ({ state = 'state-1' }: { state?: string | null } = {}) => {
  const url = new URL('https://login.example/authorize');
  url.searchParams.set('redirect_uri', `${API}/api/auth/return`);
  if (state) {
    url.searchParams.set('state', state);
  }
  return url.toString();
};

describe('socialSignInPopup', () => {
  const popup = { closed: false, close: jest.fn(), focus: jest.fn() };
  const send = (
    data: unknown,
    { origin = API, source = popup as unknown } = {}
  ) => {
    const event = new MessageEvent('message', { data, origin });
    // jsdom only takes a real window in the constructor
    Object.defineProperty(event, 'source', { value: source });
    window.dispatchEvent(event);
  };

  beforeEach(() => {
    jest.useFakeTimers();
    popup.closed = false;
    popup.close.mockClear();
    window.open = jest.fn(() => popup as unknown as Window);
  });
  afterEach(() => jest.useRealTimers());

  const settled = async (promise: Promise<unknown>) => {
    const pending = Symbol('pending');
    return (await Promise.race([promise, Promise.resolve(pending)])) === pending
      ? 'pending'
      : 'settled';
  };

  it('gives back the answer to this sign-in', async () => {
    const result = socialSignInPopup(url());
    send({ type: 'resolve', data: { id_token: 't', state: 'state-1' } });
    await expect(result).resolves.toMatchObject({ id_token: 't' });
    expect(popup.close).toHaveBeenCalled();
  });

  it("refuses an answer to a sign-in it didn't start", async () => {
    for (const state of ['state-2', undefined]) {
      const result = socialSignInPopup(url());
      send({ type: 'resolve', data: { id_token: 't', state } });
      await expect(result).rejects.toThrow(/start again/);
    }
  });

  it('ignores other windows, and other sites in its own window', async () => {
    const result = socialSignInPopup(url());
    const answer = {
      type: 'resolve',
      data: { id_token: 't', state: 'state-1' },
    };
    send(answer, { origin: 'https://other.example' });
    send(answer, { source: {} });
    send(null);
    send('text');
    expect(await settled(result)).toBe('pending');
    send(answer);
    await expect(result).resolves.toBeTruthy();
  });

  it('works with a server that sends no state yet', async () => {
    const result = socialSignInPopup(url({ state: null }));
    send({ type: 'resolve', data: { id_token: 't' } });
    await expect(result).resolves.toMatchObject({ id_token: 't' });
  });

  it('says why the sign-in service refused', async () => {
    const result = socialSignInPopup(url());
    send({
      type: 'reject',
      data: {
        error: 'access_denied',
        error_description: 'Not allowed',
        state: 'state-1',
      },
    });
    await expect(result).rejects.toThrow('Not allowed');
  });

  it('stops when the window is closed, and stops listening', async () => {
    const remove = jest.spyOn(window, 'removeEventListener');
    const result = socialSignInPopup(url());
    popup.closed = true;
    jest.advanceTimersByTime(1_000);
    await expect(result).rejects.toThrow(/closed/);
    expect(remove).toHaveBeenCalledWith('message', expect.any(Function));
  });
});
