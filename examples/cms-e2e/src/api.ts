/** Calls the API the way another person or program would. */
export async function send<T>(
  method: string,
  path: string,
  token?: string,
  body?: object
) {
  const response = await fetch(`http://localhost:5201/api/${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token && { authorization: `Bearer ${token}` }),
    },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`${method} ${path}: ${await response.text()}`);
  }
  const result: T = await response.json();
  return result;
}
