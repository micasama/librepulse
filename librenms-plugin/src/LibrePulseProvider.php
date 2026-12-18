<?php
/*
 * LibrePulseProvider.php - the LibrePulse plugin of LibreNMS: an entry "LibrePulse" in the Plugins menu and the
 * page /librepulse/ served by LibreNMS itself (its session, its rights), no web server setting needed.
 * Installed by install.sh --web plugin (docs/install.md). Nothing here may stop LibreNMS: the boot only declares.
 * micasama - GPL-3.0-or-later
 */
declare(strict_types=1);

namespace LibrePulse\Plugin;

use Illuminate\Support\ServiceProvider;
use LibreNMS\Interfaces\Plugins\Hooks\MenuEntryHook;
use LibreNMS\Interfaces\Plugins\PluginManagerInterface;

class LibrePulseProvider extends ServiceProvider
{
    public const NAME = 'librepulse';

    public function boot(PluginManagerInterface $plugins): void
    {
        // the menu entry; it also lists the plugin in Plugin Admin, where it can be turned off
        $plugins->publishHook(self::NAME, MenuEntryHook::class, Menu::class);
        $this->loadViewsFrom(__DIR__ . '/../resources/views', self::NAME);
        // routes always declared (LibreNMS may cache them); the page answers 404 while the plugin is off
        $this->loadRoutesFrom(__DIR__ . '/../routes/web.php');
    }
}
