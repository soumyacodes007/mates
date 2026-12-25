import { useEffect, useRef, useState } from 'react';

export function useSavedField(saved: string) {
  const [value, setValue] = useState(saved);
  const last = useRef(saved);
  useEffect(() => {
    const previous = last.current;
    last.current = saved;
    setValue((current) => (current === previous ? saved : current));
  }, [saved]);
  return [value, setValue] as const;
}
