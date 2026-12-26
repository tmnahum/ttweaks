// Store sparse hourly counters outside storage.local so history doesn't
// consume the settings quota or broadcast every write to content scripts.
function openScreentime() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("screentime", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("totals");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
