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
  CaliobaseConfig,
  {
    guestRole?: Role | false;
  }
>;

export class CaliobaseConfig {
  urls!: MetaUrls;
  emailTransport!: EmailTransport;
  guestRole!: Role | false;
  allowCreateOwnOrganizations!: boolean;
  emailTemplates?: {
    layout?: typeof EmailLayout;
  };

  constructor(options: CaliobaseConfigOptions) {
    Object.assign(this, options);
    this.guestRole = options.guestRole ?? 'guest';
  }
}
