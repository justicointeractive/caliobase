import { randomBytes } from 'crypto';

/** What a sign-in service can send back. Anything else is left out. */
const fields = [
  'id_token',
  'access_token',
  'token_type',
  'expires_in',
  'scope',
  'code',
  'state',
  'session_state',
  'iss',
  'error',
  'error_description',
  'error_uri',
];

/** Runs in the browser. */
const deliver = `function (data, fields, origins) {
  if (!data) {
    data = {};
    [location.search, location.hash].forEach(function (part) {
      new URLSearchParams(part.substring(1)).forEach(function (value, key) {
        if (fields.indexOf(key) !== -1) {
          data[key] = value;
        }
      });
    });
    history.replaceState(null, '', location.pathname);
  }
  var message = document.getElementById('message');
  if (!window.opener) {
    message.textContent =
      'This window lost track of the page that opened it. Close it, go back to that page and sign in again.';
    return;
  }
  origins.concat(location.origin).forEach(function (origin, i, all) {
    if (all.indexOf(origin) === i) {
      window.opener.postMessage(
        { type: data.error ? 'reject' : 'resolve', data: data },
        origin
      );
    }
  });
  message.textContent =
    'Signing in… If this window stays open, the site that opened it is not allowed to sign people in here. ' +
    'Whoever runs it can add its address to socialSignInOrigins in the Caliobase configuration.';
}`;

/**
 * The page that a social sign-in comes back to. It hands the result to the
 * window that opened it, if that is a site that the result is meant for.
 */
export function socialReturnPage({
  result,
  origins,
}: {
  /** The form the sign-in service sent, or null when it is in the address. */
  result: unknown;
  /** The sites that can receive the result, as well as this page's own. */
  origins: string[];
}): { html: string; headers: Record<string, string> } {
  const nonce = randomBytes(16).toString('base64');
  const data =
    result == null ? null : pickText(result as Record<string, unknown>, fields);

  return {
    headers: {
      'Content-Security-Policy': [
        `default-src 'none'`,
        `script-src 'nonce-${nonce}'`,
        `base-uri 'none'`,
        `form-action 'none'`,
        `frame-ancestors 'none'`,
      ].join('; '),
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    },
    html: `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Signing in</title>
  </head>
  <body>
    <p id="message">Signing in…</p>
    <script nonce="${nonce}">
      (${deliver})(
        ${toScript(data)},
        ${toScript(fields)},
        ${toScript(origins)}
      );
    </script>
  </body>
</html>
`,
  };
}

/** A value as JavaScript that is safe inside a \`<script>\`. */
export function toScript(value: unknown) {
  return JSON.stringify(value).replace(
    /[<>&\u2028\u2029]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`
  );
}

function pickText(value: Record<string, unknown>, names: string[]) {
  return Object.fromEntries(
    names
      .filter((name) => typeof value[name] === 'string')
      .map((name) => [name, value[name]])
  );
}
