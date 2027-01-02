import { randomUUID } from 'crypto';
import { send } from './api';
import { token } from './session';

type Member = { organizationId: string; userId: string; roles: string[] };

export async function createInvitation(role: 'writer' | 'guest') {
  const invitation = await send<{ token: string }>(
    'POST',
    'organization/invitation',
    token(),
    { roles: [role] }
  );
  return invitation.token;
}

/** Adds another person to the website, as an invitation link does. */
export async function createMember(role: 'writer' | 'guest') {
  const person = {
    email: `john.doe+${randomUUID()}@example.com`,
    password: 'made-up-password-2',
    profile: { firstName: 'John', lastName: 'Doe' },
  };
  const invitation = await createInvitation(role);
  const user = await send<{ accessToken: string }>(
    'POST',
    'auth/user/create',
    undefined,
    person
  );
  const member = await send<Member>(
    'POST',
    `organization/invitation/${invitation}/claim`,
    user.accessToken
  );
  const session = await send<{ accessToken: string }>(
    'POST',
    `organization/${member.organizationId}/token`,
    user.accessToken,
    {}
  );

  return {
    ...member,
    email: person.email,
    password: person.password,
    token: session.accessToken,
    readRoles: async () => {
      const { roles } = await send<Member>(
        'GET',
        `organization/member/${member.userId}`,
        token()
      );
      return roles;
    },
  };
}
