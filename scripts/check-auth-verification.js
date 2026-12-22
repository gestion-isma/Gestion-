const fs = require("node:fs");

const server = fs.readFileSync("server.js", "utf8");
const app = fs.readFileSync("public/app.js", "utf8");
const html = fs.readFileSync("public/index.html", "utf8");
const migration = fs.readFileSync("migrations/027_shared_email_multisector_accounts.sql", "utf8");

function assert(condition, message) {
  if (!condition) {
    console.error("Contrôle des comptes multi-secteurs échoué :", message);
    process.exitCode = 1;
  }
}

const registerStart = server.indexOf('app.post("/api/register"');
const forgotStart = server.indexOf('app.post("/api/password/forgot"');
const loginStart = server.indexOf('app.post("/api/login"');
assert(registerStart >= 0 && forgotStart > registerStart && loginStart > forgotStart, "routes d'inscription, de réinitialisation et de connexion introuvables");
assert(!server.includes('app.post("/api/register/verify"'), "l'ancienne route de vérification e-mail doit être supprimée");

if (registerStart >= 0 && forgotStart > registerStart) {
  const registerRoute = server.slice(registerStart, forgotStart);
  assert(registerRoute.includes("INSERT INTO users"), "le compte doit être créé directement après validation du formulaire");
  assert(registerRoute.includes("bcrypt.compare(password,identity.rows[0].password_hash)"), "un secteur supplémentaire doit réutiliser le mot de passe du compte existant");
  assert(registerRoute.includes("sectorType"), "le secteur choisi doit être enregistré");
  assert(registerRoute.includes("ismaglobal-register:"+ "email"), "l'inscription doit être protégée contre les créations concurrentes");
  assert(registerRoute.includes("email_verified_at"), "le compte créé directement doit être marqué vérifié");
}

if (loginStart >= 0) {
  const loginRoute = server.slice(loginStart);
  assert(loginRoute.includes("c.sector_type=$2"), "la connexion doit sélectionner le secteur demandé");
}
assert(migration.includes("users_company_email_uq"), "un e-mail doit être unique par entreprise et non globalement");
assert(migration.includes("companies_owner_email_sector_uq"), "un même e-mail doit pouvoir créer un espace dans chaque secteur");
assert(server.includes('UPDATE users SET password_hash=$1 WHERE LOWER(email)=$2'), "la réinitialisation doit synchroniser le mot de passe des quatre espaces");
assert((html.match(/data-sector-register=/g) || []).length === 3, "les trois secteurs Commerce, Scolaire et Pharmacie doivent avoir chacun leur bouton de création");
assert(html.includes('name="sectorType" required'), "le formulaire de connexion doit permettre de choisir le secteur");
assert(app.includes('[data-sector-register]'), "les boutons des secteurs doivent ouvrir le formulaire correspondant");
assert(app.includes('api("/api/register"') && app.includes('currentUser=d.user;showApp()'), "l'inscription doit créer directement l'espace et ouvrir la session");
assert(!app.includes('api("/api/register/verify"'), "l'interface ne doit plus demander de code de vérification");
assert(!html.includes('id="registerVerifyForm"'), "l'ancien formulaire de code e-mail doit être supprimé");

if (!process.exitCode) console.log("Comptes multi-secteurs et inscription directe : contrôles statiques OK");
