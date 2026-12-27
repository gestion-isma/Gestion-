"use strict";

const fs = require("node:fs");
const server = fs.readFileSync("server.js", "utf8");
const app = fs.readFileSync("public/app.js", "utf8");
const html = fs.readFileSync("public/index.html", "utf8");

const checks = [
  ["déconnexion serveur détruit la session et efface le cookie", server.includes('app.post("/api/logout"') && server.includes('req.session.destroy') && server.includes('res.clearCookie("ismaglobal.sid")')],
  ["bouton de déconnexion toujours visible dans la barre supérieure", html.includes('id="topbarLogoutBtn"')],
  ["déconnexion accessible depuis le menu des paramètres et la barre supérieure", app.includes('closest("#logoutBtn,#topbarLogoutBtn")')],
  ["échec de déconnexion réactive le bouton", app.includes('button.disabled=false;button.dataset.loggingOut="false"')],
  ["mutations API refusées sans Origin ni Referer", /if\(!origin&&!referer\)return res\.status\(403\)/.test(server)],
  ["requêtes inter-origines refusées", /source\.host\.toLowerCase\(\)!==requestHost/.test(server)],
  ["middleware global des API", /app\.use\('\/api',\s*\(req,\s*res,\s*next\)\s*=>/.test(server) || /app\.use\("\/api",\s*\(req,\s*res,\s*next\)\s*=>/.test(server)],
  ["liste d'exceptions d'authentification explicite", /API_ACCESS_EXEMPT_PATHS\s*=\s*new Set\(/.test(server)],
  ["révalidation de l'utilisateur et de son entreprise en base", /WHERE u\.id\s*=\s*\$1 AND u\.company_id\s*=\s*\$2/.test(server)],
  ["appartenance à l’espace vérifiée en base", /LEFT JOIN personal_account_memberships m[\s\S]{0,250}m\.user_id = u\.id/.test(server) && /m\.active AS membership_active/.test(server)],
  ["changement d’espace protégé par l’appartenance au compte", /app\.post\("\/api\/account\/workspaces\/switch"[\s\S]{0,1800}WHERE m\.personal_account_id=\$1 AND m\.company_id=\$2 AND m\.active=TRUE/.test(server)],
  ["désactivation des sessions des comptes suspendus", /req\.session\.destroy\(\(\)\s*=>\s*\{\}\)/.test(server)],
  ["liste des sessions compare l'identifiant bigint du compte avec un cast explicite", /app\.get\('\/api\/security\/sessions'[\s\S]{0,900}personal_account_id=\$2::bigint/.test(server) && /sess->'user'->>'accountId'=\$2::text/.test(server)],
  ["révocation des sessions conserve le contrôle du compte personnel", /app\.delete\('\/api\/security\/sessions\/:sid'[\s\S]{0,900}personal_account_id=\$2::bigint/.test(server)],
  ["gestion MARKET réservée à un compte entreprise avec adhésion active", /permission==='market\\.manage'[\\s\\S]{0,900}JOIN personal_accounts a[\\s\\S]{0,500}JOIN personal_account_memberships m[\\s\\S]{0,500}c\\.business_type=ANY\\(\\$4::text\\[\\]\\)/.test(server)],
  ["permissions personnalisées liées à company_id", /FROM role_permissions WHERE company_id=\$1 AND role=\$2/.test(server)],
  ["permissions refusées par défaut", /return res\.status\(403\)\.json\(\{error:'Votre rôle ne possède pas cette permission\.'/ .test(server)],
  ["contrôle central relu en base à chaque requête", /SELECT active,is_platform_admin,platform_admin_type FROM users WHERE id=\$1/.test(server)],
  ["administrateurs secondaires limités aux paiements", /adminType === 'secondary'[\s\S]{0,600}'/ .test(server)],
  ["fonctions du propriétaire central séparées", /const requirePlatformOwner\s*=/.test(server)],
  ["restauration réservée aux administrateurs d'entreprise", /app\.post\('\/api\/data\/restore',requireCompanyAdmin/.test(server)],
  ["export réservé aux administrateurs d'entreprise", /app\.post\('\/api\/data\/export',requireCompanyAdmin/.test(server)]
];

let failed = false;
for (const [label, ok] of checks) {
  console.log((ok ? "OK — " : "ÉCHEC — ") + label);
  if (!ok) failed = true;
}
if (failed) process.exit(1);
console.log("Contrôles statiques des garde-fous d'accès : OK");
