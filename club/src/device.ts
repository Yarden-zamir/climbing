/** An iPhone or iPad. Safari on an iPad calls itself a Mac, and no Mac has a touch screen. */
export const isAppleMobile = () =>
  /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
