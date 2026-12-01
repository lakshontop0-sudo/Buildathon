import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Small data-loading hook: loading / error / data / reload, with the last
 * request winning (so fast filter changes cannot render an older response).
 */
export function useAsync(fn, deps = [], { enabled = true, initial = null } = {}) {
  const [data, setData] = useState(initial);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(enabled);
  const seq = useRef(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const run = useCallback(async () => {
    const id = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const result = await fnRef.current();
      if (id === seq.current) setData(result);
      return result;
    } catch (err) {
      if (id === seq.current) setError(err);
      return null;
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) { setLoading(false); return; }
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, enabled]);

  return { data, setData, error, loading, reload: run };
}
