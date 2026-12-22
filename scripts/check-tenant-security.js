"use strict";

const fs = require("node:fs");
const server = fs.readFileSync("server.js", "utf8");

const checks = [
  ["middleware global des API", /app\.use\('\/api',\s*\(req,\s*res,\s*next\)\s*=>/.test(server) || /app\.use\("\/api",\s*\(req,\s*res,\s*next\)\s*=>/.test(server)],
  ["liste d'exceptions d'authentification explicite", /API_ACCESS_EXEMPT_PATHS\s*=\s*new Set\(/.test(server)],
  ["révalidation de l'utilisateur et de son entreprise en base", /WHERE u\.id\s*=\s*\$1 AND u\.company_id\s*=\s*\$2/.test(server)],
  ["désactivation des sessions des comptes suspendus", /req\.session\.destroy\(\(\)\s*=>\s*\{\}\)/.test(server)],
  ["permissions personnalisées liées à company_id", /FROM role_permissions WHERE company_id=\$1 AND role=\$2/.test(server)],
  ["permissions refusées par défaut", /return res\.status\(403\)\.json\(\{error:'Votre rôle ne possède pas cette permission\.'/ .test(server)],
  ["administrateur central exclu des permissions commerciales", /if\(user\.isPlatformAdmin\) return false/.test(server)],
  ["administrateur central exclu des opérations d’entreprise", /if \(req\.session\.user\.isPlatformAdmin \|\| !\[.Administrateur.,.Gérant.\]\.includes\(req\.session\.user\.role\)\)/.test(server)],
  ["contrôle central relu en base à chaque requête", /SELECT active,is_platform_admin,platform_admin_type FROM users WHERE id=\$1/.test(server)],
  ["administrateurs secondaires limités aux paiements", /adminType === 'secondary'[\s\S]{0,600}'/ .test(server)],
  ["administrateur central exclu de la gestion des équipes", /if \(!req\.session\.user\.isPlatformAdmin && \[.Administrateur.,.Gérant.,.Comptable.\]\.includes\(req\.session\.user\.role\)\)/.test(server)],
  ["fonctions du propriétaire central séparées", /const requirePlatformOwner\s*=/.test(server)],
  ["restauration réservée aux administrateurs d'entreprise", /app\.post\('\/api\/data\/restore',requireCompanyAdmin/.test(server)],
  ["export réservé aux administrateurs d'entreprise", /app\.post\('\/api\/data\/export',requireCompanyAdmin/.test(server)],
  ["permissions d’interface calculées côté serveur", /app\.get\('\/api\/my-permissions'/.test(server) && /COMPANY_UI_PERMISSIONS/.test(server)],
  ["archivage protégé par permission de gestion métier", /app\.post\('\/api\/trash\/:type\/:id\/archive', requireTrashManage/.test(server)],
  ["restauration protégée par permission de gestion métier", /app\.post\('\/api\/trash\/:type\/:id\/restore', requireTrashManage/.test(server)],
  ["propriétaire de l’entreprise identifié dans la liste des équipes", /\(u\.id=c\.owner_user_id\) AS is_company_owner/.test(server)],
  ["attribution des rôles Administrateur et Gérant réservée au propriétaire", /Seul le propriétaire de l’entreprise peut attribuer les rôles Administrateur ou Gérant/.test(server)],
  ["modification d’équipe exclut le compte propriétaire en base", /id<>COALESCE\(\(SELECT owner_user_id FROM companies WHERE id=\$5\),-1\)/.test(server)],
  ["suppression personnelle du propriétaire bloquée", /Le propriétaire doit d’abord transférer la propriété de l’entreprise avant de supprimer son compte/.test(server)],
  ["suppression de l’entreprise réservée au propriétaire réel", /Number\(row\.owner_user_id\)!==Number\(req\.session\.user\.id\)/.test(server)],
  ["permissions distinctes pour gérer les rubriques", /invoices\.manage/.test(server) && /customers\.manage/.test(server) && /suppliers\.manage/.test(server) && /expenses\.manage/.test(server)]
];

let failed = false;
for (const [label, ok] of checks) {
  console.log((ok ? "OK — " : "ÉCHEC — ") + label);
  if (!ok) failed = true;
}
if (failed) process.exit(1);
console.log("Contrôles statiques des garde-fous d'accès : OK");
