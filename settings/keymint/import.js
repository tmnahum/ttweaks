const $ = (id) => document.getElementById(id);
const api = globalThis.browser ?? chrome;
async function request(type, accounts) {
  const result = await api.runtime.sendMessage({ channel: "keymint", type, accounts });
  if (!result.ok) throw Error(result.error);
  return result.data;
}
let rows = [];
function clearReview() {
  rows = [];
  $("rows").replaceChildren();
  $("review").hidden = true;
  $("notice").textContent = "";
}
$("source").oninput = clearReview;
$("file").onchange = () => {
  $("text").value = "";
};
$("text").oninput = () => {
  $("file").value = "";
};
$("source").onsubmit = async (event) => {
  event.preventDefault();
  clearReview();
  try {
    const file = $("file").files[0];
    const { accounts, skipped } = parseExport(file ? await file.text() : $("text").value);
    $("source").reset();
    for (const account of accounts) {
      const card = document.createElement("article");
      card.className = "card";
      const label = document.createElement("label");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = true;
      check.style.width = "auto";
      label.append(check, " " + account.name);
      const site = document.createElement("input");
      site.placeholder = "https://login.example.com";
      site.setAttribute("aria-label", "Autofill website for " + account.name);
      site.value = account.origin;
      check.onchange = () => (site.disabled = !check.checked);
      card.append(label, site);
      $("rows").append(card);
      rows.push({ account, check, site });
    }
    $("notice").textContent = accounts.length + " ready · " + skipped + " invalid or unsupported";
    $("review").hidden = false;
  } catch (e) {
    $("notice").textContent = e.message;
  }
};
$("review").onsubmit = async (event) => {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  try {
    const selected = rows
      .filter((row) => row.check.checked)
      .map(({ account, site }) => ({
        ...account,
        origin: site.value.trim() ? Keymint.origin(site.value.trim()) : "",
      }));
    if (!selected.length) throw Error("Select at least one account.");
    const added = await request("import", selected);
    clearReview();
    $("notice").textContent =
      added +
      " imported · " +
      (selected.length - added) +
      " duplicates skipped. Remove the plain-text export after verifying your codes.";
  } catch (e) {
    $("notice").textContent = e.message;
  } finally {
    button.disabled = false;
  }
};
async function checkLock() {
  try {
    if ((await request("status")).unlocked) return;
  } catch {}
  clearReview();
  $("source").reset();
  location.replace("popup.html");
}
checkLock();
setInterval(checkLock, 2000);
