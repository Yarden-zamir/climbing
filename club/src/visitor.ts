import { GUEST, type Visitor } from "./model/access";
import { useMe } from "./site";

/** Who looks at the page. A visitor is a guest until the site has answered, and stays one without a connection. */
export const useVisitor = (): Visitor => useMe().data ?? GUEST;
