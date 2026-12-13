// 99-demarrage.js - Supervision Réseau - démarrage de la page, une fois tous les modules chargés
// micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
// Fichiers chargés dans l'ordre de leur numéro par la page (supervision.html) ; ils partagent la même portée globale.

// ---------------- démarrage : une fois tous les modules chargés (même ordre que dans la page d'un seul tenant)
charger();   // l'actualisation périodique est lancée par paramAppliquer() (réglable dans les paramètres)
if (param.get('tv')) setTimeout(tvOuvrir, 300);
paramCharger();
// le pied de page est placé après ce script : on attend qu'il existe pour y écrire la version
const majVersion = () => document.querySelectorAll('.pied .version').forEach(v => { v.textContent = 'v' + VERSION; v.title = 'Version du ' + VERSION_DATE; });
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', majVersion); else majVersion();
