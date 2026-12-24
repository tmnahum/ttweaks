ttweaks.register("youtube.dislikes", watchDislikes);

function watchDislikes() {
  const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
  const count = document.createElement("span");
  count.id = "ttweaks-dislikes";
  count.setAttribute("role", "note");
  const bar = document.createElement("span");
  bar.className = "tt-ryd-bar";
  bar.setAttribute("aria-hidden", "true");
  let video, mounted, frame, retryAt = 0;

  function voteButton(root, name) {
    const hosts = `${name}-button-view-model, yt-${name}-button-view-model, #segmented-${name}-button, #${name}-button`;
    return [...root.querySelectorAll(`:is(${hosts}) button, button:is(${hosts})`)]
      .find(button => button.offsetWidth && !button.closest("[hidden]"));
  }

  function controls(id, shorts) {
    // The Shorts carousel shares its action bar with the older player, but
    // doesn't mark a reel as active. Older players can preload inactive reels.
    const active = shorts && document.querySelector("ytd-reel-video-renderer[is-active]");
    const roots = active ? [active] : document.querySelectorAll(shorts
      ? "ytd-shorts reel-action-bar-view-model, ytd-shorts #reel-video-renderer"
      : "ytd-watch-metadata, ytd-video-primary-info-renderer, ytd-watch-flexy #top-level-buttons-computed");
    for (const root of roots) {
      if (root.closest("[hidden], ytd-comments")) continue;
      // The outgoing video's buttons can remain visible after the URL changes.
      const owner = root.closest("[video-id]");
      if (owner && owner.getAttribute("video-id") !== id) continue;
      const dislike = voteButton(root, "dislike");
      const like = voteButton(root, "like");
      const button = dislike || (shorts ? like : null);
      if (!button) continue;
      const group = button.closest("segmented-like-dislike-button-view-model, ytd-segmented-like-dislike-button-renderer");
      let host = button;
      if (shorts) {
        host = dislike ? button.closest("label, button-view-model, #dislike-button")
          : button.closest("like-button-view-model, yt-like-button-view-model, #like-button");
      }
      return { root, like, dislike, group, host: host || button, shorts };
    }
  }

  async function load(current) {
    const timeout = setTimeout(() => current.controller.abort(), 10000);
    try {
      if (ttweaks.browsingPermission && !await browser.runtime.sendMessage({ type: "youtube.dislikes.allowed" })) return;
      const response = await fetch("https://returnyoutubedislikeapi.com/votes?videoId=" + current.id, {
        credentials: "omit", referrerPolicy: "no-referrer", signal: current.controller.signal
      });
      if (response.status === 429) {
        retryAt = Date.now() + (Number(response.headers.get("Retry-After")) || 60) * 1000;
      }
      if (!response.ok) return;
      const data = await response.json();
      if (video !== current || data.deleted || (data.id && data.id !== current.id) ||
          !Number.isSafeInteger(data.dislikes) || data.dislikes < 0) return;
      current.data = data;
      schedule();
    } catch {
      // Leave YouTube untouched when a lookup fails or navigation cancels it.
    } finally {
      clearTimeout(timeout);
    }
  }

  function detach() {
    if (!mounted) return;
    const { host, dislike, group } = mounted;
    host.classList.remove("tt-ryd-button", "tt-ryd-short");
    group?.classList.remove("tt-ryd-group");
    if (dislike) {
      const ids = (dislike.getAttribute("aria-describedby") || "").split(/\s+/).filter(id => id && id !== count.id);
      if (ids.length) dislike.setAttribute("aria-describedby", ids.join(" "));
      else dislike.removeAttribute("aria-describedby");
    }
    count.remove();
    bar.remove();
    mounted = null;
  }

  function mount(target) {
    detach();
    mounted = target;
    const { host, dislike, shorts } = target;
    if (dislike) {
      host.classList.add(shorts ? "tt-ryd-short" : "tt-ryd-button");
      host.append(count);
      const ids = dislike.getAttribute("aria-describedby");
      dislike.setAttribute("aria-describedby", ids ? ids + " " + count.id : count.id);
    } else {
      // Some Shorts layouts only expose a Like button.
      host.after(count);
    }
  }

  function pressed(button) {
    return Number(button?.getAttribute("aria-pressed") === "true");
  }

  function render(target) {
    const { like, dislike, group, host } = target;
    if (mounted?.host !== host || mounted.dislike !== dislike || mounted.group !== group || !count.isConnected) {
      mount(target);
    }

    // Reflect native vote changes locally without submitting votes to the API.
    const dislikes = Math.max(0, video.data.dislikes + pressed(dislike) - video.disliked);
    const text = compact.format(dislikes);
    if (count.textContent !== text) count.textContent = text;
    let details = dislikes.toLocaleString() + (dislikes === 1 ? " estimated dislike" : " estimated dislikes");
    if (group && Number.isSafeInteger(video.data.likes) && video.data.likes >= 0) {
      const likes = Math.max(0, video.data.likes + pressed(like) - video.liked);
      details = likes.toLocaleString() + (likes === 1 ? " like · " : " likes · ") + details;
      if (likes + dislikes) {
        if (bar.parentNode !== group) {
          group.classList.add("tt-ryd-group");
          group.append(bar);
        }
        if (bar.title !== details) {
          bar.style.setProperty("--tt-liked", 100 * likes / (likes + dislikes) + "%");
          bar.title = details;
        }
      } else bar.remove();
    }
    if (count.title !== details) {
      count.title = details;
      count.setAttribute("aria-label", details);
    }
  }

  function update() {
    frame = null;
    const shorts = location.pathname.startsWith("/shorts/");
    const id = shorts ? location.pathname.split("/")[2]
      : location.pathname === "/watch" && new URLSearchParams(location.search).get("v");
    if (video && video.id !== id) {
      video.controller.abort();
      video = null;
      detach();
    }
    if (!id || !/^[\w-]{11}$/.test(id) || Date.now() < retryAt) return;
    // One lookup per video, even if YouTube keeps rebuilding its action row.
    if (video && !video.data) return;
    const target = controls(id, shorts);
    if (!target) return detach();
    if (!video) {
      video = { id, controller: new AbortController(), liked: pressed(target.like), disliked: pressed(target.dislike) };
      load(video);
    } else render(target);
  }

  function schedule() {
    if (frame == null) frame = requestAnimationFrame(update);
  }
  const observer = new MutationObserver(changes => {
    if (!mounted || !count.isConnected || changes.some(change =>
      change.type === "attributes" || mounted.root.contains(change.target)
    )) schedule();
  });
  observer.observe(document, {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ["hidden", "video-id", "is-active", "aria-pressed"]
  });
  const events = ["yt-navigate-finish", "yt-page-data-updated", "popstate", "resize"];
  for (const event of events) window.addEventListener(event, schedule);
  schedule();
  return () => {
    observer.disconnect();
    for (const event of events) window.removeEventListener(event, schedule);
    if (frame != null) cancelAnimationFrame(frame);
    video?.controller.abort();
    video = null;
    detach();
  };
}
