<?php
// Menu.php - entry "LibrePulse" in the Plugins menu of LibreNMS (resources/views/menu.blade.php), for those who may open
// the page (user_of() of server/core.php).
// micasama - GPL-3.0-or-later
declare(strict_types=1);

namespace LibrePulse\Plugin;

use App\Models\User;
use App\Plugins\Hooks\MenuEntryHook;

class Menu extends MenuEntryHook
{
    public string $view = 'menu';

    public function authorize(User $user): bool
    {
        // $user: made by the container of LibreNMS, an empty one on the versions tried; the signed-in one is asked for
        return (bool)auth()->user()?->can('global-read');
    }
}
