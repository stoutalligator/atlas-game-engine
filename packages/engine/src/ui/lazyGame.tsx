import { type ComponentType, Suspense, lazy } from "react";

/**
 * A game whose code is only fetched where it is shown, so a page with one game (or none) doesn't
 * load the other eight.
 */
export function lazyGame<P extends object>(load: () => Promise<ComponentType<P>>) {
  const once = () => load().then((c) => ({ default: c as ComponentType<object> }));
  // (Tried again once: a dropped connection shouldn't cost the page.)
  const Inner = lazy(() => once().catch(once));
  return function LazyGame(props: P) {
    return (
      <Suspense fallback={<div className="ag-root ag-loading" aria-busy="true" />}>
        <Inner {...props} />
      </Suspense>
    );
  };
}
