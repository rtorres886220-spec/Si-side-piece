// Chrome does not show its microphone question inside a side panel. This page asks it in a normal tab, once.
const title = document.getElementById("title");
const text = document.getElementById("text");
const button = document.getElementById("ask");

async function ask() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    title.textContent = "The microphone is ready";
    text.textContent = "You can close this tab and press the microphone button in Sidekick.";
    button.hidden = true;
    chrome.runtime.sendMessage({ type: "MIC_ALLOWED" }).catch(() => {});
    setTimeout(() => window.close(), 1800);
  } catch (err) {
    title.textContent = err?.name === "NotFoundError" ? "No microphone was found" : "The microphone is still blocked";
    text.textContent = err?.name === "NotFoundError"
      ? "Connect a microphone and try again."
      : "Click the icon at the left of the address bar, set Microphone to Allow, then press the button below.";
  }
}
button.addEventListener("click", ask);
ask();
