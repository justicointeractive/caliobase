export type CaliobaseJwtPayload = {
  userId?: string;
  organizationId?: string;
  /** A machine's short-lived pass, which it got for another token. */
  machine?: boolean;
};
