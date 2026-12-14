// Keep the return path on this origin while Access handles the login.
export function returnPath(value, origin) {
  if (!value?.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/";
  const url = new URL(value, origin);
  if (url.origin !== origin || url.pathname.startsWith("//")) return "/";
  const page = url.pathname.replace(/\/$/, "");
  if (!["", "/crew", "/albums", "/locations", "/knowledge", "/memes", "/privacy", "/admin", "/admin-notifications"].includes(page)) return "/";
  return url.pathname + url.search + url.hash;
}

export async function join(kitshn, email) {
  // A random id prevents a duplicate response from revealing who else applied.
  await kitshn.collection("requests").add({ email: email.trim() });
}

export async function showRequests(kitshn, section) {
  const requests = kitshn.collection("requests");
  const list = section.querySelector("ul");
  const status = section.querySelector("p");
  async function refresh() {
    try {
      const page = await requests.list({ limit: 50 });
      list.replaceChildren();
      status.textContent = page.rows.length
        ? "Verify each email first. In Kitshn, grant the member use on climbing-club-demo only. Remove the request after you decide."
        : "No open requests.";
      for (const row of page.rows) {
        const item = document.createElement("li");
        // A visitor can submit arbitrary JSON. Never render it as HTML or a link.
        const email = typeof row.data.email === "string" ? row.data.email.slice(0, 254) : "Invalid request";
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
    }
  }
  section.hidden = false;
  await refresh();
}
