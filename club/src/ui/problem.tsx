/** What a person sees when something failed: next to the button, or in place of a part of the page. */
import { Component, lazy, type ComponentType, type ReactNode } from "react";
import { explain, PartMissing, statusOf } from "../errors";
import { SIGN_IN_PAGE } from "../site";

export function Problem({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p className="problem" role="alert">
      {explain(error)}
      {statusOf(error) === 401 && <> <a href={SIGN_IN_PAGE} target="_blank" rel="noopener">Sign in</a></>}
    </p>
  );
}

/** A part of the app in its own file. Put a `Boundary` around it: the file may be missing. */
export const part = <P extends object>(load: () => Promise<ComponentType<P>>) =>
  lazy(async () => {
    try {
      return { default: await load() };
    } catch (error) {
      throw new PartMissing(String(error));
    }
  });

type BoundaryProps = { children: ReactNode; fallback: (error: unknown) => ReactNode };
/** Keeps a failure inside, so that the rest of the page and an open form stay. */
export class Boundary extends Component<BoundaryProps, { error: unknown }> {
  override state = { error: null };
  static getDerivedStateFromError = (error: unknown) => ({ error });
  override render() {
    return this.state.error ? this.props.fallback(this.state.error) : this.props.children;
  }
}
