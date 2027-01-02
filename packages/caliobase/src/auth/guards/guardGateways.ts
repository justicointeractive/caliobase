import { CanActivate, ExecutionContext, Type } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ModulesContainer, Reflector } from '@nestjs/core';
import { JwtAuthGuard } from './jwt.guard';

// from '@nestjs/websockets', which an app only has if it uses gateways
const GATEWAY_METADATA = 'websockets:is_gateway';

/**
 * Nest doesn't use the guards that are for every route on websocket messages,
 * so this adds Caliobase's to each gateway. Nest makes every provider before it
 * connects the gateways, so this has to run in one.
 */
export function guardGateways(modules: ModulesContainer, reflector: Reflector) {
  const guard = new GatewayGuard(reflector);
  for (const { providers } of modules.values()) {
    for (const { metatype } of providers.values()) {
      if (metatype && Reflect.hasMetadata(GATEWAY_METADATA, metatype)) {
        const others = (
          (Reflect.getMetadata(GUARDS_METADATA, metatype) ?? []) as (
            | Type<CanActivate>
            | CanActivate
          )[]
        ).filter((other) => !(other instanceof GatewayGuard));
        Reflect.defineMetadata(GUARDS_METADATA, [guard, ...others], metatype);
      }
    }
  }
  return guard;
}

export class GatewayGuard extends JwtAuthGuard {
  override async canActivate(context: ExecutionContext) {
    try {
      return await super.canActivate(context);
    } catch (error) {
      throw toWsException(error);
    }
  }
}

/** Nest only tells the sender about its own kind of error. */
function toWsException(error: unknown) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { WsException } = require('@nestjs/websockets');
    return new WsException(
      error instanceof Error ? error.message : 'Unauthorized'
    );
  } catch {
    return error;
  }
}
