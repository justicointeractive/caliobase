import { act, fireEvent, render, screen } from '@testing-library/react';
import { CancelationError } from '../lib/CancelationError';
import { PendingButton } from './PendingButton';

function deferred() {
  let resolve: () => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<void>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

describe('PendingButton', () => {
  const getButton = () => screen.getByRole('button', { name: 'Save' });

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it.each([
    ['works', (action: ReturnType<typeof deferred>) => action.resolve()],
    [
      'fails',
      (action: ReturnType<typeof deferred>) => action.reject(new Error()),
    ],
    [
      'is canceled',
      (action: ReturnType<typeof deferred>) =>
        action.reject(new CancelationError()),
    ],
  ])(
    'keeps its name while it waits and when it %s',
    async (_result, finish) => {
      const action = deferred();
      render(
        <PendingButton onClick={() => action.promise}>Save</PendingButton>
      );

      fireEvent.click(getButton());
      expect(getButton().getAttribute('aria-busy')).toBe('true');

      await act(async () => finish(action));
      expect(getButton().getAttribute('aria-busy')).toBe('false');
      expect(getButton().querySelector('svg')).not.toBeNull();

      act(() => {
        jest.runAllTimers();
      });
      expect(getButton().querySelector('svg')).toBeNull();
    }
  );

  it('runs once at a time, and again right after a failure', async () => {
    const first = deferred();
    const onClick = jest
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(undefined);
    render(<PendingButton onClick={onClick}>Save</PendingButton>);

    fireEvent.click(getButton());
    fireEvent.click(getButton());
    expect(onClick).toHaveBeenCalledTimes(1);

    await act(async () => first.reject(new Error()));
    await act(async () => {
      fireEvent.click(getButton());
    });
    expect(onClick).toHaveBeenCalledTimes(2);
  });
});
