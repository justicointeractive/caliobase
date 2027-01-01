import { randomUUID } from 'crypto';

type Member = { organizationId: string; userId: string; roles: string[] };

/** Adds a second person to the website, as an invitation link does. */
export async function createMember(ownerToken: string) {
  const invitation = await send<{ token: string }>(
    'POST',
    'organization/invitation',
    ownerToken,
    { roles: ['writer'] }
  );
  const { accessToken } = await send<{ accessToken: string }>(
    'POST',
    'auth/user/create',
    undefined,
    {
      email: `john.doe+${randomUUID()}@example.com`,
      password: 'made-up-password-2',
      profile: { firstName: 'John', lastName: 'Doe' },
    }
  );
  const member = await send<Member>(
    'POST',
    `organization/invitation/${invitation.token}/claim`,
    accessToken
  );

  return {
    ...member,
    readRoles: async () => {
      const { roles } = await send<Member>(
        'GET',
        `organization/member/${member.userId}`,
        ownerToken
      );
      return roles;
    },
  };
}

async function send<T>(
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
