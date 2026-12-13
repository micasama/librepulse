"""server - what runs on the server beside the collection engine: requests left by the interface (api.php), state
of the services, HTTPS certificate check, backups, service restarts (root).

    python3 -m supervision tasks      every minute, as the LibreNMS user: requests, then the `server` document
    python3 -m supervision restarts   every minute, as root: only the service restarts asked by an administrator

micasama - GPL-3.0-or-later
"""
