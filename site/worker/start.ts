import { EngineClient, type WorkerLike } from './client.ts';
import engineUrl from './engine.ts?worker&url';
import { POLICY_NAME } from './policy.ts';

/** The type library has no Trusted Types yet. */
interface TrustedTypes {
  readonly createPolicy: (
    name: string,
    rules: { readonly createScriptURL: (url: string) => string },
  ) => { readonly createScriptURL: (url: string) => string };
}

function trusted(url: string): string {
  const { trustedTypes } = globalThis as { readonly trustedTypes?: TrustedTypes };
  if (trustedTypes === undefined) return url;
  const refuse = (): never => {
    throw new TypeError('not the engine');
  };
  const rules = { createScriptURL: (wanted: string) => (wanted === url ? wanted : refuse()) };
  return trustedTypes.createPolicy(POLICY_NAME, rules).createScriptURL(url);
}

export function startEngine(): EngineClient {
  const url = trusted(engineUrl);
  return new EngineClient(() => new Worker(url, { type: 'module' }) as WorkerLike);
}
