import { createElement, useEffect, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import { Orthodrome } from '../Orthodrome';
import type { OrthodromeConfig } from '../config/OrthodromeConfig';
import { OrthodromeContext } from './context';

interface WithInstance {
  /** A pre-built instance. Mutually exclusive with `config`. */
  instance: Orthodrome;
  config?: never;
}
interface WithConfig {
  /** Config used to build an instance managed by the provider. */
  config: OrthodromeConfig;
  instance?: never;
}

export type OrthodromeProviderProps = (WithInstance | WithConfig) & {
  /** Call `init()` automatically on mount (default true). */
  autoInit?: boolean;
  children: ReactNode;
};

/**
 * Provides an {@link Orthodrome} instance to the hook layer.
 *
 * Pass either a ready `instance` or a `config` for the provider to construct
 * one. When `autoInit` is true (default) the provider hydrates persisted state
 * and resumes interrupted downloads on mount.
 */
export function OrthodromeProvider(props: OrthodromeProviderProps) {
  const { autoInit = true, children } = props;

  // Build at most once; a config-built instance is stable for the provider's life.
  const instanceRef = useRef<Orthodrome | null>(null);
  if (instanceRef.current === null) {
    instanceRef.current =
      props.instance ?? new Orthodrome(props.config as OrthodromeConfig);
  }
  const instance = instanceRef.current;

  useEffect(() => {
    if (autoInit) {
      instance.init().catch(() => undefined);
    }
  }, [instance, autoInit]);

  const value = useMemo(() => instance, [instance]);
  return createElement(OrthodromeContext.Provider, { value }, children);
}
