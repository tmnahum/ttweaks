// The same panel can open as a full options tab. Only the toolbar popup
// has an active media tab to control.
if (new URLSearchParams(location.search).has("popup")) {
  const card = document.querySelector('[data-tweak="videospeed"]');
  const speeds = element(card, "div");
  speeds.className = "speeds";
  speeds.setAttribute("role", "group");
  speeds.setAttribute("aria-label", "Playback speed");
  card.querySelector("a").before(speeds);

  function speedButton(label, value, relative = false) {
    const button = element(speeds, "button", label);
    button.addEventListener("click", async () => {
      const { tabs } = globalThis.browser ?? chrome;
      try {
        const [tab] = await tabs.query({ active: true, currentWindow: true });
        const changed = await tabs.sendMessage(tab.id, { type: "videospeed", value, relative });
        statusLine.textContent = changed ? "" : "No active player";
      } catch {
        statusLine.textContent = "No active player";
      }
    });
  }

  ttweaks.observe("videospeed", ({ enabled, keyBindings }) => {
    speeds.hidden = !enabled;
    speeds.replaceChildren();
    const amount = action => keyBindings.find(item => item.action === action)?.value ??
      videoSpeed.defaults.keyBindings.find(item => item.action === action).value;
    speedButton("−" + amount("slower"), -amount("slower"), true);
    speedButton(amount("fast") + "×", amount("fast"));
    speedButton("+" + amount("faster"), amount("faster"), true);
    for (const rate of [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5]) speedButton(rate + "×", rate);
  }, { keyBindings: videoSpeed.defaults.keyBindings }).catch(console.error);
}
