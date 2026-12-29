(() => {
  "use strict";
  const installButton = document.getElementById("pwaInstallButton");
  if (!installButton) return;

  let installPrompt = null;
  const standaloneQuery = window.matchMedia ? window.matchMedia("(display-mode: standalone)") : null;
  const isStandalone = Boolean(standaloneQuery && standaloneQuery.matches)
    || window.navigator.standalone === true;
  const ua = String(window.navigator.userAgent || "").toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(ua)
    || (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
  const isSamsungInternet = /samsungbrowser/.test(ua);
  const isFirefox = /firefox|fxios/.test(ua);
  const isEdge = /edg\//.test(ua);
  const isChrome = /chrome|crios/.test(ua) && !isEdge;
  const isAndroid = /android/.test(ua);

  if (isStandalone) {
    installButton.hidden = true;
    return;
  }

  // Certains navigateurs (notamment Firefox et certaines versions de Samsung Internet)
  // n'exposent pas beforeinstallprompt : on conserve un accès à l'aide d'installation.
  installButton.hidden = false;
  installButton.textContent = "Installer / aide";

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    installPrompt = event;
    installButton.hidden = false;
    installButton.textContent = "Installer ISMAGLOBAL";
  });

  installButton.addEventListener("click", async () => {
    if (installPrompt) {
      try {
        installPrompt.prompt();
        const result = await installPrompt.userChoice;
        if (result && result.outcome === "accepted") installButton.hidden = true;
      } catch (_) {
        window.alert("L'installation n'est pas disponible pour le moment. Utilisez le menu de votre navigateur.");
      } finally {
        installPrompt = null;
      }
      return;
    }

    let instructions;
    if (isIOS) {
      instructions = "Sur iPhone ou iPad : ouvrez ISMAGLOBAL dans Safari, touchez Partager, puis « Sur l’écran d’accueil ».";
    } else if (isSamsungInternet) {
      instructions = "Dans Samsung Internet : ouvrez le menu ☰, choisissez « Ajouter page à », puis « Écran d’accueil » (le libellé peut varier selon la version).";
    } else if (isFirefox && isAndroid) {
      instructions = "Dans Firefox Android : ouvrez le menu ⋮ puis choisissez « Installer » ou « Ajouter à l’écran d’accueil », si cette option est proposée par votre version.";
    } else if (isChrome && isAndroid) {
      instructions = "Dans Chrome Android : ouvrez le menu ⋮ puis choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil ».";
    } else if (isEdge) {
      instructions = "Dans Microsoft Edge : ouvrez le menu puis « Applications » → « Installer ce site comme une application », si disponible.";
    } else if (isFirefox) {
      instructions = "Firefox pour ordinateur ne propose pas l’installation PWA native sur toutes les versions. Ajoutez ISMAGLOBAL aux marque-pages ou utilisez Chrome ou Edge pour l’installation comme application.";
    } else {
      instructions = "Ouvrez le menu de votre navigateur et cherchez « Installer l’application » ou « Ajouter à l’écran d’accueil ». Si l’option n’existe pas, ajoutez ISMAGLOBAL aux favoris.";
    }
    window.alert(instructions);
  });

  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    installButton.hidden = true;
  });
})();