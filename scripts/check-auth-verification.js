const fs = require("node:fs");

const server = fs.readFileSync("server.js", "utf8");
const app = fs.readFileSync("public/app.js", "utf8");
const html = fs.readFileSync("public/index.html", "utf8");
const migration = fs.readFileSync("migrations/020_require_verified_email.sql", "utf8");

function assert(condition, message) {
  if (!condition) {
    console.error("Contrôle de vérification e-mail échoué :", message);
    process.exitCode = 1;
  }
}

const registerStart = server.indexOf('app.post("/api/register"');
const verifyStart = server.indexOf('app.post("/api/register/verify"');
const forgotStart = server.indexOf('app.post("/api/password/forgot"');
assert(registerStart >= 0 && verifyStart > registerStart && forgotStart > verifyStart, "routes d'inscription introuvables ou désordonnées");

if (registerStart >= 0 && verifyStart > registerStart) {
  const registerRoute = server.slice(registerStart, verifyStart);
  assert(registerRoute.includes('purpose:"register"'), "l'inscription doit envoyer un OTP");
  assert(registerRoute.includes("passwordHash"), "le mot de passe doit être haché avant stockage temporaire");
  assert(!/INSERT INTO users/.test(registerRoute), "aucun compte ne doit être créé avant vérification");
}

if (verifyStart >= 0 && forgotStart > verifyStart) {
  const verifyRoute = server.slice(verifyStart, forgotStart);
  assert(verifyRoute.includes('getValidOtpForUpdate(client,email,"register",code)'), "le code doit être validé en transaction");
  assert(verifyRoute.includes("email_verified_at) VALUES"), "le compte doit être marqué vérifié après OTP");
  assert(verifyRoute.includes("payload=NULL"), "le hash temporaire doit être effacé après consommation");
}

assert(server.includes("'/api/register/verify'"), "la route OTP doit être accessible avant connexion");
assert(migration.includes("ALTER COLUMN email_verified_at DROP DEFAULT"), "les nouveaux comptes ne doivent pas être vérifiés par défaut");
assert(html.includes('id="registerVerifyForm"') && html.includes('id="resendRegisterCode"'), "formulaire OTP absent");
assert(app.includes('api("/api/register/verify"') && app.includes('api("/api/register"'), "interface non raccordée au parcours OTP");

if (!process.exitCode) console.log("Parcours d'inscription et de vérification e-mail : contrôles statiques OK");
