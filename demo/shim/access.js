// Keep the return path on this origin while Access handles the login.
export function returnPath(value, origin) {
  if (!value?.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/";
  const url = new URL(value, origin);
  if (url.origin !== origin || url.pathname.startsWith("//")) return "/";
  const page = url.pathname.replace(/\/$/, "");
  if (!["", "/crew", "/albums", "/locations", "/knowledge", "/memes", "/privacy", "/admin", "/admin-notifications"].includes(page)) return "/";
  return url.pathname + url.search + url.hash;
}

// A collection accepts arbitrary objects. Also validate on display before the owner acts on a request.
function validEmail(value) {
  return typeof value === "string" && value.length <= 254 && /^[^\s@<>]+@[^\s@<>]+$/u.test(value) &&
    !/[\p{Cc}\p{Cf}]/u.test(value);
}

export async function join(kitshn, email) {
  if (!validEmail(email.trim())) throw new Error("Invalid email");
  // A random id prevents a duplicate response from revealing who else applied.
  await kitshn.collection("requests").add({ email: email.trim() });
}

export async function showRequests(kitshn, section) {
  const requests = kitshn.collection("requests");
  const list = section.querySelector("ul");
  const status = section.querySelector("p");
  const first = section.querySelector("#first-requests");
  const next = section.querySelector("#next-requests");
  first.onclick = () => refresh();
  async function refresh(cursor) {
    first.disabled = next.disabled = true;
    try {
      const page = await requests.list({ limit: 50, cursor });
      first.hidden = !cursor;
      next.hidden = !page.cursor;
      next.onclick = () => refresh(page.cursor);
      list.replaceChildren();
      status.textContent = page.rows.length
        ? "Verify each email first. In Kitshn, grant the member use on climbing-club-demo only. Remove the request after you decide."
        : "No open requests.";
      const invalid = page.rows.filter(row => !validEmail(row.data.email));
      const clear = section.querySelector("#clear-invalid");
      clear.hidden = invalid.length === 0;
      clear.textContent = `Remove invalid requests (${invalid.length})`;
      clear.onclick = async () => {
        clear.disabled = true;
        try {
          for (const row of invalid) await requests.delete(row.id);
          await refresh();
        } catch {
          status.textContent = "Could not remove all invalid requests. Refresh and try again.";
        } finally {
          clear.disabled = false;
        }
      };
      for (const row of page.rows) {
        const item = document.createElement("li");
        // A visitor can submit arbitrary JSON. Never render it as HTML or a link.
        const email = validEmail(row.data.email) ? row.data.email : "Invalid request";
        item.textContent = email + " ";
        const close = document.createElement("button");
        close.textContent = "Remove request";
        close.onclick = async () => {
          close.disabled = true;
          try {
            await requests.delete(row.id);
            await refresh();
          } catch {
            status.textContent = "Could not remove the request. Refresh and try again.";
            close.disabled = false;
          }
        };
        item.append(close);
        list.append(item);
      }
    } catch {
      status.textContent = "Could not load requests. Refresh and try again.";
    } finally {
      first.disabled = next.disabled = false;
    }
  }
  section.hidden = false;
  await refresh();
}
