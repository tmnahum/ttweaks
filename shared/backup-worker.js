(() => {
  function both(action) {
    backups.run(action).catch(console.error);
    backups.runServer(action).catch(console.error);
  }
  const start = () => both("startup");
  chrome.runtime.onStartup.addListener(start);
  chrome.runtime.onInstalled.addListener(start);
  chrome.alarms.onAlarm.addListener(({ name }) => {
    if (name === backups.serverAlarm) backups.runServer().catch(console.error);
    if (name === backups.alarm) backups.run().catch(console.error);
  });
  let timer;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !Object.keys(changes).some(backups.isNote)) return;
    clearTimeout(timer);
    timer = setTimeout(() => both(), 1500);
  });
})();
