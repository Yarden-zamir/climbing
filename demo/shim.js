// The first script of every demo page (demo/build-site.mjs puts it first in <head>). The pages are the club app's own
// static/ files, unchanged; this script stands in for its server:
//   - fetch() of /api/*, /get-meta and /images/* goes to demo/shim/api.js, which answers each route over the kitshn
//     Active Site (rows, keys, uploads, hooks) with the JSON shape of the FastAPI route;
//   - image paths that the server used to serve (/images/climber/<name>/face, /images/meme/<id>, /get-image?url=,
//     /api/profile-picture/<id>) become the row's image, a sized Google Photos URL or an initials avatar before the
//     browser requests them, so no image request fails.
// It is a classic script, so it runs before every inline script of the page. Node imports it for its pure helpers
// (globalThis.__demoShim) and then patches nothing.
(function () {
  "use strict";
  var INDEX_KEY = "demo_image_index_v1";
  var AUTH_KEY = "auth_user_cache_v1";
  var BROKEN = "data:image/gif;base64,"; // fails to decode, so the page's own onerror fallback runs, with no request
  var API_ROUTES = ["/get-meta"];
  var IMAGE_PREFIXES = ["/images/", "/get-image", "/api/profile-picture/"];
  var hasWindow = typeof window !== "undefined" && typeof document !== "undefined";

  var index = { climbers: {}, memes: {} };
  if (hasWindow) {
    try {
      index = Object.assign(index, JSON.parse(localStorage.getItem(INDEX_KEY) || "{}"));
    } catch (_) {}
  }

  /** sizedImage of demo/shim/model.js (a classic script cannot import it). */
  function sizedImage(url, size) {
    if (typeof url !== "string" || url.indexOf("googleusercontent.com") === -1) return url || "";
    var at = url.indexOf("=");
    return (at === -1 ? url : url.slice(0, at)) + "=s" + size + "-rw";
  }

  /** A round avatar with the initials of a name, in the app's purple (styles.css --primary). */
  function avatar(name) {
    var initials = String(name || "")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(function (word) {
        return word[0].toUpperCase();
      })
      .join("") || "🧗";
    var svg =
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'>" +
      "<rect width='64' height='64' rx='32' fill='#bb86fc'/>" +
      "<text x='32' y='41' font-family='Poppins,Arial,sans-serif' font-size='26' font-weight='700' text-anchor='middle' fill='#121212'>" +
      initials.replace(/[<>&']/g, "") +
      "</text></svg>";
    return "data:image/svg+xml," + encodeURIComponent(svg);
  }

  function currentUserName(id) {
    try {
      var cached = JSON.parse(localStorage.getItem(AUTH_KEY) || "null");
      var user = cached && cached.user;
      return user && (id === undefined || user.id === id) ? user.name : null;
    } catch (_) {
      return null;
    }
  }

  function safeDecode(text) {
    try {
      return decodeURIComponent(text);
    } catch (_) {
      return text;
    }
  }

  /**
   * The URL that replaces an image path of the club app's server, or null for any other URL. `origin` is the page's
   * origin; an absolute URL of another origin stays.
   */
  function resolveImage(raw, origin, idx) {
    if (typeof raw !== "string" || raw === "") return null;
    idx = idx || index;
    var url;
    try {
      url = new URL(raw, origin + "/");
    } catch (_) {
      return null;
    }
    if (url.origin !== origin) return null;
    var path = url.pathname;
    if (path === "/get-image") {
      var source = url.searchParams.get("url");
      return source ? sizedImage(source, Number(url.searchParams.get("w")) || 800) : BROKEN;
    }
    if (path.indexOf("/api/profile-picture/") === 0) {
      var id = safeDecode(path.slice("/api/profile-picture/".length));
      return avatar(currentUserName(id) || "");
    }
    var parts = path.split("/");
    if (parts[1] !== "images") return null;
    if (parts[2] === "climber" && parts[4] === "face") {
      var name = safeDecode(parts[3]);
      return (idx.climbers || {})[name] || avatar(name);
    }
    if (parts[2] === "meme") return (idx.memes || {})[safeDecode(parts.slice(3).join("/"))] || BROKEN;
    if (parts[2] === "temp") return avatar(safeDecode(parts.slice(3).join("/")));
    return BROKEN;
  }

  var needsNoReferrer = function (url) {
    return typeof url === "string" && url.indexOf("googleusercontent.com") !== -1;
  };

  /** HTML with every `src` of an old server image path replaced, before the browser parses (and fetches) it. */
  function rewriteHtml(html, origin, idx) {
    if (typeof html !== "string" || !IMAGE_PREFIXES.some(function (prefix) { return html.indexOf(prefix) !== -1; })) return html;
    return html.replace(/(\ssrc\s*=\s*)(["'])([^"']*)\2/gi, function (whole, lead, quote, value) {
      var resolved = resolveImage(value.replace(/&amp;/g, "&"), origin, idx);
      if (resolved === null) return whole;
      var attr = lead + quote + resolved.replace(/&/g, "&amp;").split(quote).join(quote === '"' ? "&quot;" : "&#39;") + quote;
      return needsNoReferrer(resolved) ? ' referrerpolicy="no-referrer"' + attr : attr;
    });
  }

  /** CSS text with every url() of an old server image path replaced (the avatar of the nav, --auth-avatar). */
  function rewriteCss(value, origin, idx) {
    if (typeof value !== "string" || value.indexOf("url(") === -1) return value;
    return value.replace(/url\((["']?)([^"')]*)\1\)/g, function (whole, quote, inner) {
      var resolved = resolveImage(inner, origin, idx);
      return resolved === null ? whole : 'url("' + resolved + '")';
    });
  }

  /** Whether the shim answers a fetch of this same-origin path. */
  function isApiPath(path) {
    return path.indexOf("/api/") === 0 || API_ROUTES.indexOf(path) !== -1 || path.indexOf("/images/") === 0 || /\/static\/albums\.json$/.test(path);
  }

  globalThis.__demoShim = { resolveImage: resolveImage, rewriteHtml: rewriteHtml, rewriteCss: rewriteCss, isApiPath: isApiPath, avatar: avatar };
  if (!hasWindow || window.__demoShimInstalled) return;
  window.__demoShimInstalled = true;
  var origin = location.origin;

  // ── Image paths ─────────────────────────────────────────────────────────────

  function patchSetter(proto, prop, wrap) {
    var descriptor = Object.getOwnPropertyDescriptor(proto, prop);
    if (!descriptor || !descriptor.set) return;
    Object.defineProperty(proto, prop, {
      configurable: true,
      enumerable: descriptor.enumerable,
      get: descriptor.get,
      set: function (value) {
        descriptor.set.call(this, wrap.call(this, value));
      },
    });
  }

  patchSetter(HTMLImageElement.prototype, "src", function (value) {
    var resolved = resolveImage(String(value), origin);
    if (resolved === null) return value;
    if (needsNoReferrer(resolved)) this.referrerPolicy = "no-referrer";
    return resolved;
  });
  patchSetter(Element.prototype, "innerHTML", function (value) {
    return rewriteHtml(value, origin);
  });
  patchSetter(Element.prototype, "outerHTML", function (value) {
    return rewriteHtml(value, origin);
  });
  var insertAdjacentHTML = Element.prototype.insertAdjacentHTML;
  Element.prototype.insertAdjacentHTML = function (position, html) {
    return insertAdjacentHTML.call(this, position, rewriteHtml(html, origin));
  };
  var setAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    if (this instanceof HTMLImageElement && String(name).toLowerCase() === "src") {
      var resolved = resolveImage(String(value), origin);
      if (resolved !== null) {
        if (needsNoReferrer(resolved)) setAttribute.call(this, "referrerpolicy", "no-referrer");
        value = resolved;
      }
    }
    return setAttribute.call(this, name, value);
  };
  var setProperty = CSSStyleDeclaration.prototype.setProperty;
  CSSStyleDeclaration.prototype.setProperty = function (name, value, priority) {
    return setProperty.call(this, name, rewriteCss(value, origin), priority);
  };
  // A shared meme link names /images/meme/<id>; the person who opens it gets the image itself.
  function rewriteLink(text) {
    if (typeof text !== "string" || text.indexOf(origin + "/images/") !== 0) return text;
    var resolved = resolveImage(text, origin);
    return resolved && resolved.indexOf("/") === 0 ? origin + resolved : resolved || text;
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    var writeText = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = function (text) {
      return writeText(rewriteLink(text));
    };
  }
  if (navigator.share) {
    var share = navigator.share.bind(navigator);
    navigator.share = function (data) {
      return share(data && data.url ? Object.assign({}, data, { url: rewriteLink(data.url) }) : data);
    };
  }

  // ── The API ─────────────────────────────────────────────────────────────────

  function shrinkFace(file) {
    // A face of the crew table: 256 px WebP, as FACE_KINDS of store.py, made in the browser before the upload.
    return createImageBitmap(file).then(function (bitmap) {
      var scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height));
      var canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return new Promise(function (resolve) {
        canvas.toBlob(resolve, "image/webp", 0.82);
      }).then(function (blob) {
        var base = (file.name || "face").replace(/\.[^.]+$/, "");
        return new File([blob], base + ".webp", { type: blob.type });
      });
    });
  }

  var push = {
    subscription: function () {
      if (!("serviceWorker" in navigator)) return Promise.resolve(null);
      return navigator.serviceWorker.getRegistration("/").then(function (registration) {
        return registration && registration.pushManager ? registration.pushManager.getSubscription() : null;
      });
    },
    showNotification: function (payload) {
      if (!("serviceWorker" in navigator) || typeof Notification === "undefined" || Notification.permission !== "granted") return Promise.resolve(false);
      return navigator.serviceWorker.getRegistration("/").then(function (registration) {
        if (!registration) return false;
        return registration
          .showNotification(payload.title || "Climbing App", {
            body: payload.body || "",
            icon: payload.icon || "/static/favicon/android-chrome-192x192.png",
            badge: "/static/favicon/favicon-32x32.png",
            data: payload.data || { url: "/" },
          })
          .then(function () {
            return true;
          });
      });
    },
  };

  function onImages(next) {
    index = next;
    try {
      localStorage.setItem(INDEX_KEY, JSON.stringify(next));
    } catch (_) {}
  }

  // static/js/api.js refreshes a list when the service worker says it changed; a live row event of someone else says so.
  function onListsChanged(paths) {
    if (!("serviceWorker" in navigator)) return;
    paths.forEach(function (path) {
      navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "CONTENT_UPDATED", url: origin + path } }));
    });
  }

  var api = Promise.all([import("/_kitshn/sdk.js"), import("/demo/shim/api.js")]).then(function (modules) {
    return modules[1].createApi(modules[0].default, {
      storage: localStorage,
      session: sessionStorage,
      shrinkFace: shrinkFace,
      push: push,
      onImages: onImages,
      onListsChanged: onListsChanged,
    });
  });
  window.__demoApi = api;
  // Read the rows now, while the page loads its scripts, so the first /api/* answer waits less.
  api.then(function (instance) {
    ["albums", "crew", "memes", "locations"].forEach(function (name) {
      instance.rows(name).catch(function () {});
    });
  });

  function json(status, body, headers) {
    return new Response(JSON.stringify(body), { status: status, headers: Object.assign({ "content-type": "application/json" }, headers || {}) });
  }

  function bodyOf(input, init) {
    var body = init && "body" in init ? init.body : input instanceof Request ? null : undefined;
    if (body === undefined || body === null) {
      if (input instanceof Request && input.method !== "GET" && input.method !== "HEAD")
        return input.clone().text().then(parseText);
      return Promise.resolve(null);
    }
    if (typeof FormData !== "undefined" && body instanceof FormData) return Promise.resolve(body);
    if (typeof body === "string") return Promise.resolve(parseText(body));
    return new Response(body).text().then(parseText);
  }

  function parseText(text) {
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch (_) {
      return text;
    }
  }

  var nativeFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var raw = input instanceof Request ? input.url : String(input);
    var url;
    try {
      url = new URL(raw, location.href);
    } catch (_) {
      return nativeFetch(input, init);
    }
    if (url.origin !== origin || !isApiPath(url.pathname)) return nativeFetch(input, init);
    // A meme or face image itself (memes.js downloads and shares the file).
    if (url.pathname.indexOf("/images/") === 0) {
      var resolved = resolveImage(url.href, origin);
      return resolved && resolved !== "data:image/gif;base64," ? nativeFetch(resolved) : Promise.resolve(json(404, { detail: "Image not found" }));
    }
    // The pre-enriched album list of the club app's first version; the enriched route replaced it.
    if (/\/static\/albums\.json$/.test(url.pathname)) return Promise.resolve(json(200, {}));
    var method = ((init && init.method) || (input instanceof Request ? input.method : "GET")).toUpperCase();
    var headers = new Headers((init && init.headers) || (input instanceof Request ? input.headers : undefined));
    return Promise.all([api, bodyOf(input, init)]).then(function (both) {
      return both[0].handle({ method: method, url: url, headers: headers, body: both[1] }).then(function (answer) {
        if (answer.body instanceof Blob) return new Response(answer.body, { status: answer.status, headers: answer.headers });
        return json(answer.status, answer.body, answer.headers);
      });
    });
  };
})();
