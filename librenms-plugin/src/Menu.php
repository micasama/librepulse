<?php
// Menu.php - entry "LibrePulse" in the Plugins menu of LibreNMS (resources/views/menu.blade.php).
// micasama - GPL-3.0-or-later
declare(strict_types=1);

namespace LibrePulse\Plugin;

use App\Plugins\Hooks\MenuEntryHook;

class Menu extends MenuEntryHook
{
    public string $view = 'menu';
}
