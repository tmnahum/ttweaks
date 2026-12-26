const noteAccess = document.querySelector("#note-access");
const addNote = document.querySelector("#add-note");
const noteScope = document.querySelector("#note-scope");
const editors = {
  page: document.querySelector("#page-note"),
  website: document.querySelector("#website-note")
};
let currentNotes;

function renderNotes(site, enabled) {
  site.notesEnabled = enabled;
  noteAccess.hidden = !enabled || site.noteTabId == null || !!site.noteAddress;
  loadNotes(site.noteAddress, enabled);
}

function setupNoteAccess(site) {
  if (site.noteTabId == null) return;
  function update(address) {
    site.noteAddress = address;
    if (site.notesEnabled) renderNotes(site, true);
  }
  tabs.onUpdated.addListener((id, change) => {
    if (id === site.noteTabId && change.url) update(change.url);
  });
  noteAccess.addEventListener("click", async () => {
    try {
      const { permissions } = globalThis.browser ?? chrome;
      if (!await permissions.request({ permissions: ["tabs"] })) return;
      const tab = await tabs.get(site.noteTabId);
      update(tab.url);
      if (!currentNotes) statusLine.textContent = "Notes unavailable on this page";
    } catch {
      statusLine.textContent = "Couldn’t access tab";
    }
  });
}

function resizeNote(editor) {
  editor.style.height = "auto";
  editor.style.height = editor.scrollHeight + 2 + "px";
}

function showNotes() {
  const { page, website: site } = editors;
  const full = !page.hidden && (!currentNotes?.website || !site.hidden);
  addNote.hidden = !currentNotes || full || !noteScope.hidden;
  showSection(pageSection, false);
  showSection(website, false);
  for (const editor of Object.values(editors)) {
    if (!editor.hidden) resizeNote(editor);
  }
}

async function loadNotes(address, enabled) {
  const keys = currentNotes = enabled && noteKeys(address);
  noteScope.hidden = true;
  for (const editor of Object.values(editors)) editor.hidden = true;
  if (!keys) return showNotes();
  try {
    const saved = await ttweaks.storage.local.get(Object.values(keys));
    if (keys !== currentNotes) return;
    for (const [scope, editor] of Object.entries(editors)) {
      editor.value = saved[keys[scope]] || "";
      editor.hidden = !editor.value;
    }
    showNotes();
  } catch {
    statusLine.textContent = "Couldn’t load notes";
  }
}

addNote.addEventListener("click", () => {
  const editor = editors.page.hidden ? editors.page : editors.website;
  // When one scope is occupied, only offer the remaining editor.
  noteScope.hidden = !currentNotes.website || !(editors.page.hidden && editors.website.hidden);
  noteScope.value = "page";
  editor.after(noteScope);
  editor.hidden = false;
  editor.closest("details").open = true;
  showNotes();
  addNote.hidden = true;
  editor.focus();
});

function saveNote(key, text) {
  const { local } = ttweaks.storage;
  const write = text ? local.set({ [key]: text }) : local.remove(key);
  write.catch(() => { statusLine.textContent = "Couldn’t save note"; });
}

for (const [scope, editor] of Object.entries(editors)) {
  editor.addEventListener("input", () => {
    resizeNote(editor);
    saveNote(currentNotes[scope], editor.value);
  });
  editor.addEventListener("blur", event => {
    if (event.relatedTarget === noteScope || !currentNotes) return;
    editor.hidden = !editor.value;
    noteScope.hidden = true;
    showNotes();
  });
  editor.closest("details").addEventListener("toggle", () => {
    if (!editor.hidden) resizeNote(editor);
  });
}

noteScope.addEventListener("change", () => {
  const from = editors.page.hidden ? "website" : "page";
  const to = noteScope.value;
  if (from === to) return;
  const editor = editors[to];
  editor.after(noteScope);
  editor.value = editors[from].value;
  editors[from].value = "";
  editors[from].hidden = true;
  editor.hidden = false;
  if (editor.value) {
    const { local } = ttweaks.storage;
    local.set({ [currentNotes[to]]: editor.value, [currentNotes[from]]: "" })
      .catch(() => { statusLine.textContent = "Couldn’t move note"; });
  }
  editor.closest("details").open = true;
  showNotes();
  editor.focus();
});
