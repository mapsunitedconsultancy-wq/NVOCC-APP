/**
 * Fix 15b X: React.lazy that does not pause a part of the screen whose code is already in the browser.
 * React.lazy waits one turn even for code that has finished loading, and in that turn a big update (the company data
 * from the server) can go first and hold the part back for seconds. `preload()` fetches the code early; once it is
 * there, the part draws in the same pass as the rest of the screen. Before that it behaves exactly as React.lazy.
 */
import React from 'react';

type Mod<P> = { default: React.ComponentType<P> };

export function lazyNow<P>(load: () => Promise<Mod<P>>): { Component: React.LazyExoticComponent<React.ComponentType<P>>; preload: () => Promise<Mod<P>> } {
  let mod: Mod<P> | null = null;
  let pending: Promise<Mod<P>> | null = null;
  const preload = () => {
    if (!pending) pending = load().then(m => (mod = m), e => { pending = null; throw e; });
    return pending;
  };
  // React reads a thenable; one that answers at once lets React draw the part without waiting a turn
  const now = (m: Mod<P>) => ({ then: (ok: (v: Mod<P>) => void) => { ok(m); } }) as unknown as Promise<Mod<P>>;
  const Component = React.lazy(() => (mod ? now(mod) : preload()));
  return { Component, preload };
}
