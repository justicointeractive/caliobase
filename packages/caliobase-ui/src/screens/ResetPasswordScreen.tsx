import clsx from 'clsx';
import { useId, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Branding } from '../components/Branding';
import { PendingButton } from '../components/PendingButton';
import { TextInput } from '../components/TextInput';
import { useApiContext } from '../context/ApiContext';
import { getResponseStatus, isConnectionFailure } from '../lib/errorResponse';
import { focusRing } from '../lib/focusRing';
import { touchTarget } from '../lib/touch';

const linkClassName = clsx(
  'flex items-center justify-center rounded px-2 py-1 text-indigo-700',
  touchTarget,
  focusRing
);

/** Where the link in a "forgot password" email leads. */
export function ResetPasswordScreen() {
  const { api } = useApiContext();
  const token = useSearchParams()[0].get('token') ?? '';
  const [password, setPassword] = useState('');
  const [isChanged, setIsChanged] = useState(false);
  const [message, setMessage] = useState<string>();
  const messageId = useId();

  const savePassword = async () => {
    setMessage(undefined);
    try {
      if (password === '') {
        throw new EmptyPasswordError();
      }
      await api.auth.resetWithToken?.({ token, password });
      setIsChanged(true);
    } catch (error) {
      setMessage(describeProblem(error));
      throw error;
    }
  };

  return (
    <div className="flex min-h-screen flex-col place-content-center place-items-center gap-3 bg-gray-200 p-3">
      <div className="m-auto grid w-[300px] max-w-full grid-cols-1 gap-2">
        <Branding className="mb-4" />
        <form
          className="grid grid-cols-1 gap-3 rounded bg-white p-2"
          onSubmit={(e) => e.preventDefault()}
        >
          <h1 className="text-center text-lg font-bold text-gray-600">
            Choose a new password
          </h1>
          {isChanged ? (
            <p role="status" className="text-center">
              Your password is changed.
            </p>
          ) : (
            <>
              <TextInput
                label="New password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-describedby={message && messageId}
              />
              {message && (
                <p
                  id={messageId}
                  role="alert"
                  className="font-bold text-red-700"
                >
                  {message}
                </p>
              )}
              <PendingButton
                type="submit"
                className={clsx(
                  'rounded bg-indigo-700 p-3 font-bold text-white',
                  focusRing
                )}
                onClick={savePassword}
              >
                Save new password
              </PendingButton>
            </>
          )}
          <Link to="/" className={linkClassName}>
            Log in
          </Link>
        </form>
      </div>
    </div>
  );
}

class EmptyPasswordError extends Error {}

function describeProblem(error: unknown) {
  if (error instanceof EmptyPasswordError) {
    return 'Type a new password first.';
  }
  if (isConnectionFailure(error)) {
    return 'The connection was lost. Check your internet connection, then try again.';
  }
  switch (getResponseStatus(error)) {
    case 401:
      return 'This link doesn’t work any more. Ask for a new one with “Forgot Password”.';
    case 429:
      return 'Too many tries. Wait a few minutes, then try again.';
    default:
      return 'Your password wasn’t changed. Wait a minute, then try again.';
  }
}
