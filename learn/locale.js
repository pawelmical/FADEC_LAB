// Workers receive the same locale as the page that created them.
export const english = globalThis.document
  ? document.documentElement.lang === 'en'
  : new URLSearchParams(globalThis.location?.search).get('lang') === 'en';
export const t = (pl, en) => english ? en : pl;
