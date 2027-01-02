import { EmailLayout } from '../emails/layout';
import { Role } from '../entity-module/roles';

export const TOKEN_TOKEN = `\${token}` as const;

export type TokenAbsoluteUrl =
  `https://${string}${typeof TOKEN_TOKEN}${string}`;

/**
 * The part of a mail transport that Caliobase calls. Any Nodemailer version's
 * transport fits, so a site can update Nodemailer separately from Caliobase.
 */
export interface EmailTransport {
  sendMail(message: {
    to: string;
    subject: string;
    html: string;
  }): Promise<unknown>;
}

export type MetaUrls = {
  forgotPassword: TokenAbsoluteUrl;
};

export function formatWithToken(url: TokenAbsoluteUrl, token: string) {
  return url.replaceAll(TOKEN_TOKEN, token);
}

type Overwrite<T, U> = Omit<T, keyof U> & U;

export type CaliobaseConfigOptions = Overwrite<
  Omit<CaliobaseConfig, 'getTrustedOrigins'>,
  {
    guestRole?: Role | false;
  }
>;

export class CaliobaseConfig {
  urls!: MetaUrls;
  emailTransport!: EmailTransport;
  /**
   * Lets anyone with an account join any organization, with this role. Off
   * unless it is set.
   */
  guestRole!: Role | false;
  allowCreateOwnOrganizations!: boolean;

  /** Whether people can sign in with a code sent by email. On unless it is set. */
  allowOneTimeCodes?: boolean;

  emailTemplates?: {
    layout?: typeof EmailLayout;
  };

  /**
   * Other sites that can sign people in with a social account, such as
   * `https://admin.example.com` or `http://localhost:4201`. The result of a
   * sign-in is only sent to these, to the site in `urls.forgotPassword`, and to
   * the site that the sign-in service returns to.
   */
  socialSignInOrigins?: string[];

  constructor(options: CaliobaseConfigOptions) {
    Object.assign(this, options);
    this.guestRole = options.guestRole ?? false;
    this.getTrustedOrigins();
  }

  /** The sites that can receive the result of a social sign-in. */
  getTrustedOrigins(): string[] {
    for (const origin of this.socialSignInOrigins ?? []) {
      if (getOrigin(origin) !== origin) {
        throw new Error(
          `'${origin}' in socialSignInOrigins isn't the address of a site. ` +
            `Use one like 'https://admin.example.com', with no path and no '*'.`
        );
      }
    }
    // password reset links already go there, so the site trusts it
    const admin = getOrigin(this.urls?.forgotPassword);
    return [
      ...new Set([
        ...(admin ? [admin] : []),
        ...(this.socialSignInOrigins ?? []),
      ]),
    ];
  }
}

/** The site that an address is on, or null if it isn't a web address. */
export function getOrigin(address: unknown): string | null {
  try {
    const { protocol, hostname, origin } = new URL(String(address));
    return /^https?:$/.test(protocol) && !hostname.includes('*')
      ? origin
      : null;
  } catch {
    return null;
  }
}
