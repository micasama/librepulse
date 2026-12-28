<?php
/*
 * PageController.php - the LibrePulse page inside LibreNMS: same answers as server/api.php (server/core.php, shared),
 * the signed-in user given by LibreNMS. The interface files themselves (scripts, styles, pictures) are served
 * by the web server of LibreNMS from <LibreNMS>/html/plugins/librepulse/, a link to the ui/ folder put by install.sh.
 * micasama - GPL-3.0-or-later
 */
declare(strict_types=1);

namespace LibrePulse\Plugin;

use App\Http\Middleware\VerifyTwoFactor;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use LibreNMS\Interfaces\Plugins\PluginManagerInterface;
use LibrePulse\Reply;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\RedirectResponse;
use Symfony\Component\HttpFoundation\Response;

class PageController extends Controller
{
    /** Where the interface files are served from, below the address of LibreNMS. */
    public const UI_PATH = '/plugins/librepulse/';

    public function __invoke(Request $request, PluginManagerInterface $plugins): Response
    {
        if (!$plugins->pluginEnabled(LibrePulseProvider::NAME)) {
            abort(404);
        }
        $core = self::core();
        if ($core === '') {
            abort(503, 'LibrePulse is not installed: sudo ./install.sh --web plugin');
        }
        require_once $core;

        $base = $request->getBaseUrl() . '/librepulse/';
        $path = $request->getBaseUrl() . $request->getPathInfo();
        if ($path . '/' === $base) {        // relative addresses of the page need the final /
            // written by hand: the URL helpers of Laravel remove the final /
            return new RedirectResponse($base . ($request->getQueryString() ? '?' . $request->getQueryString() : ''), 301);
        }
        // documents asked as data?document=<path>: the .htaccess of LibreNMS (Apache) never hands an address
        // containing ".js" to LibreNMS, so data/<name>.json would never come here
        if ($path === $base . 'data' && is_string($request->query('document'))) {
            $path = $base . 'data/' . $request->query('document');
        }
        try {
            $s = \LibrePulse\settings(getenv('LIBREPULSE_CONFIG') ?: \LibrePulse\DEFAULT_CONFIG);
            $s['UI_DIR'] = public_path(trim(self::UI_PATH, '/'));   // the very files served to the browser
            [$kind, $rest] = \LibrePulse\route($path, $base);
            if ($kind === '') {
                \LibrePulse\reply(404, ['error' => 'not_found']);
            }
            \LibrePulse\check_method($kind, $request->getMethod());
            $user = $request->user();
            // LibreNMS before 24.9 asks the second factor on its own pages only, not on every "web" route
            $second = $user === null ? null : app(VerifyTwoFactor::class)->handle($request, fn () => new Response());
            if ($second !== null && $second->getStatusCode() !== 200) {
                if ($kind === 'index') {
                    return $second;
                }
                $user = null;
            }
            if ($user === null) {
                if ($kind === 'index') {
                    return redirect()->guest(url('login'));
                }
                \LibrePulse\reply(401, ['error' => 'session']);
            }
            \LibrePulse\handle($s, $kind, $rest, \LibrePulse\user_of($user), $request->server->all(),
                fn (int $max) => substr($request->getContent(), 0, $max),
                fn () => $this->index($s, $request));
        } catch (Reply $r) {
            return self::response($r);
        }
    }

    /** server/core.php: next to this file once installed (install.sh copies it), in the repository otherwise. */
    public static function core(): string
    {
        foreach ([__DIR__ . '/core.php', dirname(__DIR__, 2) . '/server/core.php'] as $file) {
            if (is_file($file)) {
                return $file;
            }
        }
        return '';
    }

    /** Address of the interface files, new at each installation (copy ui/v-<version>-<time> made by install.sh): no script
     *  kept by a browser from a former version is mixed with those of this one. */
    private static function uiPath(string $dir): string
    {
        $links = glob($dir . '/v-*', GLOB_ONLYDIR) ?: [];
        return self::UI_PATH . ($links ? basename(end($links)) . '/' : '');
    }

    /** ui/index.html with the addresses of this way of serving it. */
    private function index(array $s, Request $request): never
    {
        $html = @file_get_contents($s['UI_DIR'] . '/index.html');
        if ($html === false) {
            \LibrePulse\reply(404, ['error' => 'missing']);
        }
        $root = $request->getBaseUrl();
        $ui = htmlspecialchars($root . self::uiPath($s['UI_DIR']), ENT_QUOTES);
        $html = preg_replace(
            ['/data-data-url="[^"]*"/', '/data-api-url="[^"]*"/', '/data-librenms-url="[^"]*"/', '/(<link rel="(?:stylesheet|icon)" href=")(?![a-z]+:|\/)/',
                '/(<script type="module" src=")(?![a-z]+:|\/)/'],
            ['data-data-url="data?document="', 'data-api-url="api"', 'data-librenms-url="' . htmlspecialchars($root . '/', ENT_QUOTES) . '"', '$1' . $ui, '$1' . $ui],
            $html);
        throw new Reply(200, ['Content-Type' => 'text/html; charset=utf-8', 'Cache-Control' => 'no-cache',
            'Content-Security-Policy' => \LibrePulse\CSP], (string)$html);
    }

    private static function response(Reply $r): Response
    {
        $headers = \LibrePulse\security_headers() + $r->headers;
        if ($r->path !== '') {
            unset($headers['Content-Length']);
            return new BinaryFileResponse($r->path, $r->status, $headers, false, null, false, false);
        }
        return new Response($r->body, $r->status, $headers);
    }
}
