const fs = require("node:fs");

const server = fs.readFileSync("server.js", "utf8");
const app = fs.readFileSync("public/app.js", "utf8");
const html = fs.readFileSync("public/index.html", "utf8");

function assert(condition, message) {
  if (!condition) {
    console.error("Contrôle du parcours d'inscription échoué :", message);
    process.exitCode = 1;
  }
}

const registerStart = server.indexOf('app.post("/api/register"');
const verifyStart = server.indexOf('app.post("/api/register/verify"');
const forgotStart = server.indexOf('app.post("/api/password/forgot"');
const loginStart = server.indexOf('app.post("/api/login"');
assert(registerStart >= 0 && verifyStart > registerStart && forgotStart > verifyStart && loginStart > forgotStart, "routes d'inscription, de compatibilité, de récupération ou de connexion introuvables");

if (registerStart >= 0 && verifyStart > registerStart) {
  const registerRoute = server.slice(registerStart, verifyStart);
  assert(registerRoute.includes("BEGIN") && registerRoute.includes("COMMIT"), "la création entreprise + utilisateur doit être transactionnelle");
  assert(registerRoute.includes("email_verified_at) VALUES($1,$2,$3,$4,'Administrateur',NULL)"), "l'inscription directe ne doit pas prétendre que l'e-mail a été vérifié");
  assert(!registerRoute.includes('purpose:"register"'), "aucun code e-mail ne doit être envoyé pour l'inscription");
  assert(registerRoute.includes("register-ip") && registerRoute.includes("register-email"), "les limites anti-abus doivent rester actives");
  assert(registerRoute.includes("LOWER(email)=$1"), "l'unicité de l'e-mail doit être vérifiée");
}

if (loginStart >= 0 && forgotStart > loginStart) {
  const loginRoute = server.slice(loginStart, server.indexOf('app.post("/api/logout"', loginStart) > 0 ? server.indexOf('app.post("/api/logout"', loginStart) : server.length);
  assert(!loginRoute.includes("!user.email_verified_at"), "la connexion ne doit pas bloquer les comptes créés sans vérification e-mail");
}

assert(!html.includes('id="registerVerifyForm"') && !html.includes('id="resendRegisterCode"'), "l'interface ne doit plus afficher de formulaire de code à l'inscription");
assert(!app.includes('api("/api/register/verify"') && !app.includes("pendingRegistrationData"), "le navigateur ne doit plus utiliser le parcours OTP à l'inscription");
assert(app.includes('api("/api/register"') && app.includes('api("/api/password/reset"'), "inscription directe ou réinitialisation du mot de passe absente");
assert(server.includes('purpose:"reset"') && server.includes('getValidOtpForUpdate(client,email,"reset",code)'), "la vérification par code doit rester disponible pour la réinitialisation du mot de passe");

if (!process.exitCode) console.log("Inscription directe, unicité e-mail, protections anti-abus et OTP de récupération : OK");
