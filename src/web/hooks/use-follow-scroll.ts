import { useCallback, useLayoutEffect, useRef } from 'react';

export function useFollowScroll(active: boolean) {
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const held = useRef<number | null>(null);
  useLayoutEffect(() => {
    const element = scroller.current;
    const content = element?.firstElementChild;
    if (!active || !element || !content) return;
    let last = element.scrollTop;
    const settle = () => {
      if (held.current !== null) {
        element.scrollTop = element.scrollHeight - held.current;
      } else if (following.current) element.scrollTop = element.scrollHeight;
      last = element.scrollTop;
    };
    const scrolled = () => {
      if (held.current !== null) held.current = element.scrollHeight - element.scrollTop;
      if (element.scrollHeight - element.scrollTop - element.clientHeight < 80)
        following.current = true;
      else if (element.scrollTop < last) following.current = false;
      last = element.scrollTop;
    };
    settle();
    const observer = new ResizeObserver(settle);
    observer.observe(content);
    observer.observe(element);
    element.addEventListener('scroll', scrolled, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', scrolled);
    };
  }, [active]);
  const follow = useCallback(() => {
    following.current = true;
    const element = scroller.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, []);
  const holdPosition = useCallback(() => {
    const element = scroller.current;
    if (element) held.current = element.scrollHeight - element.scrollTop;
    return () =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          held.current = null;
        }),
      );
  }, []);
  const leave = useCallback(() => {
    following.current = false;
  }, []);
  return { scroller, follow, holdPosition, leave };
}
