(() => {
  "use strict";
  const installButton = document.getElementById("pwaInstallButton");
  if (!installButton) return;

  let installPrompt = null;
  const isStandalone = window.matchMedia("(display-mode: standalone)").matches
    || window.navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(window.navigator.userAgent)
    || (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);

  if (isStandalone) {
    installButton.hidden = true;
    return;
  }

  if (isIOS) {
    installButton.hidden = false;
  } else {
    installButton.hidden = true;
  }

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    installPrompt = event;
    installButton.hidden = false;
    installButton.textContent = "Installer ISMAGLOBAL";
  });

  installButton.addEventListener("click", async () => {
    if (installPrompt) {
      installPrompt.prompt();
      const result = await installPrompt.userChoice;
      installPrompt = null;
      if (result && result.outcome === "accepted") installButton.hidden = true;
      return;
    }

    if (isIOS) {
      window.alert("Pour installer ISMAGLOBAL sur iPhone ou iPad : ouvrez cette page dans Safari, touchez le bouton Partager, puis choisissez « Sur l’écran d’accueil » et confirmez.");
    }
  });

  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    installButton.hidden = true;
  });
})();
