"""legacy_codes.py - regression bench - the French codes of 2.10.1 and their codes in the data contract 1.0.

micasama - GPL-3.0-or-later
"""

DEVICE_TYPES = {
    'poste': 'workstation',
    'ordinateur portable': 'laptop',
    'téléphone': 'phone',
    'imprimante': 'printer',
    'caméra': 'camera',
    'borne Wi-Fi': 'access_point',
    'serveur': 'server',
    'stockage': 'storage',
    'machine virtuelle': 'virtual_machine',
    'automate / GTB': 'building_automation',
    'terminal de paiement': 'payment_terminal',
    "contrôle d'accès": 'access_control',
    'audiovisuel': 'audio_video',
    'pare-feu': 'firewall',
    'box / routeur opérateur': 'isp_router',
    'switch': 'switch',
    'onduleur': 'ups',
    'mobile': 'mobile',
    'objet connecté': 'iot',
    'équipement de bureau': 'office_equipment',
    'mini-PC / industriel': 'mini_pc',
    'carte de gestion': 'management_card',
    'contrôleur Wi-Fi': 'wifi_controller',
    'équipement': 'network_device',
    'client Wi-Fi': 'wifi_client',
    'appareil': 'unknown',
}
PROOF_LEVELS = {
    'manuel': 'manual',
    'certain': 'certain',
    'sûr': 'high',
    'probable': 'probable',
    'à vérifier': 'to_check',
    'inconnu': 'unknown',
}
POE = {'alimente': 'delivering', 'pret': 'searching', 'desactive': 'disabled', 'defaut': 'fault', 'test': 'test'}
MEDIUM = {'gestion': 'management'}
MIXED = {'fibre': 'fiber', 'cuivre': 'copper', '': None}
HEALTH_STATES = {'ok': 'ok', 'av': 'warning', 'ko': 'critical', 'info': 'info'}
HEALTH_CATEGORIES = {
    'Processeur': 'processor',
    'Mémoire': 'memory',
    'Alimentation': 'power_supply',
    'Ventilateur': 'fan',
    'Température': 'temperature',
    'Puissance': 'power',
    'Tension': 'voltage',
    'Courant': 'current',
    'Humidité': 'humidity',
    'Autre état': 'state',
}
DESK_LEVELS = {'Certain': 'very_likely', 'Très probable': 'likely', 'Possible': 'possible'}
NETWORK_SOURCES = {'configuré': 'librenms', 'vu': 'seen', 'attribué': 'configured'}
AP_SOURCES = {'lldp': 'lldp', 'mac': 'mac_table', 'memoire': 'memory'}


def proof_source(text):
    """proof.source of the 2.10.1 'preuve' text."""
    t = text or ''
    for prefix, source in (
        ('corrigé à la main', 'manual'),
        ('suivi par LibreNMS', 'librenms'),
        ('annoncé en LLDP', 'lldp'),
        ("nom d'hôte du fabricant", 'default_hostname'),
        ('motif de nommage', 'naming_pattern'),
        ('nom (', 'vendor_main_product'),
        ('préfixe MAC de virtualisation', 'vendor_main_product'),
        ('vu derrière une borne', 'wifi_client'),
        ('constructeur à plusieurs métiers', 'vendor'),
        ('constructeur', 'vendor_main_product'),
        ('adresse MAC locale', 'random_mac'),
    ):
        if t.startswith(prefix):
            return source
    return 'none'
