const key = 'mates:preview';

function readPreviewMode() {
  if (typeof window === 'undefined') return false;
  const value = new URLSearchParams(window.location.search).get('preview');
  try {
    if (value === 'off') window.localStorage.removeItem(key);
    else if (value !== null) window.localStorage.setItem(key, '1');
    return window.localStorage.getItem(key) === '1';
  } catch {
    return value !== null && value !== 'off';
  }
}

export const previewMode = readPreviewMode();
