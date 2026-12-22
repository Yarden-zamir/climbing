/**
 * What the pages offer to a visitor. The rules of the recipe decide (site.recipe.ts); this file repeats them in one
 * place, so that nobody gets a button that kitshn would refuse. test/site/rules.test.ts holds both to the same answers.
 */
import type { Me } from "kitshn/site";

export type Visitor = Pick<Me, "signedIn" | "principalId" | "canUse" | "canControl">;
export const GUEST: Visitor = { signedIn: false, principalId: null, canUse: false, canControl: false };

export const mayAdd = (visitor: Visitor) => visitor.signedIn && visitor.canUse;
export const mayAdminister = (visitor: Visitor) => visitor.signedIn && visitor.canControl;
export const mayChange = (visitor: Visitor, thing: { createdBy: string | null }) =>
  mayAdminister(visitor) || (mayAdd(visitor) && thing.createdBy !== null && thing.createdBy === visitor.principalId);
/** Signed in, and not a member: somebody whose access has not started or has ended. */
export const isWaiting = (visitor: Visitor) => visitor.signedIn && !visitor.canUse;
