<?php
// Router of the PHP built-in server for tests/server/test_api.py: every request goes to api.php, with the settings
// file of the test. micasama - GPL-3.0-or-later
$_SERVER['SUPERVISION_CONFIG'] = getenv('SUPERVISION_CONFIG');
require getenv('SUPERVISION_API');
