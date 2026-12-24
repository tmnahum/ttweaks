// Convert only information already in the URL. Provider-specific place IDs
// and short-link codes cannot be resolved locally.
const mapLinks = (() => {
  function url(base, params) {
    const result = new URL(base);
    for (const [key, value] of Object.entries(params)) {
      for (const part of [value].flat()) if (part) result.searchParams.append(key, part);
    }
    return result;
  }

  function coordinates(text) {
    if (!text) return;
    const pair = /^(?:loc:)?\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/i.exec(text);
    if (pair && Math.abs(pair[1]) <= 90 && Math.abs(pair[2]) <= 180) return pair[1] + "," + pair[2];
  }

  function mode(query, data) {
    const value = query.get("travelmode") || query.get("mode");
    if (value === "bicycling") return "cycling";
    if (["cycling", "walking", "driving", "transit"].includes(value)) return value;
    const flag = query.get("dirflg") || /!3e([0-3])(?:!|$)/.exec(data)?.[1];
    if (flag === "d" || flag === "0") return "driving";
    if (flag === "b" || flag === "1") return "cycling";
    if (flag === "w" || flag === "2") return "walking";
    if (flag === "r" || flag === "3") return "transit";
  }

  const apple = "https://maps.apple.com/";
  const google = "https://www.google.com/maps/";

  function toApple(page) {
    const q = page.searchParams;
    const parts = page.pathname.split("/").slice(1);
    // Also accept regional Google domains when included in the rule.
    if (!/^(?:(?:www|maps)\.)?google\.(?:com|(?:co\.|com\.)?[a-z]{2})\.?$/.test(page.hostname)) return null;
    if (parts[0] === "maps") parts.shift();
    else if (!page.hostname.startsWith("maps.google.")) return null;
    const data = parts.find(part => part.startsWith("data=")) || "";
    const view = parts.find(part => part.startsWith("@"));
    const center = coordinates(q.get("center")) || coordinates(q.get("ll")) ||
      coordinates(view?.slice(1).split(",").slice(0, 2).join(","));
    const action = parts[0];
    const stops = [];
    for (const part of parts.slice(1)) {
      if (part.startsWith("@") || part.startsWith("data=")) break;
      stops.push(decodeURIComponent(part.replace(/\+/g, " ")));
    }
    if (!stops.at(-1)) stops.pop();
    if (action === "dir" || q.has("destination") || q.has("daddr")) {
      const destination = q.get("destination") || q.get("daddr") || stops.pop();
      if (!destination) return null;
      const source = q.get("origin") || q.get("saddr") || stops.shift();
      const waypoint = q.get("waypoints")?.split("|") ?? stops;
      return url(apple + "directions", { source, destination, waypoint, mode: mode(q, data) });
    }

    const label = q.get("query") || q.get("q") ||
      (["place", "search"].includes(action) ? stops[0] : null);
    // In a shared place URL the camera center can be far from the pin.
    const pin = /!3d(-?[\d.]+)!4d(-?[\d.]+)/.exec(data);
    const point = coordinates(label);
    const coordinate = point || (pin && coordinates(pin[1] + "," + pin[2]));
    if (coordinate) return url(apple + "place", { coordinate, name: !point && label });
    if (label?.startsWith("place_id:")) return null;
    if (label) return url(apple + "search", { query: label, center });
    if (center) return url(apple + "frame", { center });
    if (!action && !page.search) return new URL(apple);
    return null;
  }

  function toGoogle(page) {
    const q = page.searchParams;
    const destination = q.get("destination") || q.get("daddr");
    if (destination) {
      const travel = mode(q, "");
      return url(google + "dir/", {
        api: "1", origin: q.get("source") || q.get("saddr"), destination,
        waypoints: q.getAll("waypoint").join("|"), travelmode: travel === "cycling" ? "bicycling" : travel
      });
    }
    const ll = coordinates(q.get("ll"));
    const pin = q.has("address") || q.has("auid") || q.has("q") || q.has("name");
    const query = coordinates(q.get("coordinate")) || q.get("query") ||
      (pin && ll) || q.get("address") || q.get("q") || q.get("name");
    if (query) return url(google + "search/", { api: "1", query });
    const center = coordinates(q.get("center")) || ll;
    if (center) return url(google + "@", { api: "1", map_action: "map", center, zoom: q.get("z") });
    if (page.pathname === "/" && !page.search) return new URL(google);
    return null;
  }

  function convert(kind, page) {
    try {
      if (kind === "toApple") return toApple(page);
      if (kind === "toGoogle" && /^maps\.apple\.com\.?$/.test(page.hostname)) return toGoogle(page);
    } catch {
      // Malformed percent escapes should hide this action, not the other buttons.
    }
    return null;
  }
  return { convert };
})();
