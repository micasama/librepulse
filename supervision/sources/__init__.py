"""sources - everything the engine reads from the outside world, and only that.

    librenms (package supervision.librenms)   the LibreNMS database, read-only
    snmp      PoE and combo port media, through `lnms snmp:walk` (LibreNMS' own SNMP settings)
    dns       reverse DNS names, with a cache and a time budget
    memory    what the engine remembers between runs (private files, never served)
    inputs    corrections made in the interface, DNS servers per network

micasama - GPL-3.0-or-later
"""
