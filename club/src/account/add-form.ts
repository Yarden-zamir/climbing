import { useEffect, useState } from "react";
import { mayAdd } from "../model/access";
import { navigate, useRoute, withParams } from "../router";
import { useMe } from "../site";
import { signIn, useMemberAction } from "./sign-in";

/**
 * The form behind `?action=add`: a button of the page opens it, and so do the shortcuts of the installed app. A guest gets
 * the sign-in first and comes back to the form. Once open, it stays until the person closes it, also when the session ends.
 */
export function useAddForm() {
  const wanted = useRoute().search.get("action") === "add";
  const { data: me } = useMe();
  const memberAction = useMemberAction();
  const [open, setOpen] = useState(false);
  const close = (params: Record<string, string | null> = {}) => navigate(withParams({ action: null, ...params }), { replace: true });
  const form = withParams({ action: "add" });
  useEffect(() => {
    if (!wanted) setOpen(false);
    else if (me && mayAdd(me)) setOpen(true);
    else if (me && !open) {
      signIn(form);
      close();
    }
  }, [wanted, me]);
  return { open, close, start: memberAction(() => navigate(form), form) };
}
