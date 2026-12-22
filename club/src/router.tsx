/** The address of the page. Everything a link can share is in it: the page, the filters, the selection, an open form. */
import type { AnchorHTMLAttributes, MouseEvent } from "react";
import { signal } from "./signal";

const read = () => ({ path: location.pathname.replace(/\/+$/, "") || "/", search: new URLSearchParams(location.search) });
const route = signal(read());
addEventListener("popstate", () => route.set(read()));

export const useRoute = route.use;

export function navigate(to: string, { replace = false } = {}) {
  const before = location.pathname;
  history[replace ? "replaceState" : "pushState"](null, "", to);
  route.set(read());
  if (location.pathname !== before) scrollTo(0, 0);
}

/** The current address with some parameters set, or taken out with null. */
export function withParams(changes: Record<string, string | null>): string {
  const search = new URLSearchParams(location.search);
  for (const [key, value] of Object.entries(changes)) value ? search.set(key, value) : search.delete(key);
  const query = search.toString();
  return location.pathname + (query && `?${query}`);
}

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & { href: string };
export function Link({ onClick, ...props }: LinkProps) {
  const follow = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    // A click with a modifier opens a tab, as on any link.
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(props.href);
  };
  return <a {...props} onClick={follow} />;
}

const param = encodeURIComponent;
/** The links that the pages share with each other and that people send around. They match the old app. */
export const links = {
  albumsOf: (climber: string) => `/albums?people=${param(climber)}`,
  albumsAt: (place: string) => `/albums?locations=${param(place)}`,
  album: (url: string) => `/albums?album=${param(url)}`,
  climber: (name: string) => `/crew?highlight=${param(name)}`,
  location: (name: string) => `/locations?highlight=${param(name)}`,
  locationSearch: (text: string) => `/locations?q=${param(text)}`,
};
