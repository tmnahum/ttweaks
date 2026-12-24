const form = document.querySelector("form");
const notice = document.querySelector("#notice");
form.onsubmit = async event => {
  event.preventDefault();
  const [file, password, button] = form.elements;
  button.disabled = true;
  notice.textContent = "Checking backup…";
  try {
    const backup = JSON.parse(await file.files[0].text());
    const response = await (globalThis.browser ?? chrome).runtime.sendMessage({
      channel: "keymint", type: "restore", backup, password: password.value
    });
    if (!response.ok) throw Error(response.error);
    form.reset();
    location.replace("popup.html");
  } catch (error) {
    notice.textContent = error instanceof SyntaxError ? "Choose a valid Keymint backup." : error.message;
  } finally {
    button.disabled = false;
  }
};
