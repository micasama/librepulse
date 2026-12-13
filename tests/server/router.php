<?php
// Router of the PHP built-in server for tests/server/test_api.py: every request goes to api.php, with the settings
// file of the test. micasama - GPL-3.0-or-later
$_SERVER['LIBREPULSE_CONFIG'] = getenv('LIBREPULSE_CONFIG');
require getenv('LIBREPULSE_API');
