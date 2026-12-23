// Browser detection only changes the recommendation. All packages stay
// available, including when a browser reduces its user agent or JS is off.
(() => {
  const { userAgent: ua, userAgentData: hints } = navigator;
  const mobile = hints?.mobile || /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  let build;
  if (!mobile) {
    if (/\b(Firefox|LibreWolf|Waterfox|Floorp|Zen)\//i.test(ua)) build = "firefox";
    else if (/\b(Helium|ungoogled-chromium)\//i.test(ua)) build = "crx";
    else if (/\b(Chrome|Chromium|Edg|OPR|Vivaldi|Brave)\//i.test(ua) ||
        hints?.brands?.some(({ brand }) => brand === "Chromium")) build = "chromium";
  }

  const downloads = document.querySelector("[data-downloads]");
  function showSteps(name) {
    const steps = document.getElementById("install-" + name);
    if (steps) steps.open = true;
  }
  if (build) {
    const match = downloads.querySelector('[data-build="' + build + '"]');
    match.classList.add("recommended");
    match.setAttribute("aria-description", "Recommended for your browser");
    downloads.prepend(match);
    for (const tip of document.querySelectorAll("[data-tip]")) tip.hidden = tip.dataset.tip !== build;
    showSteps(build);
  }
  for (const link of downloads.querySelectorAll("[data-build]")) {
    link.addEventListener("click", () => showSteps(link.dataset.build));
  }
  for (const link of document.querySelectorAll('a[href^="#install-"]')) {
    link.addEventListener("click", () => showSteps(link.hash.slice("#install-".length)));
  }
})();
