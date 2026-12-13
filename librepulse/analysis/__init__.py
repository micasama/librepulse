"""analysis - pure functions only: data in, data out.

Nothing here opens a file or a connection, reads the clock or the environment: the time of the run (`now`) and the
settings are arguments. Every rule can therefore be tested on a few lines of data, without LibreNMS.

micasama - GPL-3.0-or-later
"""
