import clsx from 'clsx';
import { useId, useState } from 'react';
import { useApiContext } from '../context/ApiContext';
import { DifferentUserError, useUserContext } from '../context/UserContext';
import { bearerToken } from '../lib/bearerToken';
import { CancelationError } from '../lib/CancelationError';
import { getResponseStatus, isConnectionFailure } from '../lib/errorResponse';
import { focusRing } from '../lib/focusRing';
import { signInWithProvider } from '../lib/signInWithProvider';
import { touchTarget } from '../lib/touch';
import { ModalDialog } from './ModalDialog';
import { PendingButton } from './PendingButton';
import { TextInput } from './TextInput';

const buttonClassName = clsx(
  'rounded bg-indigo-700 p-3 font-bold text-white',
  focusRing
);

/** Signs the same person in again without closing the page they're on. */
export function SignInAgainDialog({
  open,
  onClose,
  onSignedIn,
}: {
  open: boolean;
  onClose: () => void;
  onSignedIn: () => void;
}) {
  const { api, caliobaseUiConfiguration, root } = useApiContext();
  const { renewAccessToken, user } = useUserContext();
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string>();

  const titleId = useId();
  const messageId = useId();

  const socialProviders = root?.socialProviders ?? [];
  const [showPassword, setShowPassword] = useState(
    caliobaseUiConfiguration.baseApiParams.preferredLoginMethod !== 'social'
  );

  const email = user?.user.email ?? '';

  const signIn = async (getUserToken: () => Promise<string>) => {
    setMessage(undefined);
    try {
      const organizationId = user?.organization.id ?? '';
      const { data } = await api.organization.getOrganizationToken(
        organizationId,
        {},
        { headers: { ...bearerToken(await getUserToken()) } }
      );
      await renewAccessToken(data.accessToken);
      setPassword('');
      onSignedIn();
    } catch (error) {
      setMessage(describeSignInProblem(error, email));
      throw error;
    }
  };

  return (
    <ModalDialog
      open={open}
      setOpen={onClose}
      aria-labelledby={titleId}
      aria-describedby={message && messageId}
    >
      <form
        className="grid w-[300px] max-w-full gap-3"
        onSubmit={(e) => e.preventDefault()}
      >
        <div>
          <h2 id={titleId} className="text-lg font-bold">
            Sign in again
          </h2>
          <p>Your changes will still be here.</p>
        </div>
        {showPassword && (
          <>
            <TextInput
              label="Email"
              type="email"
              autoComplete="username"
              value={email}
              readOnly
            />
            <TextInput
              label="Password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-describedby={message && messageId}
            />
          </>
        )}
        {message && (
          <p id={messageId} role="alert" className="font-bold text-red-700">
            {message}
          </p>
        )}
        {showPassword && (
          <PendingButton
            type="submit"
            className={buttonClassName}
            onClick={() =>
              signIn(async () => {
                const { data } = await api.auth.loginUser({ email, password });
                return data.accessToken;
              })
            }
          >
            Sign in
          </PendingButton>
        )}
        {socialProviders.map(({ name, label }) => (
          <PendingButton
            key={name}
            className={buttonClassName}
            onClick={() => signIn(() => signInWithProvider(api, name))}
          >
            Sign in with {label}
          </PendingButton>
        ))}
        {!showPassword && (
          <button
            type="button"
            className={clsx(
              'rounded p-2 text-sm text-gray-700',
              touchTarget,
              focusRing
            )}
            onClick={() => setShowPassword(true)}
          >
            Sign in with a password
          </button>
        )}
        <button
          type="button"
          className={clsx(
            'rounded p-2 text-sm text-gray-700',
            touchTarget,
            focusRing
          )}
          onClick={onClose}
        >
          Cancel
        </button>
      </form>
    </ModalDialog>
  );
}

function describeSignInProblem(error: unknown, email: string) {
  if (error instanceof CancelationError) {
    return 'The sign-in window was closed. Try again.';
  }
  if (error instanceof DifferentUserError) {
    return `That’s a different account. Sign in as ${email} to save your changes.`;
  }
  if (isConnectionFailure(error)) {
    return 'The connection was lost. Check your internet connection, then try again.';
  }
  switch (getResponseStatus(error)) {
    case 400:
    case 401:
      return 'That password isn’t right. Try again.';
    case 429:
      return 'Too many tries. Wait a few minutes, then try again.';
    default:
      return 'Signing in didn’t work. Wait a minute, then try again.';
  }
}
