import { IncomingHttpHeaders, ServerResponse } from 'http';

export type RequestUser = Pick<Express.Request, 'user'> & {
  headers?: IncomingHttpHeaders;
  res?: Pick<ServerResponse, 'setHeader' | 'appendHeader'>;
};
