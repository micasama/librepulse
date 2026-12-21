<?php
/*
 * api.php - server side of the web interface beside LibreNMS (install.sh --web nginx|apache): one file for every
 * web server. It never trusts the browser: every request goes through the LibreNMS session check first.
 * What it answers: core.php (shared with the LibreNMS plugin, librenms-plugin/).
 *
 * Signed-in check: LibreNMS itself is booted (its Laravel application, its session cookie, its middleware: disabled
 * user, two-factor...) and asked a route added here for this one request, which needs a session like its own pages.
 * Nothing here depends on the web server or on the addresses of LibreNMS, which change from one version to another.
 *
 * Settings: the file named by the LIBREPULSE_CONFIG server variable (fastcgi_param or SetEnv), default
 * /etc/librepulse/librepulse.conf; LIBREPULSE_BASE: address of the page (default /librepulse/).
 *
 * micasama - GPL-3.0-or-later
 */
declare(strict_types=1);

namespace LibrePulse;

require __DIR__ . '/core.php';

const SESSION_ROUTE = '/librepulse-session';

/**
 * The LibreNMS user of this request: ['name' => ..., 'admin' => bool], or null when not signed in.
 * Cookies LibreNMS sets on the way (session renewed) are passed on, so an open page keeps its session.
 */
function librenms_user(string $librenms): ?array
{
    if (!is_file("$librenms/vendor/autoload.php") || !is_file("$librenms/bootstrap/app.php")) {
        reply(500, ['error' => 'librenms_not_found']);
    }
    $cwd = getcwd();
    chdir("$librenms/html");
    require "$librenms/vendor/autoload.php";
    $app = require "$librenms/bootstrap/app.php";
    $kernel = $app->make(\Illuminate\Contracts\Http\Kernel::class);
    $server = $_SERVER;
    foreach (['PATH_INFO', 'PATH_TRANSLATED', 'CONTENT_LENGTH', 'CONTENT_TYPE', 'HTTP_CONTENT_LENGTH', 'HTTP_CONTENT_TYPE', 'HTTP_ORIGIN', 'QUERY_STRING'] as $k) {
        unset($server[$k]);
    }
    $server = array_replace($server, ['HTTP_ACCEPT' => 'application/json', 'HTTP_X_REQUESTED_WITH' => 'XMLHttpRequest',
        'SCRIPT_NAME' => '/index.php', 'SCRIPT_FILENAME' => "$librenms/html/index.php", 'PHP_SELF' => '/index.php']);
    $request = \Illuminate\Http\Request::create(SESSION_ROUTE, 'GET', [], $_COOKIE, [], $server);
    $app->instance('request', $request);
    $kernel->bootstrap();
    // before the routes of LibreNMS: older versions end with one that takes every address
    $router = $app->make('router');
    $own = $router->getRoutes();
    $router->setRoutes(new \Illuminate\Routing\RouteCollection());
    // "web" and "auth": the groups of middleware of every signed-in page of LibreNMS; a JSON request is answered 401 without a session
    $router->middleware(['web', 'auth'])->get(SESSION_ROUTE, fn () => 'ok');
    foreach ($own->getRoutes() as $route) {
        $router->getRoutes()->add($route);
    }
    $response = $kernel->handle($request);
    $user = $response->getStatusCode() === 200 ? $request->user() : null;
    foreach ($response->headers->getCookies() as $cookie) {
        header('Set-Cookie: ' . $cookie, false);
    }
    $result = $user ? user_of($user) : null;
    $kernel->terminate($request, $response);
    chdir($cwd ?: '/');
    return $result;
}

foreach (security_headers() as $name => $value) {
    header("$name: $value");
}
try {
    $s = settings($_SERVER['LIBREPULSE_CONFIG'] ?? DEFAULT_CONFIG);
    [$kind, $rest] = route((string)parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH), $_SERVER['LIBREPULSE_BASE'] ?? '/librepulse/');
    if ($kind === '') {
        reply(404, ['error' => 'not_found']);
    }
    check_method($kind, $_SERVER['REQUEST_METHOD'] ?? 'GET');
    $user = librenms_user($s['LIBRENMS_DIR']);
    if ($user === null) {
        if ($kind === 'index') {
            throw new Reply(302, ['Location' => '/login']);
        }
        reply(401, ['error' => 'session']);
    }
    handle($s, $kind, $rest, $user, $_SERVER,
        fn (int $max) => file_get_contents('php://input', false, null, 0, $max),
        fn () => send_file($s['UI_DIR'] . '/index.html', 'text/html; charset=utf-8', '', ['Content-Security-Policy' => CSP]));
} catch (Reply $r) {
    $r->send();
}
