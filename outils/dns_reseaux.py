#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Supervision Réseau - DNS par réseau (bibliothèque standard seulement).

Le DNS du serveur ne connaît pas toujours les noms des postes d'un autre domaine de la collectivité : il répond alors par
un nom fabriqué à partir de l'adresse (« syn-010-098-000-018 ») ou ne répond rien. La page « Réseaux et DNS » permet
d'attribuer à chaque sous-réseau le serveur DNS qui connaît ses noms ; ce module :
  - envoie une question PTR (nom d'une adresse) à un serveur DNS précis, en lecture seule ;
  - reconnaît les noms fabriqués à partir de l'adresse IP ;
  - lit et contrôle la configuration etat/dns_reseaux.json (écrite par actions.php, administrateurs seulement).
"""
import ipaddress
import json
import os
import random
import re
import socket
import struct

MAX_SERVEURS = 20
MAX_RESEAUX = 2000
MAX_SECOURS = 3                 # réplicas d'un serveur DNS, interrogés dans l'ordre si le précédent ne répond pas


def ipv4(v):
    """Adresse IPv4 canonique, ou '' si ce n'en est pas une."""
    try:
        a = ipaddress.IPv4Address(str(v).strip())
        return str(a)
    except Exception:
        return ''


def reseau(v):
    """Réseau IPv4 canonique (« 10.98.10.0/24 »), préfixe /8 à /32, ou '' si invalide."""
    try:
        n = ipaddress.IPv4Network(str(v).strip(), strict=False)
        return str(n) if 8 <= n.prefixlen <= 32 else ''
    except Exception:
        return ''


def nom_fabrique(nom, ip):
    """Vrai si le nom ne fait que recopier l'adresse IP (dans l'ordre ou à l'envers, octets avec ou sans zéros) :
    « syn-010-098-000-018 », « ip-10-98-0-1 », « 18.0.98.10.in-addr.arpa », « host192168001001 »…"""
    if not nom or not ip:
        return False
    try:
        o = [int(x) for x in ip.split('.')]
    except ValueError:
        return False
    nombres = [int(x) for x in re.findall(r'\d+', nom)]
    for seq in (o, o[::-1]):
        for i in range(len(nombres) - 3):
            if nombres[i:i + 4] == seq:
                return True
    chiffres = re.sub(r'\D', '', nom)                            # « host192168001001 » : octets collés sur 3 chiffres
    return any(''.join(f'{x:03d}' for x in seq) in chiffres for seq in (o, o[::-1]))


def _nom_dns(paquet, pos):
    """Lit un nom DNS (avec pointeurs de compression) ; renvoie (nom, position suivante)."""
    etiquettes, suivant, sauts = [], None, 0
    while True:
        if pos >= len(paquet):
            raise ValueError('nom tronqué')
        n = paquet[pos]
        if n & 0xC0 == 0xC0:
            if pos + 1 >= len(paquet):
                raise ValueError('pointeur tronqué')
            cible = ((n & 0x3F) << 8) | paquet[pos + 1]
            # un pointeur ne peut viser que plus haut dans le message, après l'en-tête de 12 octets : ni boucle, ni lecture
            # de l'en-tête (dont le premier octet est aléatoire) comme un nom
            if cible < 12 or cible >= pos:
                raise ValueError('pointeur invalide')
            if suivant is None:
                suivant = pos + 2
            pos = cible
            sauts += 1
            if sauts > 20:
                raise ValueError('trop de pointeurs')
            continue
        if n & 0xC0:
            raise ValueError('étiquette de type inconnu')
        if n == 0:
            return '.'.join(etiquettes), (suivant if suivant is not None else pos + 1)
        if n > 63 or pos + 1 + n > len(paquet):
            raise ValueError('étiquette invalide')
        etiquettes.append(paquet[pos + 1:pos + 1 + n].decode('ascii', 'replace'))
        pos += 1 + n
        if len(etiquettes) > 127:
            raise ValueError('nom trop long')


def requete_ptr(ip, serveur, delai=1.5, port=53):
    """Nom DNS de « ip » d'après le serveur « serveur » (question PTR en UDP).
    Renvoie le nom (sans point final), '' si le serveur répond qu'il n'y en a pas, None s'il ne répond pas."""
    ip, serveur = ipv4(ip), ipv4(serveur)
    if not ip or not serveur:
        return None
    ident = random.randint(0, 0xFFFF)
    question = b''.join(bytes([len(e)]) + e.encode() for e in (list(reversed(ip.split('.'))) + ['in-addr', 'arpa'])) + b'\x00'
    paquet = struct.pack('>HHHHHH', ident, 0x0100, 1, 0, 0, 0) + question + struct.pack('>HH', 12, 1)
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.settimeout(delai)
        s.connect((serveur, port))
        s.send(paquet)
        while True:
            rep = s.recv(4096)
            if len(rep) >= 12 and struct.unpack('>H', rep[:2])[0] == ident:
                break
    except (socket.timeout, OSError):
        return None
    finally:
        s.close()
    try:
        _, drapeaux, nq, nr, _, _ = struct.unpack('>HHHHHH', rep[:12])
        if not drapeaux & 0x8000:
            return None
        if drapeaux & 0x000F not in (0, 3):           # 0 = réponse, 3 = nom inexistant ; autre = refus, panne…
            return None
        pos = 12
        for _ in range(nq):
            _, pos = _nom_dns(rep, pos)
            pos += 4
        for _ in range(nr):
            _, pos = _nom_dns(rep, pos)
            typ, _, _, lg = struct.unpack('>HHIH', rep[pos:pos + 10])
            pos += 10
            if typ == 12:
                nom, _ = _nom_dns(rep, pos)
                nom = nom.rstrip('.')
                # nom d'hôte seulement (lettres, chiffres, point, tiret, souligné) : un serveur qui répond n'importe quoi
                # ne fait pas afficher n'importe quoi
                return nom if re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9._-]{0,252}', nom) else ''
            pos += lg
        return ''
    except (ValueError, struct.error):
        return None


def requete_ptr_serveur(ip, serveur, delai=1.5, port=53):
    """Question PTR à un serveur déclaré, puis à ses réplicas (« secours ») tant qu'aucun ne répond.
    Renvoie (nom ou '' ou None, adresse qui a répondu ou '')."""
    for adr in [serveur['ip']] + list(serveur.get('secours') or []):
        n = requete_ptr(ip, adr, delai, port)
        if n is not None:
            return n, adr
    return None, ''


def charger_config(fichier):
    """{'serveurs': [{'ip', 'nom', 'secours'}], 'reseaux': {cidr: ip du serveur}} contrôlée ; vide si absente ou illisible."""
    try:
        d = json.load(open(fichier, encoding='utf-8'))
    except Exception:
        return {'serveurs': [], 'reseaux': {}}
    serveurs, vus = [], set()
    for s in (d.get('serveurs') or [])[:MAX_SERVEURS] if isinstance(d, dict) else []:
        if isinstance(s, dict) and ipv4(s.get('ip')) and ipv4(s.get('ip')) not in vus:
            vus.add(ipv4(s['ip']))
            sec = []
            for a in (s.get('secours') or [])[:MAX_SECOURS] if isinstance(s.get('secours'), list) else []:
                if ipv4(a) and ipv4(a) != ipv4(s['ip']) and ipv4(a) not in sec:
                    sec.append(ipv4(a))
            serveurs.append({'ip': ipv4(s['ip']), 'nom': re.sub(r'[\x00-\x1f\x7f]', ' ', str(s.get('nom') or ''))[:40].strip(), 'secours': sec})
    reseaux = {}
    for c, srv in list((d.get('reseaux') or {}).items())[:MAX_RESEAUX] if isinstance(d, dict) and isinstance(d.get('reseaux'), dict) else []:
        if reseau(c) and ipv4(srv) in vus:
            reseaux[reseau(c)] = ipv4(srv)
    return {'serveurs': serveurs, 'reseaux': reseaux}


class Attribution:
    """Serveur DNS attribué à une adresse : celui du réseau le plus précis qui la contient."""

    def __init__(self, config):
        self.serveurs = {s['ip']: s for s in config.get('serveurs', [])}
        self.liste = sorted(((ipaddress.IPv4Network(c), s) for c, s in config.get('reseaux', {}).items()),
                            key=lambda x: -x[0].prefixlen)

    def serveur(self, ip):
        try:
            a = ipaddress.IPv4Address(ip)
        except Exception:
            return ''
        for n, s in self.liste:
            if a in n:
                return s
        return ''

    def fiche(self, ip_serveur):
        """Le serveur déclaré (avec ses réplicas) d'après son adresse principale."""
        return self.serveurs.get(ip_serveur) or {'ip': ip_serveur, 'nom': '', 'secours': []}


def reseau_le_plus_precis(ip, reseaux):
    """Parmi des réseaux (objets IPv4Network triés du plus précis au plus large), celui qui contient ip, sinon None."""
    try:
        a = ipaddress.IPv4Address(ip)
    except Exception:
        return None
    for n in reseaux:
        if a in n:
            return n
    return None


def adresse_hors_reseaux(ip):
    """Vrai pour les adresses qui ne désignent pas un appareil : multicast, diffusion, boucle, lien local, non définie."""
    try:
        a = ipaddress.IPv4Address(ip)
    except Exception:
        return True
    return a.is_multicast or a.is_loopback or a.is_link_local or a.is_unspecified or a.is_reserved or str(a).endswith('.255')


if __name__ == '__main__':            # essai à la main : python3 dns_reseaux.py 10.98.0.18 10.98.0.53
    import sys
    if len(sys.argv) == 3:
        n = requete_ptr(sys.argv[1], sys.argv[2])
        print(repr(n), '(nom fabriqué à partir de l\'adresse)' if nom_fabrique(n or '', sys.argv[1]) else '')
    else:
        print(__doc__)
