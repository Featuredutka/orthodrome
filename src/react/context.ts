import { createContext } from 'react';
import type { Orthodrome } from '../Orthodrome';

/** React context carrying the active {@link Orthodrome} instance. */
export const OrthodromeContext = createContext<Orthodrome | null>(null);
