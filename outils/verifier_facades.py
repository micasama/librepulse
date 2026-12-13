#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Supervision Réseau - vérifier les façades d'une nouvelle version AVANT de l'installer.

Lance la collecte de la version extraite (celle qui contient ce fichier) sur la vraie base LibreNMS, mais écrit tout dans
un dossier temporaire : la page publiée, l'état et la tâche planifiée en place ne sont pas touchés. LibreNMS est lu en
lecture seule (compte de base à droits limités), les relevés SNMP éventuels passent par LibreNMS et sont en lecture seule.

Puis, switch par switch :
  - compare à la forme physique du modèle : ports cuivre et cages d'après le nom (« 5130 48G 4SFP+ », « 5940 48SFP+
    6QSFP28 ») ou d'après la table FORMATS de la collecte (ProCurve/Aruba, ports mixtes) ;
  - compare avec la façade publiée aujourd'hui : ports ajoutés ou retirés, ports mixtes, changements de type.

Utilisation (sur le serveur, archive extraite dans /tmp) :
    sudo -u librenms python3 /tmp/supervision-reseau/outils/verifier_facades.py            résumé + écarts
    sudo -u librenms python3 /tmp/supervision-reseau/outils/verifier_facades.py --tout     tous les switchs
Le rapport complet est aussi écrit dans /tmp/verification-facades.txt (à envoyer tel quel).
"""
import collections
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True        # rien n'est écrit dans l'archive extraite (l'installateur refuse les fichiers en trop)
ICI = os.path.dirname(os.path.abspath(__file__))
ARCHIVE = os.path.dirname(ICI)
sys.path.insert(0, ICI)
from commun import DONNEES, ETAT, VERSION  # noqa: E402  (version extraite ; DONNEES/ETAT = installation en place)

RAPPORT = '/tmp/verification-facades.txt'
TYPES_CAGE = r'QSFP28|QSFP\+|QSFP|QS28|QS\+|SFP28|SFP\+|SFP|XG'     # XG = 10G en cage SFP+ (5700-40XG), QS = QSFP (5710)


def charger(dossier):
    """{device_id: données du switch} d'un dossier de données."""
    res = {}
    for f in glob.glob(os.path.join(dossier, '*.json')):
        try:
            d = json.load(open(f, encoding='utf-8'))
        except Exception:
            continue
        if isinstance(d, dict) and isinstance(d.get('ports'), list) and isinstance(d.get('switch'), dict):
            res[d['switch'].get('id')] = d
    return res


def forme(d):
    """Par membre : ports cuivre, cages (par type), ports mixtes, plus grand numéro cuivre ; et anomalies."""
    M = collections.OrderedDict()
    vus, anomalies = collections.Counter(), []
    for p in d['ports']:
        m = M.setdefault(p.get('membre', '1'), dict(cu=0, cages=collections.Counter(), mixtes=[], maxcu=0))
        if p.get('genre') == 'rj45':
            m['cu'] += 1
            if int(p.get('num') or 0) < 1:
                anomalies.append(f"membre {p.get('membre')} : port « {p.get('nom')} » numéroté {p.get('num')} (port de gestion ?)")
            m['maxcu'] = max(m['maxcu'], int(p.get('num') or 0))
            if 'mixte' in p:
                m['mixtes'].append(f"{p['num']}:{p['mixte'] or '?'}")
        else:
            m['cages'][(p.get('genre') or '?').upper()] += 1
        vus[(p.get('membre'), p.get('slot'), p.get('num'), p.get('genre'))] += 1
    for k, n in vus.items():
        if n > 1:
            anomalies.append(f'port en double : membre {k[0]} n° {k[2]} ({k[3]}) x{n}')
    for mb, m in M.items():
        if m['maxcu'] > 100:
            anomalies.append(f'membre {mb} : numéro de port cuivre {m["maxcu"]} (interface qui n\'est pas un port ?)')
    return M, anomalies


def attendu(hw, formats):
    """(cuivre, cages, extensible, source) attendus pour un membre d'après le modèle ; None si inconnu.
    cages = None quand le nombre de cages n'est pas connu (seul le cuivre est vérifié)."""
    f = formats(hw) if formats else None
    if f:
        cu, mx, cg = f
        return cu, cg, False, 'table FORMATS' + (f' (mixtes {min(mx)}-{max(mx)})' if mx else '')
    h = hw or ''
    m = re.search(r'\bS\d{4}[A-Z]?-(28|52)[A-Z]', h)            # H3C S5120-52C-PWR-EI : 48 cuivre + 4 cages (+ module)
    if m:
        return int(m.group(1)) - 4, 4, True, 'nom du modèle (H3C)'
    cu = re.search(r'(?<![\d.])(\d{1,2})G(?:T)?\b', h)               # « 48G », « 24G »
    # « 6QS+/2QS28 » : les 2 QSFP28 font partie des 6 (le nombre après « / » n'est pas ajouté)
    cages = sum(int(n) for n, _ in re.findall(rf'(?<![\d./])(\d{{1,2}})\s*-?\s*({TYPES_CAGE})(?![\w])', h, re.I))
    if not cu and not cages:
        return None
    ext = bool(re.search(r'slot|module|interface slots', h, re.I))
    return (int(cu.group(1)) if cu else 0), cages, ext, 'nom du modèle'


def main():
    tout = '--tout' in sys.argv
    if os.geteuid() == 0:
        sys.exit('À lancer avec le compte librenms : sudo -u librenms python3 ' + os.path.abspath(__file__))
    try:
        os.remove(RAPPORT)          # jamais d'ancien rapport qui traîne si cette vérification échoue
    except OSError:
        pass
    avant = charger(DONNEES)
    if not avant:
        sys.exit(f'aucune donnée publiée dans {DONNEES} : rien à comparer')
    sim = tempfile.mkdtemp(prefix='verif-supervision-')
    if True:
        os.makedirs(f'{sim}/etat'); os.makedirs(f'{sim}/public')
        for f in glob.glob(os.path.join(ETAT, '*.json')):           # mémoires en place (activité des ports, PoE…), copiées
            shutil.copy(f, f'{sim}/etat/')
        env = {**os.environ, 'PYTHONDONTWRITEBYTECODE': '1', 'SUPERVISION_DIR': ARCHIVE, 'SUPERVISION_PUBLIC': f'{sim}/public', 'SUPERVISION_ETAT': f'{sim}/etat',
               'SUPERVISION_JOURNAUX': f'{sim}/journaux'}
        print(f'Collecte de la version {VERSION} sur la base LibreNMS, dans {sim} (rien n\'est publié)…', flush=True)
        r = subprocess.run([sys.executable, os.path.join(ICI, 'collecte_switchs.py'), '--tous'], env=env,
                           capture_output=True, text=True, timeout=1800)
        apres = charger(f'{sim}/public/donnees')
        if not apres:
            sys.exit('collecte de la nouvelle version en échec :\n' + (r.stdout + r.stderr)[-3000:])
        formats = None
        try:
            sys.argv = [sys.argv[0]]
            os.environ.update({k: v for k, v in env.items() if k.startswith('SUPERVISION_')})
            import collecte_switchs as C          # noqa: E402  (même table FORMATS que la collecte)
            formats = C.format_complet
        except Exception as err:
            print(f'table FORMATS illisible : {err}')

    lignes, compte = [], collections.Counter()
    for dev, d in sorted(apres.items(), key=lambda x: (x[1]['switch'].get('nom') or '').lower()):
        sw = d['switch']
        nom, hw = sw.get('nom') or str(dev), sw.get('modele') or ''
        Mn, anom = forme(d)
        a = attendu(hw, formats)
        ecarts, notes = list(anom), []
        if a:
            cu_att, cg_att, ext, src = a
            for mb, m in Mn.items():
                cg = sum(m['cages'].values())
                if m['cu'] != cu_att and len(Mn) > 1 and m['cu'] in (8, 16, 24, 48) and cu_att in (8, 16, 24, 48) and m['maxcu'] == m['cu']:
                    notes.append(f'membre {mb} : {m["cu"]} ports cuivre au lieu de {cu_att} : pile de modèles différents ? '
                                 f'(LibreNMS ne donne que le modèle du maître)')
                    continue
                if m['cu'] != cu_att:
                    ecarts.append(f'membre {mb} : {m["cu"]} ports cuivre, {cu_att} attendus ({src})')
                if cg_att is not None and (cg < cg_att or (cg > cg_att and not ext)):
                    ecarts.append(f'membre {mb} : {cg} cages ({", ".join(f"{n} {t}" for t, n in m["cages"].items()) or "aucune"}), '
                                  f'{cg_att} attendues ({src}{", modules possibles" if ext else ""})')
        # avant / après
        chg = []
        b = avant.get(dev)
        if b:
            na, nb_ = {p['nom'] for p in b['ports']}, {p['nom'] for p in d['ports']}
            if na - nb_:
                chg.append('retirés : ' + ', '.join(sorted(na - nb_))[:300])
            if nb_ - na:
                chg.append('ajoutés : ' + ', '.join(sorted(nb_ - na))[:300])
            ga = {p['nom']: p.get('genre') for p in b['ports']}
            t = [f"{p['nom']} {ga[p['nom']]}→{p.get('genre')}" for p in d['ports'] if p['nom'] in ga and ga[p['nom']] != p.get('genre')]
            if t:
                chg.append('type changé : ' + ', '.join(t)[:300])
        else:
            chg.append('switch absent de la page publiée (nouveau ou injoignable)')
        mixtes = '; '.join(f'membre {mb} mixtes {",".join(m["mixtes"])}' for mb, m in Mn.items() if m['mixtes'])
        etat = 'ÉCART' if ecarts else 'OK' if a else 'MODÈLE NON RECONNU'
        compte[etat] += 1
        if chg:
            compte['changés'] += 1
        resume = ' | '.join(f'm{mb}: {m["cu"]} cu (1-{m["maxcu"]}) + ' + (', '.join(f'{n} {t}' for t, n in m['cages'].items()) or '0 cage')
                            for mb, m in Mn.items())
        bloc = [f'[{etat}] {nom}  ·  {hw or "modèle inconnu"}', f'    façade : {resume}']
        if a:
            bloc.append(f'    attendu par membre : {a[0]} cuivre' + (f' + {a[1]} cages' if a[1] is not None else '') + f'  ({a[3]})')
        if mixtes:
            bloc.append(f'    {mixtes}   (fibre / cuivre / ? = pas encore lu)')
        bloc += [f'    ! {e}' for e in ecarts] + [f'    ? {n}' for n in notes] + [f'    ~ {c}' for c in chg]
        lignes.append((etat, bool(chg or notes), bloc))

    import datetime
    entete = [f'Vérification des façades - Supervision Réseau {VERSION} sur {os.uname().nodename} - '
              f'{datetime.datetime.now():%d/%m/%Y %H:%M} - vérificateur rév. 3 ({ARCHIVE})',
              f'{len(apres)} switchs : {compte["OK"]} conformes au modèle, {compte["ÉCART"]} écart(s), '
              f'{compte["MODÈLE NON RECONNU"]} modèle(s) non reconnu(s) ; {compte["changés"]} façade(s) différente(s) de la page actuelle.',
              'OK = ports conformes à la forme physique du modèle.  ! = écart à regarder.  ? = à confirmer sur place.  ~ = différence avec la page publiée.', '']
    complet = entete + [l for _, _, b in lignes for l in b + ['']]
    court = entete + [l for e, c, b in lignes if tout or e != 'OK' or c for l in b + ['']]
    print('\n'.join(court))
    try:
        open(RAPPORT, 'w', encoding='utf-8').write('\n'.join(complet) + '\n')
        print(f'Rapport complet : {RAPPORT}')
    except OSError as err:
        print(f'rapport complet non écrit ({err}) : relancer avec --tout pour tout afficher')
    shutil.rmtree(sim, ignore_errors=True)


if __name__ == '__main__':
    main()
