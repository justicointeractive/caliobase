export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * The generated API client rejects with the response itself. Other clients
 * reject with an error that holds the response.
 */
function getResponse(error: unknown) {
  if (!isRecord(error)) {
    return undefined;
  }
  return isRecord(error['response']) ? error['response'] : error;
}

export function getResponseStatus(error: unknown) {
  const status = getResponse(error)?.['status'];
  return typeof status === 'number' ? status : undefined;
}

export function getResponseMessages(error: unknown): string[] {
  const response = getResponse(error);
  const body = [response?.['error'], response?.['data']].find(isRecord);
  const message = body?.['message'];
  return (Array.isArray(message) ? message : [message]).filter(
    (value): value is string => typeof value === 'string'
  );
}

export function getEntityTag(response: unknown) {
  const headers = isRecord(response) ? response['headers'] : undefined;
  const get = isRecord(headers) ? headers['get'] : undefined;
  const tag: unknown =
    typeof get === 'function' ? get.call(headers, 'etag') : undefined;
  return typeof tag === 'string' ? tag : undefined;
}

const connectionFailure =
  /failed to fetch|networkerror|network error|load failed/i;

export function isConnectionFailure(error: unknown) {
  return (
    getResponseStatus(error) == null &&
    error instanceof Error &&
    connectionFailure.test(error.message)
  );
}

/**
 * Caliobase also answers 401 when a signed-in person lacks permission, and then
 * says what for. It only says `Unauthorized` when it doesn't know who is asking.
 */
export function isPermissionFailure(error: unknown) {
  const status = getResponseStatus(error);
  return (
    status === 403 ||
    (status === 401 &&
      getResponseMessages(error).some((message) => message !== 'Unauthorized'))
  );
}

export function isSignInExpired(error: unknown) {
  return getResponseStatus(error) === 401 && !isPermissionFailure(error);
}
