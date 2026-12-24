(() => {
  const browser = globalThis.browser ?? chrome;
  let cleanup;
  ttweaks
    .observe(
      "keymint",
      ({ enabled, origins }) => {
        cleanup?.();
        cleanup = enabled && origins.includes(location.origin) ? start() : undefined;
      },
      { origins: [] },
    )
    .catch(console.error);
  function start() {
    const controller = new AbortController();
    const { signal } = controller;
    let host,
      panel,
      target,
      accounts = [],
      locked = true,
      pending = false;
    const filled = new WeakSet();
    const eligible = (el) =>
      el instanceof HTMLInputElement &&
      !el.disabled &&
      !el.readOnly &&
      el.getClientRects().length > 0 &&
      ["text", "tel", "number", "password"].includes(el.type);
    function isOTP(el) {
      if (!eligible(el)) return false;
      if (el.getAttribute("autocomplete")?.toLowerCase().split(/\s+/).includes("one-time-code")) return true;
      const description = [
        el.name,
        el.id,
        el.placeholder,
        el.getAttribute("aria-label"),
        ...[...(el.labels || [])].map((l) => l.textContent),
      ].join(" ");
      return /(?:\botp\b|totp|one.?time|verification.?code|security.?code|auth(?:entication|enticator)?.?code|2fa|two.?factor)/i.test(
        description,
      );
    }
    function fields(el) {
      if (el.maxLength !== 1) return [el];
      const scope = el.closest("fieldset") || el.form || el.parentElement;
      const candidates = [...scope.querySelectorAll("input")].filter((x) => eligible(x) && x.maxLength === 1);
      return [6, 8].includes(candidates.length) ? candidates : [el];
    }
    async function request(message) {
      const r = await browser.runtime.sendMessage({ channel: "keymint", ...message });
      signal.throwIfAborted();
      if (!r.ok) throw Error(r.error);
      return r.data;
    }
    function hide() {
      if (host) host.style.display = "none";
    }
    function position() {
      if (!host || !target?.isConnected) return hide();
      const r = target.getBoundingClientRect();
      host.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 292))}px`;
      host.style.top = `${Math.max(8, Math.min(r.bottom + 6, innerHeight - (panel.offsetHeight || 120) - 8))}px`;
    }
    function show(el) {
      target = el;
      if (!host) {
        host = document.createElement("div");
        host.style.cssText = "all:initial;position:fixed;z-index:2147483647;width:280px;";
        const shadow = host.attachShadow({ mode: "closed" });
        const style = document.createElement("style");
        style.textContent =
          "*{box-sizing:border-box}section{font:13px system-ui;color:#183b33;background:#fff;border:1px solid #cdded5;border-radius:12px;padding:12px;box-shadow:0 8px 32px #0003}header{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;font-weight:700}button{font:inherit;cursor:pointer;border:0;border-radius:7px;background:#e7f5ed;color:#174b39;padding:9px;text-align:left;width:100%;margin-top:4px}header button{width:auto;margin:0;padding:2px 6px;background:transparent}p{margin:6px 0;line-height:1.5}";
        panel = document.createElement("section");
        shadow.append(style, panel);
        document.documentElement.append(host);
      }
      panel.replaceChildren();
      const header = document.createElement("header");
      header.textContent = "Keymint";
      const close = document.createElement("button");
      close.textContent = "×";
      close.setAttribute("aria-label", "Close code suggestions");
      close.onclick = hide;
      header.append(close);
      panel.append(header);
      if (locked) {
        const p = document.createElement("p");
        p.textContent = "Unlock your vault from ttweaks → 2FA codes.";
        panel.append(p);
      } else
        for (const a of accounts) {
          const b = document.createElement("button");
          b.textContent = `Fill code · ${a.name}`;
          b.onclick = () =>
            fill(el, a).catch((e) => {
              b.textContent = e.message;
            });
          panel.append(b);
        }
      host.style.display = "block";
      position();
    }
    async function fill(el, a, automatic = false) {
      if (!eligible(el)) return;
      const group = fields(el);
      if (group.length !== 1 && group.length !== a.digits)
        throw Error("Code length does not match these fields.");
      if (group.length === 1 && el.maxLength > 0 && el.maxLength < a.digits)
        throw Error("This field is too short for the code.");
      const { code } = await request({ type: "code", id: a.id });
      if (!eligible(el)) return;
      if (automatic && group.some((input) => input.value)) return;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      group.forEach((input, i) => {
        setter.call(input, group.length === 1 ? code : code[i]);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
        filled.add(input);
      });
      group[group.length - 1].focus();
      hide();
    }
    async function refresh() {
      if (pending) return;
      pending = true;
      try {
        ({ accounts, locked } = await request({ type: "matches" }));
        if (locked || !accounts.length) {
          hide();
          return;
        }
        const inputs = [...document.querySelectorAll("input")].filter(isOTP);
        if (accounts.length === 1 && accounts[0].mode === "auto") {
          for (const el of inputs)
            if (!filled.has(el) && fields(el).every((x) => !x.value)) await fill(el, accounts[0], true);
        }
      } catch {
        hide();
      } finally {
        pending = false;
      }
    }
    document.addEventListener(
      "focusin",
      async (event) => {
        const el = event.target;
        if (!isOTP(el) || (filled.has(el) && el.value)) return;
        try {
          ({ accounts, locked } = await request({ type: "matches" }));
          if (document.activeElement === el && (locked || accounts.length)) show(el);
        } catch {
          hide();
        }
      },
      { signal },
    );
    document.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") hide();
      },
      { signal },
    );
    document.addEventListener(
      "pointerdown",
      (e) => {
        if (e.target !== host && e.target !== target) hide();
      },
      { signal },
    );
    window.addEventListener("scroll", position, { signal, capture: true });
    window.addEventListener("resize", position, { signal });
    function onMessage(m, sender, respond) {
      if (m.type === "keymint.fillFocused") {
        const el = isOTP(document.activeElement)
          ? document.activeElement
          : [...document.querySelectorAll("input")].find(isOTP);
        if (!el) return respond({ ok: false, error: "No verification-code field found on this page." });
        request({ type: "matches" })
          .then((result) => {
            accounts = result.accounts;
            locked = result.locked;
            const a = accounts.find((x) => x.id === m.id);
            if (!a) throw Error("Account does not match this website.");
            return fill(el, a);
          })
          .then(
            () => ({ ok: true }),
            (e) => ({ ok: false, error: e.message }),
          )
          .then(respond);
        return true;
      }
    }
    browser.runtime.onMessage.addListener(onMessage);
    let timer;
    const observer = new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 250);
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    const interval = setInterval(refresh, 3000);
    refresh();
    return () => {
      controller.abort();
      browser.runtime.onMessage.removeListener(onMessage);
      clearTimeout(timer);
      clearInterval(interval);
      observer.disconnect();
      host?.remove();
    };
  }
})();
