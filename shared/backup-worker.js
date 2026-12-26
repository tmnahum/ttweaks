(() => {
  const start = () => backups.run("startup").catch(console.error);
  chrome.runtime.onStartup.addListener(start);
  chrome.runtime.onInstalled.addListener(start);
  chrome.alarms.onAlarm.addListener(({ name }) => {
    if (name === backups.alarm) backups.run().catch(console.error);
  });
  let timer;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !Object.keys(changes).some(backups.isNote)) return;
    clearTimeout(timer);
    timer = setTimeout(() => backups.run().catch(console.error), 1500);
  });
})();
