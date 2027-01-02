import { JSDOM } from 'jsdom';
import { Issuer } from 'openid-client';
import {
  createTestingModule,
  useTestingModule,
} from '../../test/createTestingModule';
import { CaliobaseConfig, CaliobaseConfigOptions } from '../../config';
import { OpenIdConnectSocialProvider } from './openid-connect.social-provider';

const API = 'https://site.example';
const ADMIN = 'https://admin.example';
const RETURN = '/auth/social/authUrl/return';

function oidcProvider() {
  const provider = new OpenIdConnectSocialProvider({
    key: 'test',
    label: 'Test',
    clientId: 'client',
    issuer: 'https://login.example',
    redirectUri: `${API}/api${RETURN}`,
  });
  provider.init = async () => {
    const issuer = new Issuer({
      issuer: 'https://login.example',
      authorization_endpoint: 'https://login.example/authorize',
    });
    provider.client = new issuer.Client({ client_id: 'client' });
  };
  return provider;
}

/** Opens the page the way a browser does, and records what it does. */
function open(
  html: string,
  { opener = true, url = `${API}/api${RETURN}` } = {}
) {
  const messages: { message: { type: string; data: object }; to: string }[] =
    [];
  const { window } = new JSDOM(html, {
    url,
    runScripts: 'dangerously',
    beforeParse(window) {
      Object.assign(window, {
        opener: opener
          ? {
              postMessage: (message: never, to: string) =>
                messages.push({ message, to }),
            }
          : null,
      });
    },
  });
  const ran = (window as unknown as { ran?: boolean }).ran;
  const text = window.document.getElementById('message')?.textContent ?? '';
  const scripts = window.document.querySelectorAll('script').length;
  const address = window.location.href;
  window.close();
  return { messages, ran, text, scripts, address };
}

describe('the page a social sign-in comes back to', () => {
  const { request } = useTestingModule(async () => ({
    module: await createTestingModule({
      typeormOptions: { type: 'sqlite', database: ':memory:' },
      socialProviders: [oidcProvider()],
      config: { socialSignInOrigins: [ADMIN] },
    }),
  }));

  const back = async (form: string) =>
    await request
      .post(RETURN)
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .send(form);

  const markup = [
    `</script><script>window.ran = true</script>`,
    `</ScRiPt ><img src=x onerror="window.ran=true">`,
    `<!--<script>`,
    `"};window.ran = true;//`,
    `\u2028window.ran = true\u2029`,
    `\${window.ran = true}`,
  ];

  it.each(markup)('shows markup as text: %s', async (html) => {
    const value = encodeURIComponent(html);
    for (const form of [
      `id_token=${value}`,
      `error=${value}&error_description=${value}`,
      `${value}=x&id_token=ok`,
      `id_token[a]=${value}&state[]=${value}`,
      `id_token=ok&other=${value}`,
    ]) {
      const { text: html } = await back(form);
      const page = open(html);
      expect(page.ran).toBeUndefined();
      expect(page.scripts).toBe(1);
      expect(page.messages.length).toBeGreaterThan(0);
    }
    // and what it does pass on is what was sent
    const { messages } = open((await back(`id_token=${value}`)).text);
    expect(messages[0].message).toEqual({
      type: 'resolve',
      data: { id_token: html },
    });
  });

  it('answers only the sites it trusts', async () => {
    for (const html of [
      (await back('id_token=secret&state=s')).text,
      (await request.get(RETURN)).text,
    ]) {
      const { messages } = open(html, {
        url: `${API}/api${RETURN}#id_token=secret&state=s`,
      });
      expect(messages.map(({ to }) => to).sort()).toEqual([
        ADMIN,
        'https://example.org',
        API,
      ]);
      for (const { message } of messages) {
        expect(message).toEqual({
          type: 'resolve',
          data: { id_token: 'secret', state: 's' },
        });
      }
    }
  });

  it('passes on a refusal by the sign-in service', async () => {
    const { messages } = open(
      (await back('error=access_denied&error_description=No&state=s')).text
    );
    expect(messages[0].message).toEqual({
      type: 'reject',
      data: { error: 'access_denied', error_description: 'No', state: 's' },
    });
  });

  it('keeps the result out of caches, history and other pages', async () => {
    for (const response of [
      await back('id_token=secret'),
      await request.get(`${RETURN}?id_token=secret`),
    ]) {
      expect(response.headers).toMatchObject({
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer',
        'x-content-type-options': 'nosniff',
        'content-type': expect.stringContaining('text/html'),
      });
      const policy = response.headers['content-security-policy'];
      expect(policy).toContain("default-src 'none'");
      const nonce = /'nonce-([^']+)'/.exec(policy)?.[1];
      expect(response.text).toContain(`<script nonce="${nonce}">`);
    }
    const again = [await back(''), await back('')].map(
      ({ headers }) => headers['content-security-policy']
    );
    expect(again[0]).not.toEqual(again[1]);
    const { address } = open((await request.get(RETURN)).text, {
      url: `${API}/api${RETURN}?code=secret#id_token=secret`,
    });
    expect(address).toBe(`${API}/api${RETURN}`);
  });

  it('says what to do when nobody can receive the answer', async () => {
    const { text, messages } = open((await back('id_token=secret')).text, {
      opener: false,
    });
    expect(messages).toEqual([]);
    expect(text).toMatch(/sign in again/);
    expect(text).not.toContain('secret');
    expect(open((await back('id_token=x')).text).text).toMatch(
      /socialSignInOrigins/
    );
  });

  describe('starting a sign-in', () => {
    const start = async (origin?: string) => {
      const test = request.post('/auth/social/authUrl');
      if (origin) {
        void test.set('Origin', origin);
      }
      return await test.send({ provider: 'openidconnect:test' });
    };

    it.each([ADMIN, API, 'https://example.org', undefined])(
      'works from a trusted site, and from an app with no site: %s',
      async (origin) => {
        const { status, body } = await start(origin);
        expect(status).toBe(201);
        const { searchParams } = new URL(body.authUrl);
        expect(searchParams.get('nonce')).toBe(body.nonce);
        expect(searchParams.get('state')?.length).toBeGreaterThan(20);
        expect(Object.keys(body).sort()).toEqual(['authUrl', 'nonce']);
      }
    );

    it('uses a new state each time', async () => {
      const [one, two] = [await start(), await start()].map(({ body }) =>
        new URL(body.authUrl).searchParams.get('state')
      );
      expect(one).not.toEqual(two);
    });

    it.each([
      'https://other.example',
      'null',
      `${ADMIN}:8443`,
      'http://admin.example',
    ])('says why it is refused from %s', async (origin) => {
      const { status, body } = await start(origin);
      expect(status).toBe(403);
      expect(body.message).toContain(origin);
      expect(body.message).toContain('socialSignInOrigins');
    });

    it('says which provider is unknown', async () => {
      const { status, body } = await request
        .post('/auth/social/authUrl')
        .send({ provider: 'nope' });
      expect(status).toBe(400);
      expect(body.message).toContain('nope');
    });
  });
});

describe('the sites that a sign-in result can go to', () => {
  const origins = (config: Partial<CaliobaseConfigOptions>) =>
    new CaliobaseConfig(config as CaliobaseConfigOptions).getTrustedOrigins();

  it('are the admin that password reset links open, and any listed', () => {
    const urls = {
      forgotPassword: 'https://cms.example/reset=${token}',
    } as const;
    expect(origins({ urls })).toEqual(['https://cms.example']);
    expect(
      origins({
        urls,
        socialSignInOrigins: ['http://localhost:4201', 'https://cms.example'],
      })
    ).toEqual(['https://cms.example', 'http://localhost:4201']);
  });

  it('are none when the site names none', () => {
    for (const config of [
      {},
      { urls: null },
      { urls: { forgotPassword: null } },
      { urls: { forgotPassword: 'not an address' } },
    ]) {
      expect(origins(config as never)).toEqual([]);
    }
  });

  it.each([
    '*',
    'null',
    '',
    'admin.example',
    'https://admin.example/',
    'https://admin.example/cms',
    'https://*.example',
    'javascript:alert(1)',
  ])("stop the app from starting when one isn't an address: %s", (origin) => {
    expect(() => origins({ socialSignInOrigins: [origin] })).toThrow(
      /socialSignInOrigins/
    );
  });
});
